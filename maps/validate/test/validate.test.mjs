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
