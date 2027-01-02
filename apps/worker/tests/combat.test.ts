import { SELF, env, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import {
  BALANCE,
  parseServerMessage,
  type FireMessage,
  type RoomConfig,
  type ServerMessage,
} from "@campus/shared";
import { resolveFire, type CombatPlayerSnapshot } from "../src/combat.js";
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

  async function next(timeoutMs: number = 2500): Promise<ServerMessage> {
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
    timeoutMs: number = 2500,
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

  function drain(): void {
    queue.splice(0, queue.length);
  }

  return { next, waitFor, drain };
}

async function connectPlayer(roomCode: string, playerId: string, name: string) {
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
      token: null,
      clientTs: Date.now(),
    }),
  );

  const joinOk = await col.waitFor("JOIN_OK");
  return { ws, col, joinOk };
}

const PILOT_CONFIG: RoomConfig = {
  mode: "solo",
  scope: "full",
  mapId: "pilot-v0",
  huntSec: 900,
  durationSec: 600,
  hideSec: 0,
  revealEverySec: 180,
  hiderSeesFinders: false,
  allowManualAim: true,
  testMatch: true,
};

function makeSnapshot(
  overrides: Partial<CombatPlayerSnapshot> & { playerId: string },
): CombatPlayerSnapshot {
  return {
    name: "Player",
    team: "red",
    alive: true,
    hp: 100,
    activeSlot: 1,
    mag: 30,
    reloading: false,
    swapUntil: 0,
    lastFireAtMs: null,
    lastFireSeq: -1,
    spawnProtectedUntilMs: 0,
    zoneType: "battle",
    pos: { lat: 26.148938, lng: 73.04748, acc: 5, spd: 0 },
    lastPosServerTs: 10000,
    prevPos: null,
    prevPosServerTs: null,
    gpsLost: false,
    ...overrides,
  };
}

function makeFireMsg(overrides: Partial<FireMessage> = {}): FireMessage {
  return {
    t: "FIRE",
    seq: 1,
    ts: 10000,
    pos: { lat: 26.148938, lng: 73.04748, acc: 5, spd: 0 },
    heading: 180,
    claim: {
      v: 1,
      ai: "online",
      hasTarget: true,
      head: false,
      conf: 0.9,
      bboxH: 0.25,
      ageMs: 40,
    },
    ...overrides,
  };
}

describe("Combat resolution & pilot-v0 loader (Issue #27 / Rules §§4.2-4.3)", () => {
  it("loads maps/pilot-v0.geojson with exact canonical mapHash", async () => {
    const loaded = await staticMapLoader.getMap("pilot-v0");
    expect(loaded).not.toBeNull();
    expect(loaded?.mapHash).toBe(
      "a9918a2f35b90e1cd97cd32bc3c4424cf44cee8cc13125e46bca8e48c024b226",
    );
    expect(loaded?.flat.allWalls.length).toBeGreaterThanOrEqual(3);
    expect(loaded?.flat.solidWalls.length).toBeGreaterThanOrEqual(1);
  });

  it("loads draft maps/campus-v1.geojson in Worker mapLoader with sealed mapHash and bounded size", async () => {
    const loaded = await staticMapLoader.getMap("campus-v1");
    expect(loaded).not.toBeNull();
    expect(loaded?.raw.meta.status).toBe("draft-unverified");
    expect(loaded?.mapHash).toMatch(/^[0-9a-f]{64}$/);
    expect(loaded?.mapHash).toBe(loaded?.raw.meta.hash);
    expect(loaded?.flat.nodes.some((n) => n.kind === "junction")).toBe(true);
    expect(loaded?.flat.edges.every((e) => e.weight > 0)).toBe(true);
    expect(loaded?.flat.solidWalls.length).toBeGreaterThan(100);
  });

  it("rejects failed preconditions, treats weak AI claims as misses, and enforces solid vs glass/fence walls on pilot-v0", async () => {
    const loaded = await staticMapLoader.getMap("pilot-v0");
    if (!loaded) throw new Error("pilot-v0 missing");
    const map = loaded.flat;

    const shooter = makeSnapshot({
      playerId: "10000000-0000-4000-8000-000000000001",
      name: "Shooter",
      team: "red",
      pos: { lat: 26.148221, lng: 73.046267, acc: 5, spd: 0 }, // JIET Mess (north of solid wall w_pilot_01)
    });
    const victimBehindSolid = makeSnapshot({
      playerId: "20000000-0000-4000-8000-000000000002",
      name: "BehindSolid",
      team: "blue",
      pos: { lat: 26.147959, lng: 73.046279, acc: 5, spd: 0 }, // Volleyball Court (south of w_pilot_01)
    });
    const enemy = (a: CombatPlayerSnapshot, b: CombatPlayerSnapshot) => a.team !== b.team;

    // Speed lock > 2.5 m/s -> rejected
    const speedReject = resolveFire({
      shooter,
      players: [shooter, victimBehindSolid],
      msg: makeFireMsg({ pos: { lat: 26.148221, lng: 73.046267, acc: 5, spd: 3.1 }, heading: 177 }),
      map,
      config: PILOT_CONFIG,
      phase: "HUNT",
      now: 10000,
      areEnemies: enemy,
    });
    expect(speedReject.kind).toBe("rejected");
    if (speedReject.kind === "rejected") expect(speedReject.hitResult.reason).toBe("SAFETY_LOCK");

    // Wrong phase -> rejected
    const wrongPhase = resolveFire({
      shooter,
      players: [shooter, victimBehindSolid],
      msg: makeFireMsg({ pos: shooter.pos!, heading: 177 }),
      map,
      config: PILOT_CONFIG,
      phase: "HIDE",
      now: 10000,
      areEnemies: enemy,
    });
    expect(wrongPhase.kind).toBe("rejected");
    if (wrongPhase.kind === "rejected") expect(wrongPhase.hitResult.reason).toBe("WRONG_PHASE");

    // Weak AI claim -> miss (not rejected)
    const weakClaim = resolveFire({
      shooter,
      players: [shooter, victimBehindSolid],
      msg: makeFireMsg({
        pos: shooter.pos!,
        heading: 177,
        claim: {
          v: 1,
          ai: "online",
          hasTarget: true,
          head: false,
          conf: 0.3,
          bboxH: 0.25,
          ageMs: 40,
        },
      }),
      map,
      config: PILOT_CONFIG,
      phase: "HUNT",
      now: 10000,
      areEnemies: enemy,
    });
    expect(weakClaim.kind).toBe("miss");
    expect(weakClaim.hitResult.mode).toBe("ai");

    // Solid wall w_pilot_01 blocks shot between Mess and Volleyball Court
    const blockedBySolid = resolveFire({
      shooter,
      players: [shooter, victimBehindSolid],
      msg: makeFireMsg({ pos: shooter.pos!, heading: 177 }),
      map,
      config: PILOT_CONFIG,
      phase: "HUNT",
      now: 10000,
      areEnemies: enemy,
    });
    expect(blockedBySolid.kind).toBe("miss");

    // Glass wall w_pilot_02 allows shot through
    const glassShooter = makeSnapshot({
      playerId: shooter.playerId,
      team: "red",
      pos: { lat: 26.148938, lng: 73.04748, acc: 5, spd: 0 }, // Central Library (north of w_pilot_02)
    });
    const glassTarget = makeSnapshot({
      playerId: victimBehindSolid.playerId,
      team: "blue",
      pos: { lat: 26.14865, lng: 73.04748, acc: 5, spd: 0 }, // south of w_pilot_02
      lastPosServerTs: 10000,
    });
    const hitThroughGlass = resolveFire({
      shooter: glassShooter,
      players: [glassShooter, glassTarget],
      msg: makeFireMsg({ pos: glassShooter.pos!, heading: 180 }),
      map,
      config: PILOT_CONFIG,
      phase: "HUNT",
      now: 10000,
      areEnemies: enemy,
    });
    expect(hitThroughGlass.kind).toBe("hit");

    // Fence wall w_pilot_03 allows shot through + GPS lost (> 10 s) ignores target (R-94)
    const fenceShooter = makeSnapshot({
      playerId: shooter.playerId,
      team: "red",
      pos: { lat: 26.147511, lng: 73.047437, acc: 5, spd: 0 }, // Canteen (south of w_pilot_03)
    });
    const fenceTarget = makeSnapshot({
      playerId: victimBehindSolid.playerId,
      team: "blue",
      pos: { lat: 26.1478, lng: 73.047437, acc: 5, spd: 0 }, // north of w_pilot_03
      lastPosServerTs: 10000,
    });
    const hitThroughFence = resolveFire({
      shooter: fenceShooter,
      players: [fenceShooter, fenceTarget],
      msg: makeFireMsg({ pos: fenceShooter.pos!, heading: 0 }),
      map,
      config: PILOT_CONFIG,
      phase: "HUNT",
      now: 10000,
      areEnemies: enemy,
    });
    expect(hitThroughFence.kind).toBe("hit");

    const staleTargetMiss = resolveFire({
      shooter: fenceShooter,
      players: [fenceShooter, fenceTarget],
      msg: makeFireMsg({ pos: fenceShooter.pos!, heading: 0 }),
      map,
      config: PILOT_CONFIG,
      phase: "HUNT",
      now: 10000 + BALANCE.hitValidation.maxGpsAgeMs + 50,
      areEnemies: enemy,
    });
    expect(staleTargetMiss.kind).toBe("miss");

    // AI-offline manual aim (R-47): 0.7x damage, no headshots, 15 deg cone cap, mode="manual"
    const manualHit = resolveFire({
      shooter: fenceShooter,
      players: [fenceShooter, fenceTarget],
      msg: makeFireMsg({
        pos: fenceShooter.pos!,
        heading: 0,
        claim: { v: 1, ai: "offline", hasTarget: false, head: true, conf: 0, bboxH: 0, ageMs: 0 },
      }),
      map,
      config: PILOT_CONFIG,
      phase: "HUNT",
      now: 10000,
      areEnemies: enemy,
    });
    expect(manualHit.kind).toBe("hit");
    if (manualHit.kind === "hit") {
      expect(manualHit.hitResult.mode).toBe("manual");
      expect(manualHit.head).toBe(false);
      expect(manualHit.damage).toBeLessThan(BALANCE.weapons.rifle.bodyDmg);
    }

    const manualWideMiss = resolveFire({
      shooter: fenceShooter,
      players: [fenceShooter, fenceTarget],
      msg: makeFireMsg({
        pos: fenceShooter.pos!,
        heading: 18, // inside close-range 40 deg cone but outside manual 15 deg cap
        claim: { v: 1, ai: "offline", hasTarget: false, head: false, conf: 0, bboxH: 0, ageMs: 0 },
      }),
      map,
      config: PILOT_CONFIG,
      phase: "HUNT",
      now: 10000,
      areEnemies: enemy,
    });
    expect(manualWideMiss.kind).toBe("miss");

    const manualDisabled = resolveFire({
      shooter: fenceShooter,
      players: [fenceShooter, fenceTarget],
      msg: makeFireMsg({
        pos: fenceShooter.pos!,
        heading: 0,
        claim: { v: 1, ai: "offline", hasTarget: false, head: false, conf: 0, bboxH: 0, ageMs: 0 },
      }),
      map,
      config: { ...PILOT_CONFIG, allowManualAim: false },
      phase: "HUNT",
      now: 10000,
      areEnemies: enemy,
    });
    expect(manualDisabled.kind).toBe("rejected");
    if (manualDisabled.kind === "rejected") {
      expect(manualDisabled.hitResult.reason).toBe("MANUAL_AIM_DISABLED");
    }
  });

  it("handles end-to-end SWAP_WEAPON, RELOAD, FIRE miss/hit/kill, and solo respawn via WebSocket + DO", async () => {
    const createRes = await SELF.fetch("https://example.com/api/rooms", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        mode: PILOT_CONFIG.mode,
        scope: PILOT_CONFIG.scope,
        mapId: PILOT_CONFIG.mapId,
        allowManualAim: PILOT_CONFIG.allowManualAim,
        testMatch: PILOT_CONFIG.testMatch,
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { roomCode: string; mapHash: string };
    expect(created.mapHash).toBe(
      "a9918a2f35b90e1cd97cd32bc3c4424cf44cee8cc13125e46bca8e48c024b226",
    );

    const p1 = "10000000-0000-4000-8000-000000000011";
    const p2 = "20000000-0000-4000-8000-000000000022";
    const shooter = await connectPlayer(created.roomCode, p1, "Alpha");
    const target = await connectPlayer(created.roomCode, p2, "Bravo");

    shooter.col.drain();
    target.col.drain();

    shooter.ws.send(JSON.stringify({ t: "READY", ready: true }));
    target.ws.send(JSON.stringify({ t: "READY", ready: true }));
    await new Promise((r) => setTimeout(r, 30));
    shooter.col.drain();
    target.col.drain();

    shooter.ws.send(JSON.stringify({ t: "START_MATCH" }));
    const cd = await shooter.col.waitFor("PHASE");
    expect(cd.phase).toBe("COUNTDOWN");

    const typedEnv = env as unknown as Env;
    const stub = typedEnv.MATCH_ROOM.get(typedEnv.MATCH_ROOM.idFromName(created.roomCode));

    shooter.ws.send(JSON.stringify({ t: "ACK_RULES" }));
    target.ws.send(JSON.stringify({ t: "ACK_RULES" }));
    await new Promise((r) => setTimeout(r, 30));

    await runInDurableObject(stub, (instance) => {
      (instance as unknown as { phaseEndsAtMs: number | null }).phaseEndsAtMs = Date.now() - 10;
    });
    shooter.col.drain();
    target.col.drain();
    await runDurableObjectAlarm(stub);

    const hunt = await shooter.col.waitFor("PHASE");
    expect(hunt.phase).toBe("HUNT");

    const shooterPos = { lat: 26.148938, lng: 73.04748, acc: 5, spd: 0 };
    const targetPos = { lat: 26.14885, lng: 73.04748, acc: 5, spd: 0 }; // ~9.8 m south
    shooter.ws.send(JSON.stringify({ t: "POS", ...shooterPos, heading: 180, ts: Date.now() }));
    target.ws.send(JSON.stringify({ t: "POS", ...targetPos, heading: 0, ts: Date.now() }));
    await new Promise((r) => setTimeout(r, 30));
    shooter.col.drain();
    target.col.drain();

    // Target fires 1 shot so we can verify R-71 restores full ammo upon respawn
    target.ws.send(
      JSON.stringify({
        t: "FIRE",
        seq: 1,
        ts: Date.now(),
        pos: targetPos,
        heading: 90,
        claim: { v: 1, ai: "online", hasTarget: false, head: false, conf: 0, bboxH: 0, ageMs: 10 },
      }),
    );
    await target.col.waitFor("HIT_RESULT");
    const targetAfterShot = await target.col.waitFor("STATE");
    expect(targetAfterShot.weapon.mag).toBe(BALANCE.weapons.rifle.magSize - 1);

    // 1. SWAP_WEAPON locks firing for 400 ms (SWAPPING, 0 ammo spent)
    shooter.ws.send(JSON.stringify({ t: "SWAP_WEAPON", seq: 1, ts: Date.now() }));
    const swappedState = await shooter.col.waitFor("STATE");
    expect(swappedState.weapon.slot).toBe(2);
    expect(swappedState.weapon.id).toBe("sidearm");

    shooter.ws.send(
      JSON.stringify({
        t: "FIRE",
        seq: 1,
        ts: Date.now(),
        pos: shooterPos,
        heading: 180,
        claim: {
          v: 1,
          ai: "online",
          hasTarget: true,
          head: false,
          conf: 0.9,
          bboxH: 0.25,
          ageMs: 30,
        },
      }),
    );
    const swapRejected = await shooter.col.waitFor("HIT_RESULT");
    expect(swapRejected.outcome).toBe("rejected");
    expect(swapRejected.reason).toBe("SWAPPING");

    // Wait past 400 ms swap lock
    await new Promise((r) => setTimeout(r, BALANCE.weaponSwap.swapMs + 50));

    // 2. Miss without AI lock STILL spends 1 sidearm ammo (R-46a: 12 -> 11)
    shooter.col.drain();
    shooter.ws.send(
      JSON.stringify({
        t: "FIRE",
        seq: 2,
        ts: Date.now(),
        pos: shooterPos,
        heading: 180,
        claim: {
          v: 1,
          ai: "online",
          hasTarget: false,
          head: false,
          conf: 0.1,
          bboxH: 0.0,
          ageMs: 20,
        },
      }),
    );
    const missRes = await shooter.col.waitFor("HIT_RESULT");
    expect(missRes.outcome).toBe("miss");
    const afterMissState = await shooter.col.waitFor("STATE");
    expect(afterMissState.weapon.mag).toBe(BALANCE.weapons.sidearm.magSize - 1);

    // 3. RELOAD cancelled by SWAP_WEAPON back to rifle (slot 1)
    shooter.ws.send(JSON.stringify({ t: "RELOAD", seq: 3, ts: Date.now() }));
    const reloadingState = await shooter.col.waitFor("STATE");
    expect(reloadingState.weapon.reloading).toBe(true);

    shooter.ws.send(JSON.stringify({ t: "SWAP_WEAPON", seq: 4, ts: Date.now() }));
    const canceledReloadState = await shooter.col.waitFor("STATE");
    expect(canceledReloadState.weapon.slot).toBe(1);
    expect(canceledReloadState.weapon.reloading).toBe(false);

    await new Promise((r) =>
      setTimeout(r, Math.max(BALANCE.weaponSwap.swapMs, BALANCE.weapons.rifle.fireIntervalMs) + 50),
    );
    shooter.col.drain();
    target.col.drain();

    // 4. Rifle shots eliminate target dynamically using balance.json headDmg (100 HP / 30 = 4 headshots)
    const shotsToKill = Math.ceil(BALANCE.roles.free.hp / BALANCE.weapons.rifle.headDmg);
    for (let s = 1; s <= shotsToKill; s += 1) {
      shooter.ws.send(
        JSON.stringify({
          t: "FIRE",
          seq: 10 + s,
          ts: Date.now(),
          pos: shooterPos,
          heading: 180,
          claim: {
            v: 1,
            ai: "online",
            hasTarget: true,
            head: true,
            conf: 0.92,
            bboxH: 0.3,
            ageMs: 30,
          },
        }),
      );
      const hitRes = await shooter.col.waitFor("HIT_RESULT");
      expect(hitRes.reason).toBeUndefined();
      expect(hitRes).toMatchObject({ outcome: "hit", head: true, kill: s === shotsToKill });
      const dmgMsg = await target.col.waitFor("DAMAGE");
      expect(dmgMsg.dmg).toBe(BALANCE.weapons.rifle.headDmg);
      if (s < shotsToKill) {
        await new Promise((r) => setTimeout(r, BALANCE.weapons.rifle.fireIntervalMs + 50));
      }
    }

    const killFeed = await shooter.col.waitFor("KILL_FEED");
    expect(killFeed.victimId).toBe(p2);
    expect(killFeed.killerId).toBe(p1);
    expect(killFeed.weapon).toBe("rifle");

    const eliminated = await target.col.waitFor("ELIMINATED");
    expect(eliminated.reason).toBe("SHOT");
    expect(eliminated.killerName).toBe("Alpha");
    expect(eliminated.weapon).toBe("rifle");
    expect(eliminated.head).toBe(true);
    expect(typeof eliminated.distanceM).toBe("number");
    expect(eliminated.distanceM).toBeGreaterThanOrEqual(0);
    expect(eliminated.respawnAt).not.toBeNull();

    // 5. Fast-forward DO respawn timer & trigger alarm to verify solo respawn + spawn protection
    await runInDurableObject(stub, (instance) => {
      const playersMap = (
        instance as unknown as { players: Map<string, { respawnAtMs: number | null }> }
      ).players;
      const victimState = playersMap.get(p2);
      if (victimState) {
        victimState.respawnAtMs = Date.now() - 50;
      }
    });
    target.col.drain();
    await runDurableObjectAlarm(stub);
    const respawnedState = await target.col.waitFor("STATE");
    expect(respawnedState.alive).toBe(true);
    expect(respawnedState.hp).toBe(BALANCE.roles.free.hp);
    expect(respawnedState.weapon.mag).toBe(BALANCE.weapons.rifle.magSize);
    expect(respawnedState.weapon.reserve).toBe(BALANCE.roles.free.reserveAmmo.rifle);

    // 6. Reload rifle (8 -> 12) and settle via alarm, verifying spawn protection blocks shot within 3s
    await new Promise((r) => setTimeout(r, BALANCE.weapons.rifle.fireIntervalMs + 50));
    shooter.col.drain();
    shooter.ws.send(
      JSON.stringify({
        t: "FIRE",
        seq: 20,
        ts: Date.now(),
        pos: shooterPos,
        heading: 180,
        claim: {
          v: 1,
          ai: "online",
          hasTarget: true,
          head: false,
          conf: 0.9,
          bboxH: 0.25,
          ageMs: 30,
        },
      }),
    );
    const spawnProtectedMiss = await shooter.col.waitFor("HIT_RESULT");
    expect(spawnProtectedMiss).toMatchObject({ outcome: "miss" });
    await shooter.col.waitFor("STATE");

    shooter.ws.send(JSON.stringify({ t: "RELOAD", seq: 21, ts: Date.now() }));
    const rifleReloading = await shooter.col.waitFor("STATE");
    expect(rifleReloading.weapon.reloading).toBe(true);

    await runInDurableObject(stub, (instance) => {
      const playersMap = (
        instance as unknown as { players: Map<string, { reloadEndsAtMs: number | null }> }
      ).players;
      const shooterState = playersMap.get(p1);
      if (shooterState) {
        shooterState.reloadEndsAtMs = Date.now() - 20;
      }
    });
    shooter.col.drain();
    await runDurableObjectAlarm(stub);
    const reloadedState = await shooter.col.waitFor("STATE");
    expect(reloadedState.weapon.reloading).toBe(false);
    expect(reloadedState.weapon.mag).toBe(BALANCE.weapons.rifle.magSize);

    shooter.ws.close(1000, "done");
    target.ws.close(1000, "done");
  });

  it("enforces SAFE_ZONE rejection, hide_seek ALL_HIDERS_OUT win condition (R-80), and solo tie-breaks (R-82)", async () => {
    const createRes = await SELF.fetch("https://example.com/api/rooms", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        mode: "hide_seek",
        mapId: "campus-stub-v0",
        testMatch: true,
        hideSec: 10,
        huntSec: 120,
        revealEverySec: 20,
      }),
    });
    expect(createRes.status).toBe(201);
    const { roomCode } = (await createRes.json()) as { roomCode: string };

    const p1 = "30000000-0000-4000-8000-000000000001";
    const p2 = "40000000-0000-4000-8000-000000000002";
    const c1 = await connectPlayer(roomCode, p1, "FinderOrHider1");
    const c2 = await connectPlayer(roomCode, p2, "FinderOrHider2");
    c1.ws.send(JSON.stringify({ t: "ACK_RULES" }));
    c2.ws.send(JSON.stringify({ t: "ACK_RULES" }));
    c1.ws.send(JSON.stringify({ t: "START_MATCH" }));
    await c1.col.waitFor("PHASE");

    const typedEnv = env as unknown as Env;
    const stub = typedEnv.MATCH_ROOM.get(typedEnv.MATCH_ROOM.idFromName(roomCode));
    // Skip COUNTDOWN -> HIDE, then HIDE -> HUNT
    await runInDurableObject(stub, (instance) => {
      (instance as unknown as { phaseEndsAtMs: number | null }).phaseEndsAtMs = Date.now() - 10;
    });
    c1.col.drain();
    c2.col.drain();
    await runDurableObjectAlarm(stub);
    const hidePhase = await c1.col.waitFor("PHASE");
    expect(hidePhase.phase).toBe("HIDE");

    await runInDurableObject(stub, (instance) => {
      (instance as unknown as { phaseEndsAtMs: number | null }).phaseEndsAtMs = Date.now() - 10;
    });
    c1.col.drain();
    c2.col.drain();
    await runDurableObjectAlarm(stub);
    const huntPhase = await c1.col.waitFor("PHASE");
    expect(huntPhase.phase).toBe("HUNT");

    const s1 = await c1.col.waitFor("STATE");
    const finder = s1.role === "finder" ? c1 : c2;
    const hider = s1.role === "hider" ? c1 : c2;

    // 1. Safe-zone FIRE rejection on campus-stub-v0 z_safe_01 (26.2739, 73.00895) spends 0 ammo
    const safePos = { lat: 26.2739, lng: 73.00895, acc: 5, spd: 0 };
    finder.ws.send(JSON.stringify({ t: "POS", ...safePos, heading: 180, ts: Date.now() }));
    await new Promise((r) => setTimeout(r, 20));
    finder.col.drain();
    finder.ws.send(
      JSON.stringify({
        t: "FIRE",
        seq: 1,
        ts: Date.now(),
        pos: safePos,
        heading: 180,
        claim: {
          v: 1,
          ai: "online",
          hasTarget: true,
          head: true,
          conf: 0.9,
          bboxH: 0.3,
          ageMs: 20,
        },
      }),
    );
    const safeReject = await finder.col.waitFor("HIT_RESULT");
    expect(safeReject.outcome).toBe("rejected");
    expect(safeReject.reason).toBe("SAFE_ZONE");

    // 2. Eliminate only Hider in open battle zone -> MATCH_END with winner "finders" (R-80)
    const openFinder = { lat: 26.2732, lng: 73.00845, acc: 5, spd: 0 };
    const openHider = { lat: 26.27312, lng: 73.00845, acc: 5, spd: 0 };
    finder.ws.send(JSON.stringify({ t: "POS", ...openFinder, heading: 180, ts: Date.now() }));
    hider.ws.send(JSON.stringify({ t: "POS", ...openHider, heading: 0, ts: Date.now() }));
    await new Promise((r) => setTimeout(r, 30));
    finder.col.drain();
    hider.col.drain();

    const shotsNeeded = Math.ceil(BALANCE.roles.hider.hp / BALANCE.weapons.rifle.headDmg);
    for (let s = 1; s <= shotsNeeded; s += 1) {
      finder.ws.send(
        JSON.stringify({
          t: "FIRE",
          seq: 10 + s,
          ts: Date.now(),
          pos: openFinder,
          heading: 180,
          claim: {
            v: 1,
            ai: "online",
            hasTarget: true,
            head: true,
            conf: 0.95,
            bboxH: 0.3,
            ageMs: 20,
          },
        }),
      );
      const res = await finder.col.waitFor("HIT_RESULT");
      expect(res.outcome).toBe("hit");
      if (s < shotsNeeded) {
        await new Promise((r) => setTimeout(r, BALANCE.weapons.rifle.fireIntervalMs + 50));
      }
    }

    const matchEnd = await hider.col.waitFor("MATCH_END");
    expect(matchEnd.winner).toBe("finders");
    expect(matchEnd.reason).toBe("ALL_HIDERS_OUT");
    expect(matchEnd.testMatch).toBe(true);

    // 3. Verify R-82 solo leader tie-break (kills -> fewer deaths -> earlier lastKillAtMs)
    const tieWinner = await runInDurableObject(stub, (instance) => {
      const inst = instance as unknown as {
        config: { mode: string };
        players: Map<
          string,
          { kills: number; deaths: number; lastKillAtMs: number | null; team: string }
        >;
        determineLeaderWinner: () => string;
      };
      inst.config.mode = "solo";
      const [first, second] = [...inst.players.entries()];
      if (first && second) {
        first[1].kills = 3;
        first[1].deaths = 1;
        first[1].lastKillAtMs = 5000;
        second[1].kills = 3;
        second[1].deaths = 1;
        second[1].lastKillAtMs = 2000; // earlier last kill wins tie
      }
      return inst.determineLeaderWinner();
    });
    expect(tieWinner).toBe(p2);

    c1.ws.close(1000, "done");
    c2.ws.close(1000, "done");
  });

  it("handles Week-4 PICKUP, USE_ITEM (health_kit + ammo_pack), PASS_ITEM, cancelOnDamage, and pre-GPS prevPos reset", async () => {
    const createRes = await SELF.fetch("https://example.com/api/rooms", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        mode: "team_battle",
        mapId: "campus-stub-v0",
        testMatch: true,
        durationSec: 120,
        huntSec: 120,
        revealEverySec: 20,
      }),
    });
    expect(createRes.status).toBe(201);
    const { roomCode } = (await createRes.json()) as { roomCode: string };

    const ids = [
      "50000000-0000-4000-8000-000000000001",
      "50000000-0000-4000-8000-000000000002",
      "50000000-0000-4000-8000-000000000003",
    ] as const;
    const clients = await Promise.all([
      connectPlayer(roomCode, ids[0], "P1"),
      connectPlayer(roomCode, ids[1], "P2"),
      connectPlayer(roomCode, ids[2], "P3"),
    ]);

    for (const c of clients) {
      c.ws.send(JSON.stringify({ t: "ACK_RULES" }));
    }
    clients[0].ws.send(JSON.stringify({ t: "START_MATCH" }));
    await clients[0].col.waitFor("PHASE");

    const typedEnv = env as unknown as Env;
    const stub = typedEnv.MATCH_ROOM.get(typedEnv.MATCH_ROOM.idFromName(roomCode));

    // Wait > 60 ms intentionally so we also regression-test pre-GPS placeholder prevPos reset
    await new Promise((r) => setTimeout(r, 70));
    await runInDurableObject(stub, (instance) => {
      (instance as unknown as { phaseEndsAtMs: number | null }).phaseEndsAtMs = Date.now() - 10;
    });
    for (const c of clients) c.col.drain();
    await runDurableObjectAlarm(stub);

    const states = await Promise.all(clients.map((c) => c.col.waitFor("STATE")));
    const redClients = clients.filter((_, idx) => states[idx]?.team === "red");
    const blueClients = clients.filter((_, idx) => states[idx]?.team === "blue");
    expect(redClients.length).toBe(2);
    expect(blueClients.length).toBe(1);

    const [mate1, mate2] = redClients;
    const [enemy] = blueClients;
    if (!mate1 || !mate2 || !enemy) throw new Error("Missing team players");

    // n_loot_01 on STUB_MAP is [73.00945, 26.27315] (assigned health_kit at idx 0)
    const lootPos = { lat: 26.27315, lng: 73.00945, acc: 5, spd: 0 };
    const farPos = { lat: 26.2739, lng: 73.0085, acc: 5, spd: 0 };
    const enemyPos = { lat: 26.27323, lng: 73.00945, acc: 5, spd: 0 }; // ~8.9 m north

    // Place mate1 far first, then send POS after > 60 ms and verify prevPos stayed null on first POS
    mate1.ws.send(JSON.stringify({ t: "POS", ...farPos, heading: 0, ts: Date.now() }));
    mate2.ws.send(JSON.stringify({ t: "POS", ...lootPos, heading: 0, ts: Date.now() }));
    enemy.ws.send(JSON.stringify({ t: "POS", ...enemyPos, heading: 180, ts: Date.now() }));
    await new Promise((r) => setTimeout(r, 30));

    const prevPosAfterFirst = await runInDurableObject(stub, (instance) => {
      const playersMap = (instance as unknown as { players: Map<string, { prevPos: unknown }> })
        .players;
      return playersMap.get(mate1.joinOk.you.id)?.prevPos;
    });
    expect(prevPosAfterFirst).toBeNull();

    // PICKUP while far from n_loot_01 -> rejected
    mate1.col.drain();
    mate1.ws.send(JSON.stringify({ t: "PICKUP", seq: 1, nodeId: "n_loot_01" }));
    const tooFarErr = await mate1.col.waitFor("ERROR");
    expect(tooFarErr.code).toBe("INVALID_STATE");

    // Move mate1 onto n_loot_01 -> PICKUP health_kit succeeds
    mate1.ws.send(JSON.stringify({ t: "POS", ...lootPos, heading: 0, ts: Date.now() }));
    await new Promise((r) => setTimeout(r, 20));
    mate1.col.drain();
    mate1.ws.send(JSON.stringify({ t: "PICKUP", seq: 2, nodeId: "n_loot_01" }));
    const pickedState = await mate1.col.waitFor("STATE");
    expect(pickedState.items.health_kit).toBe(1);

    // Respawn cooldown blocks second immediate PICKUP
    mate1.ws.send(JSON.stringify({ t: "PICKUP", seq: 3, nodeId: "n_loot_01" }));
    const cooldownErr = await mate1.col.waitFor("ERROR");
    expect(cooldownErr.code).toBe("INVALID_STATE");

    // PASS_ITEM to enemy blocked (R-52 sameTeamOnly)
    mate1.ws.send(
      JSON.stringify({
        t: "PASS_ITEM",
        seq: 4,
        item: "health_kit",
        toPlayerId: enemy.joinOk.you.id,
        hint: { score: 0.9, method: "manual" },
      }),
    );
    const enemyPassErr = await mate1.col.waitFor("ERROR");
    expect(enemyPassErr.code).toBe("INVALID_STATE");

    // PASS_ITEM to teammate mate2 succeeds & sends ITEM_RECEIVED
    mate2.col.drain();
    mate1.col.drain();
    mate1.ws.send(
      JSON.stringify({
        t: "PASS_ITEM",
        seq: 5,
        item: "health_kit",
        toPlayerId: mate2.joinOk.you.id,
        hint: { score: 0.9, method: "bearing+color" },
      }),
    );
    const received = await mate2.col.waitFor("ITEM_RECEIVED");
    expect(received.item).toBe("health_kit");
    expect(received.fromPlayerId).toBe(mate1.joinOk.you.id);
    const mate2AfterPass = await mate2.col.waitFor("STATE");
    expect(mate2AfterPass.items.health_kit).toBe(1);

    // USE_ITEM health_kit at full 100 HP rejected
    mate2.ws.send(JSON.stringify({ t: "USE_ITEM", seq: 6, item: "health_kit" }));
    const fullHpErr = await mate2.col.waitFor("ERROR");
    expect(fullHpErr.code).toBe("INVALID_STATE");

    // Move mate1 away so mate2 is cleanly targeted by enemy
    mate1.ws.send(JSON.stringify({ t: "POS", ...farPos, heading: 0, ts: Date.now() }));
    await new Promise((r) => setTimeout(r, 20));

    // Enemy shoots mate2 twice -> drops HP (100 -> 91 -> 82); damage cancels in-progress heal!
    enemy.col.drain();
    mate2.col.drain();
    enemy.ws.send(
      JSON.stringify({
        t: "FIRE",
        seq: 1,
        ts: Date.now(),
        pos: enemyPos,
        heading: 180,
        claim: {
          v: 1,
          ai: "online",
          hasTarget: true,
          head: false,
          conf: 0.9,
          bboxH: 0.3,
          ageMs: 20,
        },
      }),
    );
    const hit1 = await enemy.col.waitFor("HIT_RESULT");
    expect(hit1.outcome).toBe("hit");
    expect(hit1.targetId).toBe(mate2.joinOk.you.id);
    const dmg1 = await mate2.col.waitFor("DAMAGE");
    expect(dmg1.hp).toBe(BALANCE.roles.free.hp - BALANCE.weapons.rifle.bodyDmg);

    // Start health_kit channel, then take damage -> cancelOnDamage clears heal channel
    mate2.ws.send(JSON.stringify({ t: "USE_ITEM", seq: 7, item: "health_kit" }));
    await mate2.col.waitFor("STATE");
    await new Promise((r) => setTimeout(r, BALANCE.weapons.rifle.fireIntervalMs + 50));

    mate2.col.drain();
    enemy.ws.send(
      JSON.stringify({
        t: "FIRE",
        seq: 2,
        ts: Date.now(),
        pos: enemyPos,
        heading: 180,
        claim: {
          v: 1,
          ai: "online",
          hasTarget: true,
          head: false,
          conf: 0.9,
          bboxH: 0.3,
          ageMs: 20,
        },
      }),
    );
    const hit2 = await enemy.col.waitFor("HIT_RESULT");
    expect(hit2.outcome).toBe("hit");
    const dmg2 = await mate2.col.waitFor("DAMAGE");
    expect(dmg2.hp).toBe(BALANCE.roles.free.hp - 2 * BALANCE.weapons.rifle.bodyDmg);

    // Re-grant health_kit + ammo_pack and settle heal after healDurationMs -> min(maxHp, hp + 35) & +24 reserve
    await runInDurableObject(stub, (instance) => {
      const playersMap = (
        instance as unknown as {
          players: Map<
            string,
            {
              items: { health_kit: number; ammo_pack: number };
              healingEndsAtMs: number | null;
            }
          >;
        }
      ).players;
      const p = playersMap.get(mate2.joinOk.you.id);
      if (p) {
        expect(p.healingEndsAtMs).toBeNull();
        p.items.health_kit = 1;
        p.items.ammo_pack = 1;
      }
    });

    mate2.col.drain();
    mate2.ws.send(JSON.stringify({ t: "USE_ITEM", seq: 8, item: "ammo_pack" }));
    const ammoState = await mate2.col.waitFor("STATE");
    expect(ammoState.weapon.reserve).toBe(
      BALANCE.roles.free.reserveAmmo.rifle + BALANCE.items.ammo_pack.ammo,
    );

    mate2.ws.send(JSON.stringify({ t: "USE_ITEM", seq: 9, item: "health_kit" }));
    await mate2.col.waitFor("STATE");
    await runInDurableObject(stub, (instance) => {
      const playersMap = (
        instance as unknown as {
          players: Map<string, { healingEndsAtMs: number | null }>;
        }
      ).players;
      const p = playersMap.get(mate2.joinOk.you.id);
      if (p) p.healingEndsAtMs = Date.now() - 10;
    });
    mate2.col.drain();
    await runDurableObjectAlarm(stub);
    const healedState = await mate2.col.waitFor("STATE");
    expect(healedState.hp).toBe(
      Math.min(
        BALANCE.roles.free.hp,
        BALANCE.roles.free.hp -
          2 * BALANCE.weapons.rifle.bodyDmg +
          BALANCE.items.health_kit.healAmount,
      ),
    );

    for (const c of clients) c.ws.close(1000, "done");
  });

  it("CHANGE-002 unit checks: fireRate slack, sidearm semi cadence, maxShotsPerSecond, and claim.zoom", async () => {
    const loaded = await staticMapLoader.getMap("pilot-v0");
    if (!loaded) throw new Error("pilot-v0 missing");
    const map = loaded.flat;

    const posA = { lat: 26.149334, lng: 73.04708, acc: 5, spd: 0 };
    const posB = { lat: 26.149514, lng: 73.04708, acc: 5, spd: 0 };
    const enemy = (a: CombatPlayerSnapshot, b: CombatPlayerSnapshot) => a.team !== b.team;

    const target = makeSnapshot({
      playerId: "20000000-0000-4000-8000-000000000002",
      team: "blue",
      pos: posB,
    });

    // Early by 20 ms (within 30 ms intervalSlackMs) -> accepted
    const slackOk = resolveFire({
      shooter: makeSnapshot({
        playerId: "10000000-0000-4000-8000-000000000001",
        team: "red",
        pos: posA,
        lastFireAtMs: 10000 - (BALANCE.weapons.rifle.fireIntervalMs - 20),
      }),
      players: [target],
      msg: makeFireMsg({ pos: posA, heading: 0 }),
      map,
      config: PILOT_CONFIG,
      phase: "HUNT",
      now: 10000,
      areEnemies: enemy,
    });
    expect(slackOk.kind).toBe("hit");

    // Early by 60 ms (beyond 30 ms intervalSlackMs) -> rejected FIRE_RATE
    const tooEarly = resolveFire({
      shooter: makeSnapshot({
        playerId: "10000000-0000-4000-8000-000000000001",
        team: "red",
        pos: posA,
        lastFireAtMs: 10000 - (BALANCE.weapons.rifle.fireIntervalMs - 60),
      }),
      players: [target],
      msg: makeFireMsg({ pos: posA, heading: 0 }),
      map,
      config: PILOT_CONFIG,
      phase: "HUNT",
      now: 10000,
      areEnemies: enemy,
    });
    expect(tooEarly.kind).toBe("rejected");
    if (tooEarly.kind === "rejected") expect(tooEarly.hitResult.reason).toBe("FIRE_RATE");

    // Sidearm spaced < 220 - 30 ms -> rejected FIRE_RATE
    const sidearmTooFast = resolveFire({
      shooter: makeSnapshot({
        playerId: "10000000-0000-4000-8000-000000000001",
        team: "red",
        activeSlot: 2,
        mag: BALANCE.weapons.sidearm.magSize,
        pos: posA,
        lastFireAtMs: 10000 - (BALANCE.weapons.sidearm.fireIntervalMs - 50),
      }),
      players: [target],
      msg: makeFireMsg({ pos: posA, heading: 0 }),
      map,
      config: PILOT_CONFIG,
      phase: "HUNT",
      now: 10000,
      areEnemies: enemy,
    });
    expect(sidearmTooFast.kind).toBe("rejected");
    if (sidearmTooFast.kind === "rejected")
      expect(sidearmTooFast.hitResult.reason).toBe("FIRE_RATE");

    // > maxShotsPerSecond (10 shots in last 1000 ms) -> excess rejected FIRE_RATE
    const recentTen = Array.from(
      { length: BALANCE.fireRules.maxShotsPerSecond },
      (_, idx) => 9050 + idx * 90,
    );
    const overCap = resolveFire({
      shooter: makeSnapshot({
        playerId: "10000000-0000-4000-8000-000000000001",
        team: "red",
        pos: posA,
        lastFireAtMs: 9900, // >= 90ms min interval, still blocked by 10/s cap
        recentShotTsMs: recentTen,
      }),
      players: [target],
      msg: makeFireMsg({ pos: posA, heading: 0 }),
      map,
      config: PILOT_CONFIG,
      phase: "HUNT",
      now: 10000,
      areEnemies: enemy,
    });
    expect(overCap.kind).toBe("rejected");
    if (overCap.kind === "rejected") expect(overCap.hitResult.reason).toBe("FIRE_RATE");

    // claim.zoom = 2.2 accepted with identical hit/damage geometry
    const scopedHit = resolveFire({
      shooter: makeSnapshot({
        playerId: "10000000-0000-4000-8000-000000000001",
        team: "red",
        pos: posA,
      }),
      players: [target],
      msg: makeFireMsg({
        pos: posA,
        heading: 0,
        claim: {
          v: 1,
          ai: "online",
          hasTarget: true,
          head: false,
          conf: 0.9,
          bboxH: 0.25,
          ageMs: 40,
          zoom: BALANCE.scope.zoom,
        },
      }),
      map,
      config: PILOT_CONFIG,
      phase: "HUNT",
      now: 10000,
      areEnemies: enemy,
    });
    expect(scopedHit.kind).toBe("hit");
    expect(
      slackOk.kind === "hit" && scopedHit.kind === "hit" && scopedHit.damage === slackOk.damage,
    ).toBe(true);
  });

  it("CHANGE-002 E2E: 8 auto-rifle shots in 1 s, auto-reload at 0 mag, swap cancels auto-reload, and reserve bounds", async () => {
    const createRes = await SELF.fetch("https://example.com/api/rooms", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        mode: "solo",
        scope: "classic",
        mapId: "campus-stub-v0",
        testMatch: true,
      }),
    });
    const { roomCode } = (await createRes.json()) as { roomCode: string };

    const p1 = "10000000-0000-4000-8000-000000000051";
    const p2 = "20000000-0000-4000-8000-000000000052";
    const shooter = await connectPlayer(roomCode, p1, "AutoShooter");
    const target = await connectPlayer(roomCode, p2, "Dummy");
    shooter.col.drain();

    shooter.ws.send(JSON.stringify({ t: "ACK_RULES" }));
    target.ws.send(JSON.stringify({ t: "ACK_RULES" }));
    shooter.ws.send(JSON.stringify({ t: "START_MATCH" }));
    await shooter.col.waitFor("PHASE");

    const typedEnv = env as unknown as Env;
    const stub = typedEnv.MATCH_ROOM.get(typedEnv.MATCH_ROOM.idFromName(roomCode));
    await runInDurableObject(stub, (instance) => {
      (instance as unknown as { phaseEndsAtMs: number | null }).phaseEndsAtMs = Date.now() - 10;
    });
    await runDurableObjectAlarm(stub);
    await shooter.col.waitFor("PHASE");
    const initState = await shooter.col.waitFor("STATE");
    expect(initState.weapon.fireMode).toBe("auto");
    expect(initState.weapon.reloadEndsAt).toBeNull();

    const shootPos = { lat: 26.2735, lng: 73.0085, acc: 5, spd: 0 };
    const noHitClaim = {
      v: 1 as const,
      ai: "online" as const,
      hasTarget: false,
      head: false,
      conf: 0,
      bboxH: 0,
      ageMs: 0,
      zoom: 2.2,
    };

    // 8 rifle shots spaced ~115 ms (~805 ms total): all 8 accepted within 1 s
    shooter.col.drain();
    const burstStart = Date.now();
    for (let i = 1; i <= 8; i++) {
      shooter.ws.send(
        JSON.stringify({
          t: "FIRE",
          seq: i,
          ts: Date.now(),
          pos: shootPos,
          heading: 90,
          claim: noHitClaim,
        }),
      );
      const hitRes = await shooter.col.waitFor("HIT_RESULT");
      expect(hitRes.outcome).toBe("miss");
      expect(hitRes.reason).toBeUndefined();
      await shooter.col.waitFor("STATE");
      if (i < 8) {
        await new Promise((r) => setTimeout(r, 115));
      }
    }
    expect(Date.now() - burstStart).toBeLessThan(1200);

    // Swap to sidearm (fireMode === "semi") and wait past 400 ms swap lock
    shooter.ws.send(JSON.stringify({ t: "SWAP_WEAPON", seq: 20, ts: Date.now(), to: "sidearm" }));
    const sidearmState = await shooter.col.waitFor("STATE");
    expect(sidearmState.weapon.fireMode).toBe("semi");
    await new Promise((r) => setTimeout(r, BALANCE.weaponSwap.swapMs + 50));

    // Sidearm rapid double tap -> 2nd rejected FIRE_RATE with 0 ammo spent
    shooter.col.drain();
    shooter.ws.send(
      JSON.stringify({
        t: "FIRE",
        seq: 21,
        ts: Date.now(),
        pos: shootPos,
        heading: 90,
        claim: noHitClaim,
      }),
    );
    const s1 = await shooter.col.waitFor("HIT_RESULT");
    expect(s1.outcome).toBe("miss");
    await shooter.col.waitFor("STATE");

    shooter.ws.send(
      JSON.stringify({
        t: "FIRE",
        seq: 22,
        ts: Date.now(),
        pos: shootPos,
        heading: 90,
        claim: noHitClaim,
      }),
    );
    const s2 = await shooter.col.waitFor("HIT_RESULT");
    expect(s2.outcome).toBe("rejected");
    expect(s2.reason).toBe("FIRE_RATE");

    // Empty last bullet with reserve > 0 -> auto-starts reload & emits STATE with reloading:true + reloadEndsAt
    await runInDurableObject(stub, (instance) => {
      const playersMap = (
        instance as unknown as {
          players: Map<
            string,
            {
              weapons: {
                rifle: { mag: number; reserve: number };
                sidearm: { mag: number; reserve: number };
              };
              lastFireAtMs: number | null;
            }
          >;
        }
      ).players;
      const sp = playersMap.get(p1);
      if (sp) {
        sp.weapons.sidearm.mag = 1;
        sp.weapons.sidearm.reserve = 5;
        sp.lastFireAtMs = null;
      }
    });
    shooter.col.drain();
    shooter.ws.send(
      JSON.stringify({
        t: "FIRE",
        seq: 23,
        ts: Date.now(),
        pos: shootPos,
        heading: 90,
        claim: noHitClaim,
      }),
    );
    await shooter.col.waitFor("HIT_RESULT");
    const autoReloadState = await shooter.col.waitFor("STATE");
    expect(autoReloadState.weapon.mag).toBe(0);
    expect(autoReloadState.weapon.reloading).toBe(true);
    expect(typeof autoReloadState.weapon.reloadEndsAt).toBe("number");

    // Swapping mid-auto-reload cancels reload and clears reloadEndsAt
    shooter.ws.send(JSON.stringify({ t: "SWAP_WEAPON", seq: 24, ts: Date.now(), to: "rifle" }));
    const cancelSwapState = await shooter.col.waitFor("STATE");
    expect(cancelSwapState.weapon.id).toBe("rifle");
    expect(cancelSwapState.weapon.reloading).toBe(false);
    expect(cancelSwapState.weapon.reloadEndsAt).toBeNull();

    // Swap back to sidearm, auto-reload via empty shot with reserve=5, let alarm finish -> mag=5, reserve=0
    await new Promise((r) => setTimeout(r, BALANCE.weaponSwap.swapMs + 50));
    shooter.ws.send(JSON.stringify({ t: "SWAP_WEAPON", seq: 25, ts: Date.now(), to: "sidearm" }));
    await shooter.col.waitFor("STATE");
    await new Promise((r) => setTimeout(r, BALANCE.weaponSwap.swapMs + 50));

    await runInDurableObject(stub, (instance) => {
      const playersMap = (
        instance as unknown as {
          players: Map<
            string,
            {
              weapons: { sidearm: { mag: number; reserve: number } };
              lastFireAtMs: number | null;
            }
          >;
        }
      ).players;
      const sp = playersMap.get(p1);
      if (sp) {
        sp.weapons.sidearm.mag = 1;
        sp.weapons.sidearm.reserve = 5;
        sp.lastFireAtMs = null;
      }
    });
    shooter.ws.send(
      JSON.stringify({
        t: "FIRE",
        seq: 26,
        ts: Date.now(),
        pos: shootPos,
        heading: 90,
        claim: noHitClaim,
      }),
    );
    await shooter.col.waitFor("HIT_RESULT");
    await shooter.col.waitFor("STATE");

    await runInDurableObject(stub, (instance) => {
      const playersMap = (
        instance as unknown as { players: Map<string, { reloadEndsAtMs: number | null }> }
      ).players;
      const sp = playersMap.get(p1);
      if (sp) sp.reloadEndsAtMs = Date.now() - 10;
    });
    shooter.col.drain();
    await runDurableObjectAlarm(stub);
    const finishedReload = await shooter.col.waitFor("STATE");
    expect(finishedReload.weapon.reloading).toBe(false);
    expect(finishedReload.weapon.reloadEndsAt).toBeNull();
    expect(finishedReload.weapon.mag).toBe(5);
    expect(finishedReload.weapon.reserve).toBe(0);

    // Reserve = 0: firing down to 0 must NOT auto-reload or make reserve negative
    await runInDurableObject(stub, (instance) => {
      const playersMap = (
        instance as unknown as {
          players: Map<
            string,
            { weapons: { sidearm: { mag: number; reserve: number } }; lastFireAtMs: number | null }
          >;
        }
      ).players;
      const sp = playersMap.get(p1);
      if (sp) {
        sp.weapons.sidearm.mag = 1;
        sp.weapons.sidearm.reserve = 0;
        sp.lastFireAtMs = null;
      }
    });
    shooter.ws.send(
      JSON.stringify({
        t: "FIRE",
        seq: 27,
        ts: Date.now(),
        pos: shootPos,
        heading: 90,
        claim: noHitClaim,
      }),
    );
    await shooter.col.waitFor("HIT_RESULT");
    const emptyNoReserve = await shooter.col.waitFor("STATE");
    expect(emptyNoReserve.weapon.mag).toBe(0);
    expect(emptyNoReserve.weapon.reserve).toBe(0);
    expect(emptyNoReserve.weapon.reloading).toBe(false);
    expect(emptyNoReserve.weapon.reloadEndsAt).toBeNull();

    shooter.ws.close(1000, "done");
    target.ws.close(1000, "done");
  });
});
