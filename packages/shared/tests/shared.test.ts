import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  BALANCE,
  CLOSE_CODES,
  PROTOCOL_VERSION,
  STUB_MAP,
  angleDiffDeg,
  bearingDeg,
  closeCodeForError,
  computeMapHash,
  crossesSolidWall,
  findZoneTypeAt,
  flattenCampusMap,
  fromLocalMeters,
  haversineDistanceM,
  metersPerDegLat,
  metersPerDegLng,
  parseBalance,
  parseClientMessage,
  parseServerMessage,
  toLocalMeters,
  validateRoomConfigRanges,
  type CampusMapGeoJson,
} from "../src/index.js";

describe("@campus/shared balance v0.3.0", () => {
  it("loads and validates balance.json v0.3.0 with required keys", () => {
    expect(BALANCE.version).toBe("0.3.0");
    expect(BALANCE.match.testMatchRecordsStats).toBe(false);
    expect(BALANCE.roles.loadout).toEqual(["rifle", "sidearm"]);
    expect(BALANCE.roles.finder.reserveAmmo).toEqual({ rifle: 90, sidearm: 36 });
    expect(BALANCE.roles.hider.reserveAmmo).toEqual({ rifle: 30, sidearm: 36 });
    expect(BALANCE.weapons.rifle.magSize).toBe(30);
    expect(BALANCE.weapons.rifle.fireIntervalMs).toBe(120);
    expect(BALANCE.weapons.rifle.reloadMs).toBe(2600);
    expect(BALANCE.weapons.rifle.fireMode).toBe("auto");
    expect(BALANCE.weapons.sidearm.magSize).toBe(12);
    expect(BALANCE.weapons.sidearm.fireIntervalMs).toBe(220);
    expect(BALANCE.weapons.sidearm.reloadMs).toBe(1800);
    expect(BALANCE.weapons.sidearm.fireMode).toBe("semi");
    expect(BALANCE.fireRules.intervalSlackMs).toBe(30);
    expect(BALANCE.fireRules.autoReloadOnEmpty).toBe(true);
    expect(BALANCE.fireRules.holdToFireAutoWeapons).toBe(true);
    expect(BALANCE.fireRules.maxShotsPerSecond).toBe(10);
    expect(BALANCE.scope).toEqual({ zoom: 2.2, transitionMs: 160, canFireWhileScoped: true });
    expect(BALANCE.network.rateLimitMsgPerSec).toBe(30);
    expect(BALANCE.testMatch).toEqual({ hideSecMin: 10, revealEverySecMin: 20, huntSecMin: 120 });
    expect(BALANCE.hitValidation.maxGpsAgeMs).toBe(10000);
    expect(BALANCE.modes.team_battle.durationSecRange).toEqual([600, 1800]);
    expect(BALANCE.modes.solo.durationSecRange).toEqual([300, 900]);
  });

  it("rejects balance payloads missing v0.3.0 required keys", () => {
    const missing = structuredClone(BALANCE) as Record<string, Record<string, unknown>>;
    delete missing.scope;
    expect(() => parseBalance(missing)).toThrow();

    const missingTestMatch = structuredClone(BALANCE) as Record<string, unknown>;
    delete missingTestMatch.testMatch;
    expect(() => parseBalance(missingTestMatch)).toThrow();
  });
});

describe("@campus/shared map hash & geometry", () => {
  it("computeMapHash produces identical 64-char SHA-256 regardless of key order or meta.hash", async () => {
    const mapA = {
      type: "FeatureCollection",
      meta: { id: "m1", version: "1.0.0", origin: { lat: 26.27, lng: 73.0 } },
      features: [{ b: 2, a: 1 }],
    };
    const mapB = {
      features: [{ a: 1, b: 2 }],
      meta: { hash: "stale-hash", origin: { lng: 73.0, lat: 26.27 }, version: "1.0.0", id: "m1" },
      type: "FeatureCollection",
    };

    const hashA = await computeMapHash(mapA);
    const hashB = await computeMapHash(mapB);
    expect(hashA).toMatch(/^[0-9a-f]{64}$/);
    expect(hashA).toBe(hashB);
  });

  it("flattens STUB_MAP and detects zones and solid walls", () => {
    const flat = flattenCampusMap(STUB_MAP);
    expect(flat.zones.length).toBe(5);
    expect(flat.solidWalls.length).toBe(1);
    expect(flat.nodes.length).toBe(6);

    // Inside Finders Start
    expect(findZoneTypeAt(flat, { lat: 26.2731, lng: 73.00845 })).toBe("start");
    // Inside Safe Canteen
    expect(findZoneTypeAt(flat, { lat: 26.2739, lng: 73.00895 })).toBe("safe");
    // Outside entire quad
    expect(findZoneTypeAt(flat, { lat: 26.28, lng: 73.02 })).toBeNull();

    // Line crossing solid wall w_solid_01 (lat 26.2732, lng 73.0089..73.0092)
    expect(
      crossesSolidWall(flat, { lat: 26.2731, lng: 73.00905 }, { lat: 26.2733, lng: 73.00905 }),
    ).toBe(true);
    // Line crossing glass wall w_glass_01 should NOT block
    expect(
      crossesSolidWall(flat, { lat: 26.2734, lng: 73.00895 }, { lat: 26.2736, lng: 73.00895 }),
    ).toBe(false);
    expect(flat.edges.every((e) => Number.isFinite(e.weight) && e.weight > 0)).toBe(true);
  });

  it("loads campus-v1.geojson within 500 KB, verifies sealed hash, junctions, weights, and zone/wall queries", async () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const campusPath = resolve(here, "../../../maps/campus-v1.geojson");
    const rawText = readFileSync(campusPath, "utf8");
    const byteSize = Buffer.byteLength(rawText, "utf8");
    expect(byteSize).toBeLessThan(500 * 1024);

    const campusV1 = JSON.parse(rawText) as CampusMapGeoJson;
    expect(campusV1.meta.status).toBe("draft-unverified");
    expect(await computeMapHash(campusV1)).toBe(campusV1.meta.hash);

    const t0 = performance.now();
    const flat = flattenCampusMap(campusV1);
    const elapsedMs = performance.now() - t0;

    expect(elapsedMs).toBeLessThan(200);
    expect(flat.nodes.filter((n) => n.kind === "junction").length).toBeGreaterThanOrEqual(30);
    expect(flat.edges.length).toBeGreaterThanOrEqual(50);
    expect(flat.edges.every((e) => e.weight > 0)).toBe(true);
    expect(flat.scopes.map((s) => s.id)).toEqual(["classic", "small_core", "small_west"]);
    expect(findZoneTypeAt(flat, campusV1.meta.origin)).not.toBeNull();
  });

  it("enforces R-64 zone overlap priority (restricted > safe > start > hide > battle) and R-65 bidirectional wall semantics", () => {
    const layeredMap: CampusMapGeoJson = {
      type: "FeatureCollection",
      meta: { id: "priority-test", version: "1.0.0", origin: { lat: 26.15, lng: 73.04 } },
      features: [
        {
          type: "Feature",
          properties: { layer: "zones", id: "z_b", type: "battle", name: "B" },
          geometry: {
            type: "Polygon",
            coordinates: [
              [
                [73.039, 26.149],
                [73.041, 26.149],
                [73.041, 26.151],
                [73.039, 26.151],
                [73.039, 26.149],
              ],
            ],
          },
        },
        {
          type: "Feature",
          properties: { layer: "zones", id: "z_safe", type: "safe", name: "S" },
          geometry: {
            type: "Polygon",
            coordinates: [
              [
                [73.0395, 26.1495],
                [73.0405, 26.1495],
                [73.0405, 26.1505],
                [73.0395, 26.1505],
                [73.0395, 26.1495],
              ],
            ],
          },
        },
        {
          type: "Feature",
          properties: { layer: "zones", id: "z_res", type: "restricted", name: "R" },
          geometry: {
            type: "Polygon",
            coordinates: [
              [
                [73.0398, 26.1498],
                [73.0402, 26.1498],
                [73.0402, 26.1502],
                [73.0398, 26.1502],
                [73.0398, 26.1498],
              ],
            ],
          },
        },
      ],
    };
    const flat = flattenCampusMap(layeredMap);
    // Point inside restricted + safe + battle -> restricted wins (R-64 example)
    expect(findZoneTypeAt(flat, { lat: 26.15, lng: 73.04 })).toBe("restricted");
    // Point inside safe + battle -> safe wins
    expect(findZoneTypeAt(flat, { lat: 26.1496, lng: 73.04 })).toBe("safe");
    // Point inside battle only -> battle
    expect(findZoneTypeAt(flat, { lat: 26.1492, lng: 73.04 })).toBe("battle");

    // R-64: point outside a chosen small_* scope polygon counts as restricted
    const smallFlat = flattenCampusMap({
      type: "FeatureCollection",
      meta: { id: "scope-test", version: "1.0.0", origin: { lat: 26.15, lng: 73.04 } },
      features: [
        ...layeredMap.features.slice(0, 1), // broad battle polygon [73.039..73.041, 26.149..26.151]
        {
          type: "Feature",
          properties: {
            layer: "scopes",
            id: "small_core",
            name: "Core",
            center: [73.04, 26.15],
            startRadiusM: 40,
          },
          geometry: {
            type: "Polygon",
            coordinates: [
              [
                [73.0397, 26.1497],
                [73.0403, 26.1497],
                [73.0403, 26.1503],
                [73.0397, 26.1503],
                [73.0397, 26.1497],
              ],
            ],
          },
        },
      ],
    });
    expect(findZoneTypeAt(smallFlat, { lat: 26.15, lng: 73.04 }, "small_core")).toBe("battle");
    expect(findZoneTypeAt(smallFlat, { lat: 26.1492, lng: 73.04 }, "small_core")).toBe(
      "restricted",
    );

    // R-65: solid wall blocks identically in both directions
    const flatStub = flattenCampusMap(STUB_MAP);
    const pA = { lat: 26.2731, lng: 73.00905 };
    const pB = { lat: 26.2733, lng: 73.00905 };
    expect(crossesSolidWall(flatStub, pA, pB)).toBe(true);
    expect(crossesSolidWall(flatStub, pB, pA)).toBe(true);
  });
});

describe("@campus/shared protocol v0.3", () => {
  const uuid1 = "11111111-1111-4111-8111-111111111111";
  const uuid2 = "22222222-2222-4222-8222-222222222222";

  it("parses Week-1 client messages (HELLO, READY, ACK_RULES, SET_SETTINGS, START_MATCH, HOST_CTRL, CLIENT_STATUS, POS)", () => {
    expect(
      parseClientMessage({
        t: "HELLO",
        pv: PROTOCOL_VERSION,
        playerId: uuid1,
        name: "Arjun",
        token: null,
        clientTs: 1766000123000,
      }).success,
    ).toBe(true);

    expect(parseClientMessage({ t: "READY", ready: true }).success).toBe(true);
    expect(parseClientMessage({ t: "ACK_RULES", clientTs: 1766000123000 }).success).toBe(true);
    expect(parseClientMessage({ t: "START_MATCH" }).success).toBe(true);
    expect(parseClientMessage({ t: "CLIENT_STATUS", ai: "offline" }).success).toBe(true);
    expect(parseClientMessage({ t: "HOST_CTRL", action: "pause" }).success).toBe(true);
    expect(parseClientMessage({ t: "HOST_CTRL", action: "kick" }).success).toBe(false);
    expect(parseClientMessage({ t: "HOST_CTRL", action: "kick", playerId: uuid2 }).success).toBe(
      true,
    );

    expect(
      parseClientMessage({
        t: "POS",
        lat: 26.2735,
        lng: 73.009,
        acc: 6,
        heading: 90,
        spd: 1.2,
        ts: 1766000123000,
      }).success,
    ).toBe(true);

    const settings = parseClientMessage({
      t: "SET_SETTINGS",
      config: {
        mode: "team_battle",
        scope: "classic",
        mapId: "campus-stub-v0",
        durationSec: 900,
        hideSec: 0,
        huntSec: 900,
        revealEverySec: 180,
        hiderSeesFinders: false,
        testMatch: true,
      },
    });
    expect(settings.success).toBe(true);
    if (settings.success && settings.data.t === "SET_SETTINGS") {
      expect(validateRoomConfigRanges(settings.data.config)).toBeNull();
    }
  });

  it("rejects out-of-range RoomConfig durations", () => {
    expect(
      validateRoomConfigRanges({
        mode: "solo",
        scope: "classic",
        mapId: "campus-stub-v0",
        durationSec: 120, // below solo [300, 900] when testMatch is false
        hideSec: 0,
        huntSec: 600,
        revealEverySec: 180,
        hiderSeesFinders: false,
        allowManualAim: true,
        testMatch: false,
      }),
    ).toMatch(/solo durationSec/);

    // R-99: normal match rejects shortened field-test timers
    expect(
      validateRoomConfigRanges({
        mode: "hide_seek",
        scope: "classic",
        mapId: "pilot-v0",
        hideSec: 10,
        huntSec: 120,
        revealEverySec: 20,
        hiderSeesFinders: true,
        allowManualAim: true,
        testMatch: false,
      }),
    ).toMatch(/revealEverySec/);

    // R-99: testMatch allows shortened timers down to hideSec 10, revealEverySec 20, huntSec 120
    expect(
      validateRoomConfigRanges({
        mode: "hide_seek",
        scope: "classic",
        mapId: "pilot-v0",
        hideSec: 10,
        huntSec: 120,
        revealEverySec: 20,
        hiderSeesFinders: true,
        allowManualAim: true,
        testMatch: true,
      }),
    ).toBeNull();

    expect(
      validateRoomConfigRanges({
        mode: "solo",
        scope: "classic",
        mapId: "pilot-v0",
        durationSec: 120,
        hideSec: 0,
        huntSec: 120,
        revealEverySec: 20,
        hiderSeesFinders: false,
        allowManualAim: true,
        testMatch: true,
      }),
    ).toBeNull();

    // R-99: even with testMatch=true, below 10 / 20 / 120 is rejected
    expect(
      validateRoomConfigRanges({
        mode: "hide_seek",
        scope: "classic",
        mapId: "pilot-v0",
        hideSec: 9,
        huntSec: 120,
        revealEverySec: 20,
        hiderSeesFinders: true,
        allowManualAim: true,
        testMatch: true,
      }),
    ).toMatch(/hideSec/);

    expect(
      validateRoomConfigRanges({
        mode: "hide_seek",
        scope: "classic",
        mapId: "pilot-v0",
        hideSec: 10,
        huntSec: 120,
        revealEverySec: 19,
        hiderSeesFinders: true,
        allowManualAim: true,
        testMatch: true,
      }),
    ).toMatch(/revealEverySec/);

    expect(
      validateRoomConfigRanges({
        mode: "hide_seek",
        scope: "classic",
        mapId: "pilot-v0",
        hideSec: 10,
        huntSec: 119,
        revealEverySec: 20,
        hiderSeesFinders: true,
        allowManualAim: true,
        testMatch: true,
      }),
    ).toMatch(/huntSec/);
  });

  it("parses Week 1-4 server messages (LOBBY_STATE, PHASE, STATE score, REVEAL, ZONE_WARN, MATCH_END, HIT_RESULT)", () => {
    expect(
      parseServerMessage({
        t: "LOBBY_STATE",
        roomCode: "ABC234",
        hostId: uuid1,
        players: [
          {
            id: uuid1,
            name: "Arjun",
            isHost: true,
            ready: true,
            rulesAck: true,
            connected: true,
            status: "ACTIVE",
            aiOffline: false,
          },
        ],
        config: {
          mode: "hide_seek",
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
        serverTs: 1766000123000,
      }).success,
    ).toBe(true);

    expect(
      parseServerMessage({
        t: "PHASE",
        phase: "COUNTDOWN",
        endsAt: 1766000133000,
        nextRevealAt: null,
        ackCount: 7,
        playerCount: 12,
        serverTs: 1766000123000,
      }).success,
    ).toBe(true);

    expect(
      parseServerMessage({
        t: "PHASE",
        phase: "PAUSED",
        endsAt: null,
        nextRevealAt: 1766001323000,
        pausedFrom: "HUNT",
        by: "Arjun",
        reason: "HOST_PAUSED",
        pausedAt: 1766000200000,
        serverTs: 1766000200000,
      }).success,
    ).toBe(true);

    expect(
      parseClientMessage({
        t: "FIRE",
        seq: 1,
        ts: 1766000123000,
        pos: { lat: 26.2735, lng: 73.009, acc: 5, spd: 0 },
        heading: 90,
        claim: {
          v: 1,
          ai: "online",
          hasTarget: true,
          head: false,
          conf: 0.9,
          bboxH: 0.2,
          ageMs: 40,
          zoom: 2.2,
        },
      }).success,
    ).toBe(true);

    expect(
      parseServerMessage({
        t: "STATE",
        hp: 100,
        alive: true,
        weapon: {
          slot: 1,
          id: "rifle",
          fireMode: "auto",
          mag: 30,
          reserve: 90,
          reloading: false,
          reloadEndsAt: null,
          swapUntil: 0,
        },
        other: { id: "sidearm", mag: 12, reserve: 36 },
        score: { kills: 2, deaths: 0, alive: { finders: 4, hiders: 6 } },
        items: { health_kit: 1, ammo_pack: 0 },
        posRateMs: 1000,
        nextRevealAt: 1766000304000,
        zoneFlags: { currentZoneType: "battle", inGrace: false, graceEndsAt: null },
        role: "finder",
        team: "finder",
        teammates: [],
        serverTs: 1766000124000,
      }).success,
    ).toBe(true);

    expect(
      parseServerMessage({
        t: "REVEAL",
        circles: [
          {
            id: "r1",
            kind: "hider_ping",
            lat: 26.2736,
            lng: 73.0094,
            radiusM: 25,
            expiresAt: 1766000144000,
            ghostUntil: 1766000204000,
          },
        ],
        serverTs: 1766000124000,
      }).success,
    ).toBe(true);

    expect(
      parseServerMessage({
        t: "ZONE_WARN",
        zoneType: "restricted",
        graceMs: 5000,
        endsAt: 1766000129000,
      }).success,
    ).toBe(true);

    expect(
      parseServerMessage({
        t: "ELIMINATED",
        victimId: uuid1,
        killerName: "Arjun",
        reason: "SHOT",
        respawnAt: null,
        weapon: "rifle",
        head: true,
        distanceM: 18.4,
      }).success,
    ).toBe(true);

    expect(
      parseServerMessage({
        t: "ELIMINATED",
        victimId: uuid1,
        killerName: null,
        reason: "OUT_OF_BOUNDS",
        respawnAt: null,
      }).success,
    ).toBe(true);

    expect(
      parseServerMessage({
        t: "MATCH_END",
        reason: "ALL_HIDERS_OUT",
        winner: "finders",
        testMatch: true,
        stats: [
          {
            id: uuid1,
            name: "Arjun",
            role: "finder",
            team: "finder",
            kills: 3,
            deaths: 0,
            shots: 10,
            hits: 6,
            damage: 120,
            survivedSeconds: 400,
          },
        ],
        serverTs: 1766000523000,
      }).success,
    ).toBe(true);

    expect(closeCodeForError("BAD_VERSION")).toBe(CLOSE_CODES.BAD_VERSION);
  });
});

describe("@campus/shared geo helpers", () => {
  it("computes bearing, angle diff, distance, and local meters", () => {
    const origin = { lat: 26.2735, lng: 73.009 };
    const north = { lat: 26.27359, lng: 73.009 };
    expect(bearingDeg(origin, north)).toBeCloseTo(0, 1);
    expect(haversineDistanceM(origin, north)).toBeGreaterThan(9.5);
    expect(haversineDistanceM(origin, north)).toBeLessThan(10.5);
    expect(angleDiffDeg(10, 350)).toBe(20);
    expect(angleDiffDeg(350, 10)).toBe(-20);

    const local = toLocalMeters(origin, north);
    expect(local.x).toBeCloseTo(0, 3);
    expect(local.y).toBeGreaterThan(9.5);

    // WGS84 latitude scaling at 26.15 N (~110,790 m/deg vs equatorial 111,320)
    const latScale = metersPerDegLat(26.15);
    expect(latScale).toBeGreaterThan(110_785);
    expect(latScale).toBeLessThan(110_795);
    expect(metersPerDegLng(26.15)).toBeGreaterThan(99_985);
    expect(metersPerDegLng(26.15)).toBeLessThan(99_995);

    const shifted = fromLocalMeters({ lat: 26.15, lng: 73.04 }, { x: 12.5, y: 90 });
    const roundTrip = toLocalMeters({ lat: 26.15, lng: 73.04 }, shifted);
    expect(roundTrip.x).toBeCloseTo(12.5, 6);
    expect(roundTrip.y).toBeCloseTo(90, 6);
  });
});
