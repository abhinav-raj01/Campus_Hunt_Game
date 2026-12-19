import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, dirname } from "node:path";
import { computeMapHash, flattenCampusMap, findZoneTypeAt, crossesSolidWall } from "@campus/shared";
import { validateMap } from "../src/validate.mjs";

const pilotPath = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "pilot-v0.geojson");
const load = () => JSON.parse(readFileSync(pilotPath, "utf8"));
const reseal = async (m) => {
  delete m.meta.hash;
  m.meta.hash = await computeMapHash(m);
  return m;
};

test("pilot is valid and sealed", async () => {
  const r = await validateMap(load());
  assert.deepEqual(r, { errors: [], warnings: [] });
});

test("open polygon ring is rejected", async () => {
  const m = load();
  m.features[0].geometry.coordinates[0].pop();
  const r = await validateMap(await reseal(m));
  assert.ok(r.errors.some((e) => /not closed/.test(e)));
});

test("duplicate id is rejected", async () => {
  const m = load();
  m.features[3].properties.id = m.features[2].properties.id;
  const r = await validateMap(await reseal(m));
  assert.ok(r.errors.some((e) => /duplicate id/.test(e)));
});

test("missing property is rejected", async () => {
  const m = load();
  delete m.features[5].properties.tags;
  const r = await validateMap(m);
  assert.ok(r.errors.some((e) => /schema/.test(e)));
});

test("tampered file fails the hash check", async () => {
  const m = load();
  m.features[5].properties.name = "Changed";
  const r = await validateMap(m);
  assert.ok(r.errors.some((e) => /meta\.hash/.test(e)));
});

test("clockwise exterior ring and 7-decimal coordinate are rejected", async () => {
  const m = load();
  m.features[0].geometry.coordinates[0].reverse();
  m.features[5].geometry.coordinates[0] = 73.0462671;
  const r = await validateMap(await reseal(m));
  assert.ok(r.errors.some((e) => /counter-clockwise/.test(e)));
  assert.ok(r.errors.some((e) => /6 decimals/.test(e)));
});

test("server helpers (C) read the pilot: zones, LOS and walls", () => {
  const flat = flattenCampusMap(load());
  const at = (lng, lat) => findZoneTypeAt(flat, { lat, lng });
  assert.equal(at(73.046267, 26.148221), "battle");
  assert.equal(at(73.0492, 26.1485), "restricted");
  assert.equal(at(73.06, 26.2), null);
  const mess = { lat: 26.148221, lng: 73.046267 },
    volley = { lat: 26.147959, lng: 73.046279 };
  assert.equal(crossesSolidWall(flat, mess, volley), true); // solid wall between them
  const lib = { lat: 26.148938, lng: 73.04748 },
    south = { lat: 26.1485, lng: 73.04748 };
  assert.equal(crossesSolidWall(flat, lib, south), false); // glass does not block shots
  assert.equal(flat.nodes.length, 5);
  assert.equal(flat.solidWalls.length, 1);
  assert.equal(flat.allWalls.length, 3);
});

// ---------------------------------------------------------------- campus-v1 (draft)
const campusPath = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "campus-v1.geojson");
const loadCampus = () => JSON.parse(readFileSync(campusPath, "utf8"));
const byId = (m, id) => m.features.find((f) => f.properties.id === id);
const centroid = (ring) => {
  const pts = ring.slice(0, -1);
  return [
    pts.reduce((s, p) => s + p[0], 0) / pts.length,
    pts.reduce((s, p) => s + p[1], 0) / pts.length,
  ];
};

test("campus-v1 has no errors and warns that it is a draft", async () => {
  const r = await validateMap(loadCampus());
  assert.deepEqual(r.errors, []);
  assert.ok(r.warnings.some((w) => /meta\.status is draft-unverified/.test(w)));
  assert.ok(!r.warnings.some((w) => /only \d+ (spawn|hide)/.test(w)));
});

test("campus-v1 meta states its source honestly", () => {
  const m = loadCampus();
  assert.equal(m.meta.source, "traced from map screenshots, unverified");
  assert.equal(m.meta.status, "draft-unverified");
});

test("a node moved into a building fails and names the node", async () => {
  const m = loadCampus();
  const safe = m.features.find(
    (f) => f.properties.layer === "zones" && f.properties.type === "safe",
  );
  byId(m, "n_landmark_canteen").geometry.coordinates = centroid(safe.geometry.coordinates[0]).map(
    (v) => Math.round(v * 1e6) / 1e6,
  );
  const r = await validateMap(await reseal(m));
  assert.ok(
    r.errors.some((e) => e.includes("n_landmark_canteen") && /building footprint/.test(e)),
    r.errors.join("\n"),
  );
});

test("a node moved into a restricted zone fails and names the node", async () => {
  const m = loadCampus();
  const nh = byId(m, "z_restricted_nh62");
  byId(m, "n_loot_01").geometry.coordinates = centroid(nh.geometry.coordinates[0]).map(
    (v) => Math.round(v * 1e6) / 1e6,
  );
  const r = await validateMap(await reseal(m));
  assert.ok(
    r.errors.some((e) => e.includes("n_loot_01") && /restricted zone/.test(e)),
    r.errors.join("\n"),
  );
});

test("a hide_spot inside the start zone fails", async () => {
  const m = loadCampus();
  byId(m, "n_hide_01").geometry.coordinates = byId(m, "n_spawn_01").geometry.coordinates;
  const r = await validateMap(await reseal(m));
  assert.ok(
    r.errors.some((e) => e.includes("n_hide_01") && /start zone/.test(e)),
    r.errors.join("\n"),
  );
});

test("server helpers (C) read campus-v1: start, hide, safe, restricted, walls", () => {
  const m = loadCampus();
  const flat = flattenCampusMap(m);
  const at = (id) => {
    const [lng, lat] = byId(m, id).geometry.coordinates;
    return findZoneTypeAt(flat, { lat, lng });
  };
  assert.equal(at("n_spawn_01"), "start");
  assert.equal(at("n_hide_01"), "hide");
  assert.equal(at("n_loot_01"), "battle");
  const nh = byId(m, "z_restricted_nh62");
  const [nlng, nlat] = centroid(nh.geometry.coordinates[0]);
  assert.equal(findZoneTypeAt(flat, { lat: nlat, lng: nlng }), "restricted");
  const safe = m.features.find((f) => f.properties.id === "z_safe_bld_043");
  const [slng, slat] = centroid(safe.geometry.coordinates[0]);
  assert.equal(findZoneTypeAt(flat, { lat: slat, lng: slng }), "safe");
  const segs = m.features
    .filter((f) => f.properties.layer === "walls" && f.properties.kind === "solid")
    .reduce((n, f) => n + f.geometry.coordinates.length - 1, 0);
  assert.equal(flat.solidWalls.length, segs);
  // a shot from far west of a building through its centre to far east is blocked
  const w = safe.geometry.coordinates[0].map((p) => p[0]);
  const west = { lat: slat, lng: Math.min(...w) - 0.0004 };
  const east = { lat: slat, lng: Math.max(...w) + 0.0004 };
  assert.equal(crossesSolidWall(flat, west, east), true);
});
