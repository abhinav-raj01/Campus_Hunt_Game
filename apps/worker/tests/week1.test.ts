import { SELF, env, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import {
  BALANCE,
  CLOSE_CODES,
  haversineDistanceM,
  parseServerMessage,
  type ServerMessage,
} from "@campus/shared";
import type { Env } from "../src/env.js";
import { staticMapLoader } from "../src/mapLoader.js";

function createCollector(ws: WebSocket) {
  const queue: ServerMessage[] = [];
  const waiters: Array<(msg: ServerMessage) => void> = [];

  ws.addEventListener("message", (ev) => {
    const parsed = parseServerMessage(JSON.parse(String(ev.data)));
    if (!parsed.success) return;
    const msg = parsed.data;
    const waiter = waiters.shift();
    if (waiter) {
      waiter(msg);
    } else {
      queue.push(msg);
    }
  });

  async function next(timeoutMs: number = 2000): Promise<ServerMessage> {
    const queued = queue.shift();
    if (queued) return queued;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = waiters.indexOf(onMsg);
        if (idx >= 0) waiters.splice(idx, 1);
        reject(new Error("Timed out waiting for WebSocket message"));
      }, timeoutMs);
      const onMsg = (msg: ServerMessage) => {
        clearTimeout(timer);
        resolve(msg);
      };
      waiters.push(onMsg);
    });
  }

  async function waitFor<T extends ServerMessage["t"]>(
    type: T,
    timeoutMs: number = 2000,
  ): Promise<Extract<ServerMessage, { t: T }>> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const msg = await next(Math.max(50, deadline - Date.now()));
      if (msg.t === type) {
        return msg as Extract<ServerMessage, { t: T }>;
      }
    }
    throw new Error(`Timed out waiting for ${type}`);
  }

  function drain(): ServerMessage[] {
    return queue.splice(0, queue.length);
  }

  return { next, waitFor, drain };
}

async function connectPlayer(
  roomCode: string,
  playerId: string,
  name: string,
  token: string | null = null,
) {
  const res = await SELF.fetch(`https://example.com/api/rooms/${roomCode}/ws`, {
    headers: { Upgrade: "websocket" },
  });
  expect(res.status).toBe(101);
  const ws = res.webSocket;
  if (!ws) throw new Error("Missing webSocket");
  ws.accept();
  const col = createCollector(ws);

  ws.send(
    JSON.stringify({
      t: "HELLO",
      pv: 1,
      playerId,
      name,
      token,
      clientTs: Date.now(),
    }),
  );

  const joinOk = await col.waitFor("JOIN_OK");
  return { ws, col, joinOk };
}

describe("Week 1 MatchRoom engine (Issues #19-#22 & R-94..R-98)", () => {
  const p1 = "10000000-0000-4000-8000-000000000001";
  const p2 = "20000000-0000-4000-8000-000000000002";

  it("sends canonical SHA-256 pilot-v0 mapHash by default in POST /api/rooms and JOIN_OK, validates SET_SETTINGS & START_MATCH", async () => {
    const pilotLoaded = await staticMapLoader.getMap("pilot-v0");
    if (!pilotLoaded) throw new Error("pilot-v0 missing");
    const expectedHash = pilotLoaded.mapHash;
    const createRes = await SELF.fetch("https://example.com/api/rooms", { method: "POST" });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      roomCode: string;
      mapHash: string;
      config: { mapId: string };
    };
    expect(created.config.mapId).toBe("pilot-v0");
    expect(created.mapHash).toBe(expectedHash);

    const host = await connectPlayer(created.roomCode, p1, "Host");
    expect(host.joinOk.mapHash).toBe(expectedHash);
    expect(host.joinOk.config?.mode).toBe("hide_seek");
    await host.col.waitFor("LOBBY_STATE");

    const guest = await connectPlayer(created.roomCode, p2, "Guest");
    expect(guest.joinOk.you.isHost).toBe(false);
    await guest.col.waitFor("LOBBY_STATE");
    await host.col.waitFor("LOBBY_STATE");

    // Non-host cannot change settings
    guest.ws.send(
      JSON.stringify({
        t: "SET_SETTINGS",
        config: { ...host.joinOk.config, testMatch: true },
      }),
    );
    const forbidden = await guest.col.waitFor("ERROR");
    expect(forbidden.code).toBe("FORBIDDEN");

    // Invalid duration range rejected
    host.ws.send(
      JSON.stringify({
        t: "SET_SETTINGS",
        config: { ...host.joinOk.config, mode: "solo", durationSec: 120 },
      }),
    );
    const badRange = await host.col.waitFor("ERROR");
    expect(badRange.code).toBe("BAD_MESSAGE");

    // Start without testMatch (< 4 players) rejected with NOT_ENOUGH_PLAYERS
    host.ws.send(JSON.stringify({ t: "START_MATCH" }));
    const notEnough = await host.col.waitFor("ERROR");
    expect(notEnough.code).toBe("NOT_ENOUGH_PLAYERS");

    // CLIENT_STATUS ai:offline visible ONLY to host
    guest.ws.send(JSON.stringify({ t: "CLIENT_STATUS", ai: "offline" }));
    const hostLobby = await host.col.waitFor("LOBBY_STATE");
    const guestLobby = await guest.col.waitFor("LOBBY_STATE");
    expect(hostLobby.players.find((p) => p.id === p2)?.aiOffline).toBe(true);
    expect(guestLobby.players.find((p) => p.id === p2)?.aiOffline).toBeUndefined();

    // R-99: short timers rejected when testMatch is false
    host.ws.send(
      JSON.stringify({
        t: "SET_SETTINGS",
        config: {
          ...host.joinOk.config,
          hideSec: 10,
          revealEverySec: 20,
          huntSec: 120,
          testMatch: false,
        },
      }),
    );
    const shortRejected = await host.col.waitFor("ERROR");
    expect(shortRejected.code).toBe("BAD_MESSAGE");

    // R-99: Enable testMatch and shorten timers (hideSec min 10, revealEverySec min 20, huntSec min 120)
    host.ws.send(
      JSON.stringify({
        t: "SET_SETTINGS",
        config: {
          ...host.joinOk.config,
          testMatch: true,
          hideSec: 10,
          revealEverySec: 20,
          huntSec: 120,
        },
      }),
    );
    const updatedLobby = await host.col.waitFor("LOBBY_STATE");
    expect(updatedLobby.config.hideSec).toBe(10);
    expect(updatedLobby.config.revealEverySec).toBe(20);
    expect(updatedLobby.config.huntSec).toBe(120);

    host.ws.send(JSON.stringify({ t: "START_MATCH" }));
    const countdown = await host.col.waitFor("PHASE");
    expect(countdown.phase).toBe("COUNTDOWN");

    host.ws.close(1000, "done");
    guest.ws.close(1000, "done");
  });

  it("enforces ACK_RULES gate in COUNTDOWN, then runs HIDE -> HUNT, adaptive POS, safe-zone REVEAL exclusion, and HOST_CTRL", async () => {
    const createRes = await SELF.fetch("https://example.com/api/rooms", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "hide_seek", mapId: "campus-stub-v0", testMatch: true }),
    });
    const { roomCode } = (await createRes.json()) as { roomCode: string };

    const host = await connectPlayer(roomCode, p1, "Host");
    await host.col.waitFor("LOBBY_STATE");
    const guest = await connectPlayer(roomCode, p2, "Guest");
    await guest.col.waitFor("LOBBY_STATE");
    await host.col.waitFor("LOBBY_STATE");

    host.ws.send(JSON.stringify({ t: "ACK_RULES" }));
    await host.col.waitFor("LOBBY_STATE");
    await guest.col.waitFor("LOBBY_STATE");

    host.ws.send(JSON.stringify({ t: "START_MATCH" }));
    await host.col.waitFor("PHASE");
    await guest.col.waitFor("PHASE");

    const typedEnv = env as unknown as Env;
    const stub = typedEnv.MATCH_ROOM.get(typedEnv.MATCH_ROOM.idFromName(roomCode));

    // Expire countdown while guest hasn't sent ACK_RULES -> stays in COUNTDOWN
    await runInDurableObject(stub, (instance) => {
      (instance as unknown as { phaseEndsAtMs: number | null }).phaseEndsAtMs = Date.now() - 10;
    });
    await runDurableObjectAlarm(stub);

    const heldPhase = await host.col.waitFor("PHASE");
    expect(heldPhase.phase).toBe("COUNTDOWN");
    expect(heldPhase.waitingForAck).toEqual([p2]);
    expect(heldPhase.ackCount).toBe(1);
    expect(heldPhase.playerCount).toBe(2);
    expect(heldPhase.nextRevealAt).toBeNull();

    // Guest sends ACK_RULES -> immediately transitions to HIDE
    guest.ws.send(JSON.stringify({ t: "ACK_RULES" }));
    const hidePhase = await host.col.waitFor("PHASE");
    expect(hidePhase.phase).toBe("HIDE");
    expect(hidePhase.nextRevealAt).toBeNull();

    host.col.drain();
    guest.col.drain();
    // Advance HIDE -> HUNT
    await runInDurableObject(stub, (instance) => {
      (instance as unknown as { phaseEndsAtMs: number | null }).phaseEndsAtMs = Date.now() - 10;
    });
    await runDurableObjectAlarm(stub);
    const huntPhase = await host.col.waitFor("PHASE");
    expect(huntPhase.phase).toBe("HUNT");
    expect(typeof huntPhase.nextRevealAt).toBe("number");
    const hostStateInit = await host.col.waitFor("STATE");
    const guestStateInit = await guest.col.waitFor("STATE");
    expect(hostStateInit.nextRevealAt).toBe(huntPhase.nextRevealAt);

    const finder = hostStateInit.role === "finder" ? host : guest;
    const hider = hostStateInit.role === "hider" ? host : guest;
    expect(finder === host ? hostStateInit.role : guestStateInit.role).toBe("finder");
    expect(hider === host ? hostStateInit.role : guestStateInit.role).toBe("hider");

    // Active players never see enemies in teammates or spectatePlayers
    expect(hostStateInit.teammates).toEqual([]);
    expect(hostStateInit.spectatePlayers).toBeUndefined();

    // Put finder and hider > 50 m apart -> posRateMs = 3000; then within 50 m -> posRateMs = 1000
    finder.ws.send(
      JSON.stringify({
        t: "POS",
        lat: 26.2729,
        lng: 73.0082,
        acc: 5,
        heading: 0,
        spd: 1.0,
        ts: Date.now(),
      }),
    );
    hider.ws.send(
      JSON.stringify({
        t: "POS",
        lat: 26.274,
        lng: 73.0096,
        acc: 5,
        heading: 180,
        spd: 1.0,
        ts: Date.now(),
      }),
    );
    await new Promise((r) => setTimeout(r, 20));
    finder.col.drain();
    await runDurableObjectAlarm(stub);
    const farState = await finder.col.waitFor("STATE");
    expect(farState.posRateMs).toBe(BALANCE.network.posRateIdleMs);

    // Move hider within 20 m of finder (in battle zone)
    hider.ws.send(
      JSON.stringify({
        t: "POS",
        lat: 26.273,
        lng: 73.0083,
        acc: 5,
        heading: 180,
        spd: 1.0,
        ts: Date.now(),
      }),
    );
    await new Promise((r) => setTimeout(r, 20));
    finder.col.drain();
    await runDurableObjectAlarm(stub);
    const nearState = await finder.col.waitFor("STATE");
    expect(nearState.posRateMs).toBe(BALANCE.network.posRateCombatMs);

    // Trigger REVEAL while hider is in battle zone -> Finder gets hider_ping within 15 m jitter
    finder.col.drain();
    await runInDurableObject(stub, (instance) => {
      (instance as unknown as { nextRevealAtMs: number | null }).nextRevealAtMs = Date.now() - 10;
    });
    await runDurableObjectAlarm(stub);
    const finderReveal = await finder.col.waitFor("REVEAL");
    expect(finderReveal.circles.length).toBe(1);
    const ping = finderReveal.circles[0];
    expect(ping?.kind).toBe("hider_ping");
    if (ping) {
      expect(
        haversineDistanceM({ lat: 26.273, lng: 73.0083 }, { lat: ping.lat, lng: ping.lng }),
      ).toBeLessThanOrEqual(BALANCE.reveal.jitterM + 0.5);
    }

    // Move Hider inside Safe zone -> omitted from REVEAL
    hider.ws.send(
      JSON.stringify({
        t: "POS",
        lat: 26.2739,
        lng: 73.00895,
        acc: 5,
        heading: 0,
        spd: 0,
        ts: Date.now(),
      }),
    );
    await new Promise((r) => setTimeout(r, 20));
    finder.col.drain();
    await runInDurableObject(stub, (instance) => {
      (instance as unknown as { nextRevealAtMs: number | null }).nextRevealAtMs = Date.now() - 10;
    });
    await runDurableObjectAlarm(stub);
    const safeReveal = await finder.col.waitFor("REVEAL");
    expect(safeReveal.circles).toEqual([]);

    // Host PAUSE -> RESUME -> END
    host.ws.send(JSON.stringify({ t: "HOST_CTRL", action: "pause" }));
    const paused = await guest.col.waitFor("PHASE");
    expect(paused.phase).toBe("PAUSED");
    expect(paused.by).toBe("Host");
    expect(paused.reason).toBe("HOST_PAUSED");
    expect(typeof paused.pausedAt).toBe("number");

    host.ws.send(JSON.stringify({ t: "HOST_CTRL", action: "resume" }));
    const resumed = await guest.col.waitFor("PHASE");
    expect(resumed.phase).toBe("HUNT");
    await guest.col.waitFor("STATE");

    host.ws.send(JSON.stringify({ t: "HOST_CTRL", action: "end" }));
    const matchEnd = await host.col.waitFor("MATCH_END");
    expect(matchEnd.testMatch).toBe(true);
    expect(matchEnd.stats.length).toBe(2);

    host.ws.close(1000, "done");
    guest.ws.close(1000, "done");
  });

  it("handles restricted ZONE_WARN + damage elimination, GPS LOST flag, AWAY/OUT reconnect, and KICK", async () => {
    const createRes = await SELF.fetch("https://example.com/api/rooms", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "solo", mapId: "campus-stub-v0", testMatch: true }),
    });
    const { roomCode } = (await createRes.json()) as { roomCode: string };

    const host = await connectPlayer(roomCode, p1, "Host");
    await host.col.waitFor("LOBBY_STATE");
    const guest = await connectPlayer(roomCode, p2, "Guest");
    await guest.col.waitFor("LOBBY_STATE");
    await host.col.waitFor("LOBBY_STATE");

    host.ws.send(JSON.stringify({ t: "ACK_RULES" }));
    guest.ws.send(JSON.stringify({ t: "ACK_RULES" }));
    host.ws.send(JSON.stringify({ t: "START_MATCH" }));
    await host.col.waitFor("PHASE");

    const typedEnv = env as unknown as Env;
    const stub = typedEnv.MATCH_ROOM.get(typedEnv.MATCH_ROOM.idFromName(roomCode));

    // Solo skips HIDE -> goes directly to HUNT
    await runInDurableObject(stub, (instance) => {
      (instance as unknown as { phaseEndsAtMs: number | null }).phaseEndsAtMs = Date.now() - 10;
    });
    await runDurableObjectAlarm(stub);
    const soloHunt = await host.col.waitFor("PHASE");
    expect(soloHunt.phase).toBe("HUNT");

    // Move guest into restricted zone -> triggers ZONE_WARN
    guest.ws.send(
      JSON.stringify({
        t: "POS",
        lat: 26.27295,
        lng: 73.00975,
        acc: 5,
        heading: 0,
        spd: 1.0,
        ts: Date.now(),
      }),
    );
    await new Promise((r) => setTimeout(r, 20));
    guest.col.drain();
    await runDurableObjectAlarm(stub);
    const warn = await guest.col.waitFor("ZONE_WARN");
    expect(warn.zoneType).toBe("restricted");

    // Simulate guest GPS stale > 10 s and disconnected > 45 s -> host sees gpsLost & AWAY
    guest.ws.close(1000, "airplane mode");
    await new Promise((r) => setTimeout(r, 30));

    host.col.drain();
    await runInDurableObject(stub, (instance) => {
      const players = (
        instance as unknown as {
          players: Map<string, { lastPosServerTs: number; disconnectedAtMs: number }>;
        }
      ).players;
      const gp = players.get(p2);
      if (gp) {
        gp.lastPosServerTs = Date.now() - 12_000;
        gp.disconnectedAtMs = Date.now() - 50_000;
      }
    });
    await runDurableObjectAlarm(stub);
    const hostState = await host.col.waitFor("STATE");
    const guestAlert = hostState.hostAlerts?.find((a) => a.playerId === p2);
    expect(guestAlert?.gpsLost).toBe(true);
    expect(guestAlert?.status).toBe("AWAY");

    // Reconnect guest with saved token -> resumes ACTIVE and receives PHASE + STATE
    const reconnected = await connectPlayer(roomCode, p2, "Guest", guest.joinOk.token);
    const syncPhase = await reconnected.col.waitFor("PHASE");
    const syncState = await reconnected.col.waitFor("STATE");
    expect(syncPhase.phase).toBe("HUNT");
    expect(syncPhase.nextRevealAt).toBeNull();
    expect(syncState.nextRevealAt).toBeNull();
    expect(syncState.alive).toBe(true);

    // Host kicks reconnected guest -> 4005 KICKED
    const closePromise = new Promise<number>((resolve) => {
      reconnected.ws.addEventListener("close", (ev) => resolve(ev.code));
    });
    host.ws.send(JSON.stringify({ t: "HOST_CTRL", action: "kick", playerId: p2 }));
    const kickedErr = await reconnected.col.waitFor("ERROR");
    expect(kickedErr.code).toBe("KICKED");
    expect(await closePromise).toBe(CLOSE_CODES.KICKED);

    host.ws.close(1000, "done");
  });

  it("CHANGE-003: tracks live ackCount/playerCount in COUNTDOWN, enforces null nextRevealAt outside hide_seek HUNT/OVERTIME, and shifts timers on PAUSE/RESUME", async () => {
    const createRes = await SELF.fetch("https://example.com/api/rooms", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "hide_seek",
        mapId: "campus-stub-v0",
        hideSec: 10,
        huntSec: 120,
        revealEverySec: 20,
        testMatch: true,
      }),
    });
    const { roomCode } = (await createRes.json()) as { roomCode: string };

    const host = await connectPlayer(roomCode, p1, "Arjun");
    await host.col.waitFor("LOBBY_STATE");
    const guest = await connectPlayer(roomCode, p2, "Meera");
    await guest.col.waitFor("LOBBY_STATE");
    await host.col.waitFor("LOBBY_STATE");

    // 1. Neither player has acked yet -> COUNTDOWN starts at ackCount=0, playerCount=2, nextRevealAt=null
    host.col.drain();
    guest.col.drain();
    host.ws.send(JSON.stringify({ t: "START_MATCH" }));
    const cd0 = await host.col.waitFor("PHASE");
    await guest.col.waitFor("PHASE");
    expect(cd0.phase).toBe("COUNTDOWN");
    expect(cd0.ackCount).toBe(0);
    expect(cd0.playerCount).toBe(2);
    expect(cd0.nextRevealAt).toBeNull();

    // Host acks while COUNTDOWN timer is still ticking -> ackCount rises to 1
    host.col.drain();
    guest.col.drain();
    host.ws.send(JSON.stringify({ t: "ACK_RULES" }));
    const cd1 = await guest.col.waitFor("PHASE");
    await host.col.waitFor("PHASE");
    expect(cd1.phase).toBe("COUNTDOWN");
    expect(cd1.ackCount).toBe(1);
    expect(cd1.playerCount).toBe(2);
    expect(cd1.nextRevealAt).toBeNull();

    // Guest acks while timer is still ticking -> ackCount rises to 2
    host.col.drain();
    guest.col.drain();
    guest.ws.send(JSON.stringify({ t: "ACK_RULES" }));
    const cd2 = await host.col.waitFor("PHASE");
    await guest.col.waitFor("PHASE");
    expect(cd2.phase).toBe("COUNTDOWN");
    expect(cd2.ackCount).toBe(2);
    expect(cd2.playerCount).toBe(2);
    expect(cd2.nextRevealAt).toBeNull();

    const typedEnv = env as unknown as Env;
    const stub = typedEnv.MATCH_ROOM.get(typedEnv.MATCH_ROOM.idFromName(roomCode));

    // Advance COUNTDOWN -> HIDE (nextRevealAt must stay null in HIDE)
    host.col.drain();
    await runInDurableObject(stub, (instance) => {
      (instance as unknown as { phaseEndsAtMs: number | null }).phaseEndsAtMs = Date.now() - 10;
    });
    await runDurableObjectAlarm(stub);
    const hidePhase = await host.col.waitFor("PHASE");
    expect(hidePhase.phase).toBe("HIDE");
    expect(hidePhase.nextRevealAt).toBeNull();
    const hideState = await host.col.waitFor("STATE");
    expect(hideState.nextRevealAt).toBeNull();

    // Advance HIDE -> HUNT (nextRevealAt is non-null in hide_seek HUNT)
    host.col.drain();
    await runInDurableObject(stub, (instance) => {
      (instance as unknown as { phaseEndsAtMs: number | null }).phaseEndsAtMs = Date.now() - 10;
    });
    await runDurableObjectAlarm(stub);
    const huntPhase = await host.col.waitFor("PHASE");
    expect(huntPhase.phase).toBe("HUNT");
    expect(typeof huntPhase.nextRevealAt).toBe("number");
    const huntState = await host.col.waitFor("STATE");
    expect(huntState.nextRevealAt).toBe(huntPhase.nextRevealAt);

    // Fire 1 bullet in battle zone and start reload so reloadEndsAt is active during PAUSE
    host.ws.send(
      JSON.stringify({
        t: "POS",
        lat: 26.2735,
        lng: 73.0085,
        acc: 5,
        heading: 90,
        spd: 0,
        ts: Date.now(),
      }),
    );
    await new Promise((r) => setTimeout(r, 20));
    host.col.drain();
    host.ws.send(
      JSON.stringify({
        t: "FIRE",
        seq: 1,
        ts: Date.now(),
        pos: { lat: 26.2735, lng: 73.0085, acc: 5, spd: 0 },
        heading: 90,
        claim: { v: 1, ai: "online", hasTarget: false, head: false, conf: 0, bboxH: 0, ageMs: 0 },
      }),
    );
    await host.col.waitFor("HIT_RESULT");
    await host.col.waitFor("STATE");

    host.ws.send(JSON.stringify({ t: "RELOAD", seq: 2, ts: Date.now() }));
    const reloadingState = await host.col.waitFor("STATE");
    expect(reloadingState.weapon.reloading).toBe(true);
    const reloadBefore = reloadingState.weapon.reloadEndsAt!;
    const endsBefore = huntPhase.endsAt!;
    const revealBefore = huntPhase.nextRevealAt!;
    expect(typeof reloadBefore).toBe("number");

    // 2. Host PAUSE carries {by, reason, pausedAt}; RESUME shifts endsAt, nextRevealAt, reloadEndsAt by exact pause length and sends PHASE + STATE immediately
    host.col.drain();
    guest.col.drain();
    host.ws.send(JSON.stringify({ t: "HOST_CTRL", action: "pause", reason: "WATER_BREAK" }));
    const pausedPhase = await guest.col.waitFor("PHASE");
    expect(pausedPhase.phase).toBe("PAUSED");
    expect(pausedPhase.endsAt).toBeNull();
    expect(pausedPhase.by).toBe("Arjun");
    expect(pausedPhase.reason).toBe("WATER_BREAK");
    expect(typeof pausedPhase.pausedAt).toBe("number");

    await new Promise((r) => setTimeout(r, 120));

    host.col.drain();
    guest.col.drain();
    host.ws.send(JSON.stringify({ t: "HOST_CTRL", action: "resume" }));
    const resumedPhase = await host.col.waitFor("PHASE");
    const resumedState = await host.col.waitFor("STATE");
    const exactPauseMs = resumedPhase.serverTs - pausedPhase.pausedAt!;
    expect(exactPauseMs).toBeGreaterThanOrEqual(100);
    expect(resumedPhase.phase).toBe("HUNT");
    expect(resumedPhase.endsAt! - endsBefore).toBe(exactPauseMs);
    expect(resumedPhase.nextRevealAt! - revealBefore).toBe(exactPauseMs);
    expect(resumedState.nextRevealAt! - revealBefore).toBe(exactPauseMs);
    expect(resumedState.weapon.reloading).toBe(true);
    expect(resumedState.weapon.reloadEndsAt! - reloadBefore).toBe(exactPauseMs);

    // 3. Advance HUNT -> OVERTIME (nextRevealAt non-null) then END (nextRevealAt null)
    host.col.drain();
    await runInDurableObject(stub, (instance) => {
      (instance as unknown as { phaseEndsAtMs: number | null }).phaseEndsAtMs = Date.now() - 10;
    });
    await runDurableObjectAlarm(stub);
    const overtimePhase = await host.col.waitFor("PHASE");
    expect(overtimePhase.phase).toBe("OVERTIME");
    expect(typeof overtimePhase.nextRevealAt).toBe("number");
    const overtimeState = await host.col.waitFor("STATE");
    expect(overtimeState.nextRevealAt).toBe(overtimePhase.nextRevealAt);

    host.col.drain();
    host.ws.send(JSON.stringify({ t: "HOST_CTRL", action: "end" }));
    const endedPhase = await host.col.waitFor("PHASE");
    expect(endedPhase.phase).toBe("ENDED");
    expect(endedPhase.nextRevealAt).toBeNull();

    host.ws.close(1000, "done");
    guest.ws.close(1000, "done");
  });

  it("enforces R-S2 restricted warnings/damage in HIDE, small_core shrink init, and 12-player hide_seek capacity on pilot-v0", async () => {
    // 1. Small Area scope (small_core on campus-v1): shrinkCircle initialized & outside-scope = restricted (R-63, R-64)
    const smallRes = await SELF.fetch("https://example.com/api/rooms", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "hide_seek",
        scope: "small_core",
        mapId: "campus-v1",
        hideSec: 10,
        huntSec: 120,
        revealEverySec: 20,
        testMatch: true,
      }),
    });
    expect(smallRes.status).toBe(201);
    const { roomCode: smallCode } = (await smallRes.json()) as { roomCode: string };
    const sp1 = await connectPlayer(smallCode, p1, "SmallHost");
    const sp2 = await connectPlayer(smallCode, p2, "SmallGuest");
    sp1.ws.send(JSON.stringify({ t: "ACK_RULES" }));
    sp2.ws.send(JSON.stringify({ t: "ACK_RULES" }));
    sp1.ws.send(JSON.stringify({ t: "START_MATCH" }));
    await sp1.col.waitFor("PHASE");

    const typedEnv = env as unknown as Env;
    const smallStub = typedEnv.MATCH_ROOM.get(typedEnv.MATCH_ROOM.idFromName(smallCode));
    await runInDurableObject(smallStub, (instance) => {
      (instance as unknown as { phaseEndsAtMs: number | null }).phaseEndsAtMs = Date.now() - 10;
    });
    await runDurableObjectAlarm(smallStub);
    const hidePhaseSmall = await sp1.col.waitFor("PHASE");
    expect(hidePhaseSmall.phase).toBe("HIDE");

    // During HIDE, move Finder/Hider to campus-v1 restricted zone (NH-62): BOTH trigger restricted penalty!
    sp1.col.drain();
    sp2.col.drain();
    const nhRestricted = {
      lat: 26.1524,
      lng: 73.04885,
      acc: 5,
      heading: 0,
      spd: 1.0,
      ts: Date.now(),
    };
    sp1.ws.send(JSON.stringify({ t: "POS", ...nhRestricted }));
    sp2.ws.send(JSON.stringify({ t: "POS", ...nhRestricted }));
    await new Promise((r) => setTimeout(r, 20));
    await runDurableObjectAlarm(smallStub);

    const warn1 = await sp1.col.waitFor("ZONE_WARN");
    const warn2 = await sp2.col.waitFor("ZONE_WARN");
    expect(warn1.zoneType).toBe("restricted");
    expect(warn2.zoneType).toBe("restricted");
    const st1 = await sp1.col.waitFor("STATE");
    expect(st1.shrinkCircle?.radiusM).toBe(90);
    expect(st1.zoneFlags.currentZoneType).toBe("restricted");
    expect(st1.zoneFlags.inGrace).toBe(true);

    sp1.ws.close(1000, "done");
    sp2.ws.close(1000, "done");

    // 2. Full 12-player flagship hide_seek (4 Finders vs 8 Hiders on pilot-v0)
    const fullRes = await SELF.fetch("https://example.com/api/rooms", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "hide_seek",
        scope: "classic",
        mapId: "pilot-v0",
      }),
    });
    expect(fullRes.status).toBe(201);
    const { roomCode: fullCode } = (await fullRes.json()) as { roomCode: string };

    const players12 = await Promise.all(
      Array.from({ length: 12 }, (_, idx) => {
        const id = `90000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`;
        return connectPlayer(fullCode, id, `Player-${idx + 1}`);
      }),
    );
    for (const c of players12) {
      c.ws.send(JSON.stringify({ t: "ACK_RULES" }));
      c.col.drain();
    }
    await new Promise((r) => setTimeout(r, 30));
    for (const c of players12) c.col.drain();

    // Starts without testMatch since 12 >= minPlayers (4)
    players12[0]!.ws.send(JSON.stringify({ t: "START_MATCH" }));
    const fullCd = await players12[0]!.col.waitFor("PHASE");
    expect(fullCd.phase).toBe("COUNTDOWN");
    expect(fullCd.ackCount).toBe(12);
    expect(fullCd.playerCount).toBe(12);

    const fullStub = typedEnv.MATCH_ROOM.get(typedEnv.MATCH_ROOM.idFromName(fullCode));
    await runInDurableObject(fullStub, (instance) => {
      (instance as unknown as { phaseEndsAtMs: number | null }).phaseEndsAtMs = Date.now() - 10;
    });
    await runDurableObjectAlarm(fullStub); // -> HIDE
    expect((await players12[0]!.col.waitFor("PHASE")).phase).toBe("HIDE");

    await runInDurableObject(fullStub, (instance) => {
      (instance as unknown as { phaseEndsAtMs: number | null }).phaseEndsAtMs = Date.now() - 10;
    });
    await runDurableObjectAlarm(fullStub); // -> HUNT
    expect((await players12[0]!.col.waitFor("PHASE")).phase).toBe("HUNT");

    const roles = await Promise.all(players12.map((c) => c.col.waitFor("STATE")));
    expect(roles.filter((s) => s.role === "finder").length).toBe(4);
    expect(roles.filter((s) => s.role === "hider").length).toBe(8);

    // Move all 12 into pilot-v0 battle zone -> trigger reveal -> Finder sees 8 Hider pings
    for (let i = 0; i < players12.length; i++) {
      players12[i]!.ws.send(
        JSON.stringify({
          t: "POS",
          lat: 26.148221,
          lng: 73.046267,
          acc: 5,
          heading: i * 30,
          spd: 1.0,
          ts: Date.now(),
        }),
      );
    }
    await new Promise((r) => setTimeout(r, 30));
    const finderClient = players12[roles.findIndex((s) => s.role === "finder")]!;
    finderClient.col.drain();
    await runInDurableObject(fullStub, (instance) => {
      (instance as unknown as { nextRevealAtMs: number | null }).nextRevealAtMs = Date.now() - 10;
    });
    await runDurableObjectAlarm(fullStub);
    const fullReveal = await finderClient.col.waitFor("REVEAL");
    expect(fullReveal.circles.length).toBe(8);

    players12[0]!.col.drain();
    players12[0]!.ws.send(JSON.stringify({ t: "HOST_CTRL", action: "end" }));
    const fullEnd = await players12[0]!.col.waitFor("MATCH_END");
    expect(fullEnd.testMatch).toBe(false);
    expect(fullEnd.stats.length).toBe(12);

    for (const c of players12) {
      c.ws.close(1000, "done");
    }
  });
});
