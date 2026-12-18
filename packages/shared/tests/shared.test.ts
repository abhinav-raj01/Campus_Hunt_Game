import { describe, expect, it } from "vitest";
import {
  BALANCE,
  CLOSE_CODES,
  PROTOCOL_VERSION,
  angleDiffDeg,
  bearingDeg,
  closeCodeForError,
  haversineDistanceM,
  parseClientMessage,
  parseServerMessage,
  toLocalMeters,
} from "../src/index.js";

describe("@campus/shared balance v0.2.0", () => {
  it("loads and validates balance.json v0.2.0", () => {
    expect(BALANCE.version).toBe("0.2.0");
    expect(BALANCE.roles.loadout).toEqual(["rifle", "sidearm"]);
    expect(BALANCE.roles.finder.reserveAmmo.rifle).toBe(36);
    expect(BALANCE.roles.hider.reserveAmmo.rifle).toBe(12);
    expect(BALANCE.weapons.rifle.magSize).toBe(12);
    expect(BALANCE.weapons.sidearm.magSize).toBe(8);
    expect(BALANCE.weaponSwap.swapMs).toBe(400);
    expect(BALANCE.fireRules.fireWithoutLock).toBe(true);
    expect(BALANCE.fallback.enabled).toBe(true);
    expect(BALANCE.fallback.coneMaxDeg).toBe(15);
    expect(BALANCE.match.maxPlayersPerRoom).toBe(16);
    expect(BALANCE.safety.fireDisabledAboveMps).toBe(2.5);
    expect(BALANCE.network.rateLimitMsgPerSec).toBe(20);
  });
});

describe("@campus/shared protocol v1 (03-protocol v0.2 / CHANGE-001)", () => {
  const uuid1 = "11111111-1111-4111-8111-111111111111";
  const uuid2 = "22222222-2222-4222-8222-222222222222";

  it("parses HELLO, PING, ECHO client messages", () => {
    const hello = parseClientMessage({
      t: "HELLO",
      pv: PROTOCOL_VERSION,
      playerId: uuid1,
      name: "Arjun",
      token: null,
      clientTs: 1766000123000,
    });
    expect(hello.success).toBe(true);

    const ping = parseClientMessage({ t: "PING", id: 1, clientTs: 1766000123000 });
    expect(ping.success).toBe(true);

    const echo = parseClientMessage({ t: "ECHO", data: "hi" });
    expect(echo.success).toBe(true);
  });

  it("allows mismatched pv on HELLO so server returns BAD_VERSION (4001)", () => {
    const res = parseClientMessage({
      t: "HELLO",
      pv: 2,
      playerId: uuid1,
      name: "Arjun",
      token: null,
      clientTs: 1766000123000,
    });
    expect(res.success).toBe(true);
    expect(closeCodeForError("BAD_VERSION")).toBe(CLOSE_CODES.BAD_VERSION);
    expect(CLOSE_CODES.RATE_LIMIT).toBe(4006);
  });

  it("parses FIRE (AI online lock, no-claim miss, AI offline fallback), SWAP_WEAPON, and PASS_ITEM", () => {
    const fireWithLock = parseClientMessage({
      t: "FIRE",
      seq: 412,
      ts: 1766000123456,
      pos: { lat: 0, lng: 0, acc: 6.5, spd: 1.1 },
      heading: 142.3,
      claim: {
        v: 1,
        hasTarget: true,
        head: false,
        estDistM: 14.2,
        conf: 0.81,
        bboxH: 0.27,
        ageMs: 90,
      },
    });
    expect(fireWithLock.success).toBe(true);
    if (fireWithLock.success && fireWithLock.data.t === "FIRE") {
      expect(fireWithLock.data.claim.ai).toBe("online");
    }

    const fireNoLock = parseClientMessage({
      t: "FIRE",
      seq: 413,
      ts: 1766000123999,
      pos: { lat: 26.2735, lng: 73.009, acc: 6.5, spd: 0.4 },
      heading: 142.3,
      claim: {
        v: 1,
        ai: "online",
        hasTarget: false,
        ageMs: 0,
      },
    });
    expect(fireNoLock.success).toBe(true);

    const fireOffline = parseClientMessage({
      t: "FIRE",
      seq: 414,
      ts: 1766000124456,
      pos: { lat: 26.2735, lng: 73.009, acc: 6.5, spd: 0.4 },
      heading: 142.3,
      claim: {
        v: 1,
        ai: "offline",
        ageMs: 0,
      },
    });
    expect(fireOffline.success).toBe(true);
    if (fireOffline.success && fireOffline.data.t === "FIRE") {
      expect(fireOffline.data.claim.ai).toBe("offline");
      expect(fireOffline.data.claim.hasTarget).toBe(false);
    }

    const swapToggle = parseClientMessage({
      t: "SWAP_WEAPON",
      seq: 415,
      ts: 1766000123999,
    });
    expect(swapToggle.success).toBe(true);

    const swapExplicit = parseClientMessage({
      t: "SWAP_WEAPON",
      seq: 416,
      ts: 1766000124200,
      to: "sidearm",
    });
    expect(swapExplicit.success).toBe(true);

    const pass = parseClientMessage({
      t: "PASS_ITEM",
      seq: 5,
      item: "health_kit",
      toPlayerId: uuid2,
      hint: { score: 0.74, method: "bearing+color" },
    });
    expect(pass.success).toBe(true);
  });

  it("parses JOIN_OK (with allowManualAim), ERROR, PONG, ECHO, STATE weapon fields, and HIT_RESULT", () => {
    const joinOk = parseServerMessage({
      t: "JOIN_OK",
      pv: 1,
      roomCode: "ABC234",
      you: { id: uuid1, name: "Arjun", isHost: true },
      token: "tok-123",
      serverTs: 1766000123456,
      mapHash: "sha256:abc",
      config: {
        mode: "hide_seek",
        scope: "classic",
        mapId: "campus-v1",
        hideSec: 180,
        huntSec: 1200,
        revealEverySec: 180,
        hiderSeesFinders: true,
      },
    });
    expect(joinOk.success).toBe(true);
    if (joinOk.success && joinOk.data.t === "JOIN_OK") {
      expect(joinOk.data.config?.allowManualAim).toBe(true);
    }

    const stateMsg = parseServerMessage({
      t: "STATE",
      hp: 100,
      alive: true,
      weapon: {
        slot: 1,
        id: "rifle",
        mag: 12,
        reserve: 36,
        reloading: false,
        swapUntil: 0,
      },
      other: {
        id: "sidearm",
        mag: 8,
        reserve: 16,
      },
      items: { health_kit: 1, ammo_pack: 0 },
      posRateMs: 3000,
      zoneFlags: { currentZoneType: "battle", inGrace: false, graceEndsAt: null },
      role: "finder",
      team: "finder",
      teammates: [],
      serverTs: 1766000124000,
    });
    expect(stateMsg.success).toBe(true);

    const err = parseServerMessage({
      t: "ERROR",
      code: "ROOM_NOT_FOUND",
      msg: "No room",
    });
    expect(err.success).toBe(true);

    const pong = parseServerMessage({
      t: "PONG",
      id: 1,
      clientTs: 1000,
      serverTs: 1050,
    });
    expect(pong.success).toBe(true);

    const echo = parseServerMessage({
      t: "ECHO",
      data: "hi",
      serverTs: 1050,
    });
    expect(echo.success).toBe(true);

    const hitManual = parseServerMessage({
      t: "HIT_RESULT",
      seq: 413,
      outcome: "hit",
      mode: "manual",
      dmg: 14,
      head: false,
      kill: false,
      targetId: uuid2,
    });
    expect(hitManual.success).toBe(true);

    const rejectedWithoutReason = parseServerMessage({
      t: "HIT_RESULT",
      seq: 414,
      outcome: "rejected",
      mode: "ai",
      dmg: 0,
      head: false,
      kill: false,
    });
    expect(rejectedWithoutReason.success).toBe(false);

    const rejectedWithReason = parseServerMessage({
      t: "HIT_RESULT",
      seq: 414,
      outcome: "rejected",
      mode: "ai",
      reason: "SWAPPING",
      dmg: 0,
      head: false,
      kill: false,
    });
    expect(rejectedWithReason.success).toBe(true);
  });

  it("rejects unknown message types", () => {
    const bad = parseClientMessage({ t: "UNKNOWN_MSG" });
    expect(bad.success).toBe(false);
  });
});

describe("@campus/shared geo helpers", () => {
  it("computes bearing, angle diff, distance, and local meters", () => {
    const origin = { lat: 26.2735, lng: 73.009 };
    const north = { lat: 26.27359, lng: 73.009 }; // ~10 m north
    expect(bearingDeg(origin, north)).toBeCloseTo(0, 1);
    expect(haversineDistanceM(origin, north)).toBeGreaterThan(9.5);
    expect(haversineDistanceM(origin, north)).toBeLessThan(10.5);
    expect(angleDiffDeg(10, 350)).toBe(20);
    expect(angleDiffDeg(350, 10)).toBe(-20);

    const local = toLocalMeters(origin, north);
    expect(local.x).toBeCloseTo(0, 3);
    expect(local.y).toBeGreaterThan(9.5);
  });
});
