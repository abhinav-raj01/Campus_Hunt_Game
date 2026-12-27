import { fromMeters, haversine, toMeters } from "../game/geo";
import { describe, expect, it } from "vitest";
import {
  ClientMessageSchema,
  FireMessageSchema,
  PassItemMessageSchema,
  StateMessageSchema,
  SwapWeaponMessageSchema,
  parseServerMessage,
} from "@campus/shared";
import { mockState } from "../game/net";
import { buildFire, buildPass } from "../game/fire";
import { NO_LOCK, type LockState } from "../game/state";
import { LockTracker } from "../vision/lock";
import { videoToScreen, estimateDistance } from "../vision/geometry";
import { GPS_MAX_AGE_MS, LOCK, WEAPONS } from "../game/balance";
import {
  applyGame,
  kills,
  lobby,
  myId,
  teamScore,
  team,
  eliminated,
  hp,
  hasGpsFix,
  gps,
  gpsAt,
} from "../game/state";

Object.assign(globalThis, { window: globalThis }); // state.ts uses window timers; vitest runs in node
const locked: LockState = {
  locked: true,
  head: true,
  conf: 0.8,
  distM: 14.2,
  boxFrac: 0.27,
  box: { x: 0, y: 0, w: 1, h: 1 },
  at: 0,
};
const pos = { lat: 26.27, lng: 73.01, acc: 6.5, spd: 1.1 };

describe("wire messages match @campus/shared", () => {
  it("FIRE claim v1 passes the schema", () => {
    const m = buildFire({
      seq: 1,
      ts: Date.now(),
      lock: locked,
      ageMs: 90,
      pos,
      heading: 142.34,
      ai: "online",
    });
    expect(FireMessageSchema.safeParse(m).success).toBe(true);
    expect(ClientMessageSchema.safeParse(m).success).toBe(true);
    expect(m.claim).toMatchObject({
      v: 1,
      ai: "online",
      hasTarget: true,
      head: true,
      bboxH: 0.27,
      ageMs: 90,
      estDistM: 14.2,
    });
  });
  it("omits estDistM when unknown and wraps heading into 0..360", () => {
    const m = buildFire({
      seq: 2,
      ts: 1,
      lock: { ...locked, distM: null },
      ageMs: 10,
      pos,
      heading: -10,
      ai: "online",
    });
    expect("estDistM" in m.claim).toBe(false);
    expect(m.heading).toBe(350);
    expect(FireMessageSchema.safeParse(m).success).toBe(true);
  });
  it("PASS_ITEM passes the schema", () => {
    const m = buildPass({
      seq: 1,
      toPlayerId: crypto.randomUUID(),
      score: 0.74,
      method: "bearing+color",
    });
    expect(PassItemMessageSchema.safeParse(m).success).toBe(true);
  });
});

describe("rules v0.2: FIRE is always sent", () => {
  it("no lock -> hasTarget:false claim that still passes the schema", () => {
    const m = buildFire({ seq: 3, ts: 1, lock: null, ageMs: 0, pos, heading: 10, ai: "online" });
    expect(m.claim).toMatchObject({ v: 1, hasTarget: false, head: false, conf: 0, bboxH: 0 });
    expect(FireMessageSchema.safeParse(m).success).toBe(true);
  });
  it('AI offline sends ai:"offline" and the parser keeps it', () => {
    const m = buildFire({ seq: 4, ts: 1, lock: null, ageMs: 0, pos, heading: 10, ai: "offline" });
    expect(m.claim.ai).toBe("offline");
    const parsed = FireMessageSchema.safeParse(m);
    expect(parsed.success && parsed.data.claim.ai).toBe("offline");
  });
});

describe("server-shaped data matches @campus/shared", () => {
  it("the mock STATE is a valid StateMessage with both weapons", () => {
    const m = mockState({
      hp: 80,
      slot: 2,
      guns: [
        { id: "rifle", mag: 12, reserve: 36 },
        { id: "sidearm", mag: 8, reserve: 16 },
      ],
      reloading: false,
      teammates: [],
      now: Date.now(),
    });
    expect(StateMessageSchema.safeParse(m).success).toBe(true);
    expect(m.weapon.id).toBe("sidearm");
    expect(m.other.id).toBe("rifle");
  });
  it("SWAP_WEAPON needs ts", () => {
    expect(
      SwapWeaponMessageSchema.safeParse({ t: "SWAP_WEAPON", seq: 1, ts: Date.now(), to: "sidearm" })
        .success,
    ).toBe(true);
    expect(
      SwapWeaponMessageSchema.safeParse({ t: "SWAP_WEAPON", seq: 1, to: "sidearm" }).success,
    ).toBe(false);
  });
});

describe("balance comes from balance.json", () => {
  it("rifle numbers and GPS max age", () => {
    expect(WEAPONS.rifle.mag).toBe(30);
    expect(LOCK.minBoxHFrac).toBeGreaterThan(0);
    expect(GPS_MAX_AGE_MS).toBe(10_000);
  });
});

describe("lock tracker", () => {
  const box = { x: 90, y: 40, w: 20, h: 120, score: 0.9, videoH: 90 }; // crosshair (100,100) is inside; 90/720 > 8%
  const run = (n: number, boxes = [box]) => {
    const t = new LockTracker();
    let s = NO_LOCK;
    for (let i = 0; i < n; i++) s = t.update(boxes, 100, 100, 1280, 720, i);
    return { t, s };
  };
  it("needs 3 frames to lock", () => {
    expect(run(2).s.locked).toBe(false);
    expect(run(3).s.locked).toBe(true);
  });
  it("unlocks only after 4 misses", () => {
    const { t } = run(3);
    for (let i = 0; i < 3; i++) expect(t.update([], 100, 100, 1280, 720, 9).locked).toBe(true);
    expect(t.update([], 100, 100, 1280, 720, 9).locked).toBe(false);
  });
  it("ignores boxes under the minimum height fraction", () => {
    expect(run(5, [{ ...box, videoH: 20 }]).s.locked).toBe(false);
  });
  it("flags a head shot in the top zone", () => {
    const s = run(3, [{ ...box, y: 82, h: 120 }]).s; // crosshair sits 15% down the box: inside the 10% margin, inside the 22% head zone
    expect(s.head).toBe(true);
  });
});

describe("geometry", () => {
  it("maps a centred box through zoom", () => {
    const b = videoToScreen({ x: 600, y: 300, w: 80, h: 120, score: 1 }, 1280, 720, 1280, 720, 2);
    expect(b.w).toBeCloseTo(160);
    expect(b.h).toBeCloseTo(240);
  });
  it("estimates distance from box height", () => {
    expect(estimateDistance(120, 1280)).toBeGreaterThan(10);
  });
});

describe("protocol v0.3 server & client events (@campus/shared)", () => {
  it("derives kills and team score from KILL_FEED in demo mode", () => {
    const mateId = crypto.randomUUID();
    team.value = [{ id: mateId, name: "Meera", hp: 100, alive: true, lat: 0, lng: 0 }];
    const feed = (killerId: string | null) => {
      const msg = {
        t: "KILL_FEED" as const,
        victimId: crypto.randomUUID(),
        victimName: "V",
        killerId,
        killerName: "K",
        weapon: "rifle" as const,
        head: false,
        ts: 1,
      };
      expect(parseServerMessage(msg).success).toBe(true);
      applyGame(msg);
    };
    feed(myId);
    feed(mateId);
    feed(crypto.randomUUID());
    expect(kills.value).toBe(1);
    expect(teamScore.value).toEqual({ us: 2, them: 1 });
  });
  it("ELIMINATED for me zeroes HP and records the killer", () => {
    hp.value = 40;
    const msg = {
      t: "ELIMINATED" as const,
      victimId: myId,
      killerName: "Arjun",
      reason: "SHOT" as const,
      respawnAt: null,
    };
    expect(parseServerMessage(msg).success).toBe(true);
    applyGame(msg);
    expect(hp.value).toBe(0);
    expect(eliminated.value?.killerName).toBe("Arjun");
  });
  it("applies authoritative STATE.score and LOBBY_STATE", () => {
    const state = {
      ...mockState({
        hp: 90,
        slot: 1,
        guns: [
          { id: "rifle", mag: 10, reserve: 24 },
          { id: "sidearm", mag: 8, reserve: 16 },
        ],
        reloading: false,
        teammates: [],
        now: Date.now(),
      }),
      score: { kills: 3, deaths: 1, teamKills: { finder: 4, hider: 2 } },
    };
    expect(parseServerMessage(state).success).toBe(true);
    applyGame(state);
    expect(kills.value).toBe(3);
    expect(teamScore.value).toEqual({ us: 4, them: 2 });

    const lobbyMsg = {
      t: "LOBBY_STATE" as const,
      roomCode: "ABC234",
      hostId: myId,
      players: [
        {
          id: myId,
          name: "Host",
          isHost: true,
          ready: true,
          rulesAck: true,
          connected: true,
          status: "ACTIVE" as const,
        },
      ],
      config: {
        mode: "hide_seek" as const,
        scope: "classic",
        mapId: "campus-stub-v0",
        findersCount: 4,
        hideSec: 180,
        huntSec: 1200,
        revealEverySec: 180,
        hiderSeesFinders: true,
        allowManualAim: true,
        testMatch: false,
      },
      serverTs: Date.now(),
    };
    expect(parseServerMessage(lobbyMsg).success).toBe(true);
    applyGame(lobbyMsg);
    expect(lobby.value?.roomCode).toBe("ABC234");
  });
  it("validates Week-1 client messages (POS, RELOAD, USE_ITEM, CLIENT_STATUS, ACK_RULES)", () => {
    expect(
      ClientMessageSchema.safeParse({
        t: "POS",
        lat: 26.27,
        lng: 73.01,
        acc: 5,
        heading: 90,
        spd: 1.2,
        ts: 1,
      }).success,
    ).toBe(true);
    expect(ClientMessageSchema.safeParse({ t: "RELOAD", seq: 1, ts: 1 }).success).toBe(true);
    expect(
      ClientMessageSchema.safeParse({ t: "USE_ITEM", seq: 2, item: "health_kit" }).success,
    ).toBe(true);
    expect(
      ClientMessageSchema.safeParse({ t: "CLIENT_STATUS", ai: "online", hidden: false }).success,
    ).toBe(true);
    expect(ClientMessageSchema.safeParse({ t: "ACK_RULES", clientTs: 1 }).success).toBe(true);
  });
});

describe("geo helpers use the shared projection", () => {
  const o = { lat: 26.15, lng: 73.0 };
  it("round-trips and matches @campus/shared exactly", async () => {
    const { toLocalMeters } = await import("@campus/shared");
    const p = fromMeters(o, 120, -80);
    const back = toMeters(p, o);
    expect(back.x).toBeCloseTo(120, 3);
    expect(back.y).toBeCloseTo(-80, 3);
    expect(toMeters(p, o)).toEqual(toLocalMeters(o, p));
  });
  it("100 m north is about 100 m by haversine too (within 1%)", () => {
    const p = fromMeters(o, 0, 100);
    expect(Math.abs(haversine(o, p) - 100)).toBeLessThan(1);
  });
});

describe("GPS rule from Account C", () => {
  it("needs a fresh fix with accuracy <= 40 m", () => {
    gps.value = { lat: 1, lng: 1, acc: 12 };
    gpsAt.value = Date.now();
    expect(hasGpsFix()).toBe(true);
    gps.value = { lat: 1, lng: 1, acc: 55 };
    expect(hasGpsFix()).toBe(false);
    gps.value = { lat: 1, lng: 1, acc: 12 };
    gpsAt.value = Date.now() - 12_000;
    expect(hasGpsFix()).toBe(false); // older than 10 s
    gpsAt.value = Date.now() - 8_000;
    expect(hasGpsFix()).toBe(true);
  });
});
