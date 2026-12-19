#!/usr/bin/env node
// Builds maps/pilot-v0.geojson (WITHOUT meta.hash; run `pnpm --filter @campus/validate-map seal` after).
// Provenance: node positions are OpenStreetMap points. Zone and wall shapes are SYNTHETIC test geometry
// placed by simple offsets from those points. Nothing here is traced from Google or Apple maps.
import console from "node:console";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ORIGIN = { lat: 26.149342, lng: 73.045585 };
// Exact WGS84 metres per degree at the origin latitude.
const MLAT = 110790.27;
const MLON = 99990.75;
const r6 = (v) => Math.round(v * 1e6) / 1e6;
const ll = (e, n) => [r6(ORIGIN.lng + e / MLON), r6(ORIGIN.lat + n / MLAT)];
const ring = (pts) => [[...pts, pts[0]].map(([e, n]) => ll(e, n))];

// OpenStreetMap anchors [lng, lat] (already 6 decimals).
const OSM = {
  mess: [73.046267, 26.148221], // node/13483505553
  canteen: [73.047437, 26.147511], // way/1502223850 centroid
  volley: [73.046279, 26.147959],
  bus: [73.048708, 26.147348], // node/13483505554
  library: [73.04748, 26.148938],
};
const loc = ([lng, lat]) => [(lng - ORIGIN.lng) * MLON, (lat - ORIGIN.lat) * MLAT];
const wall = (id, kind, note, a, b) => ({
  type: "Feature",
  properties: { layer: "walls", id, kind, note },
  geometry: { type: "LineString", coordinates: [ll(...a), ll(...b)] },
});
const node = (id, name, key, tags) => ({
  type: "Feature",
  properties: { layer: "nodes", id, kind: "landmark", name, tags },
  geometry: { type: "Point", coordinates: OSM[key] },
});

const [mx, my] = loc(OSM.mess);
const [lx, ly] = loc(OSM.library);
const [cx, cy] = loc(OSM.canteen);

const features = [
  {
    type: "Feature",
    properties: {
      layer: "zones",
      id: "z_battle_01",
      type: "battle",
      name: "Pilot play area (synthetic)",
      rules: {},
    },
    geometry: {
      type: "Polygon",
      // chamfered rectangle around the five OSM anchors, counter-clockwise
      coordinates: ring([
        [68, -261],
        [312, -261],
        [352, -221],
        [352, -45],
        [312, -5],
        [68, -5],
        [28, -45],
        [28, -221],
      ]),
    },
  },
  {
    type: "Feature",
    properties: {
      layer: "zones",
      id: "z_restricted_01",
      type: "restricted",
      name: "Pilot highway strip, stand-in for NH-62 (synthetic)",
      rules: {},
    },
    geometry: {
      type: "Polygon",
      // overlaps the battle zone on its east edge so consumers must resolve overlap
      coordinates: ring([
        [335, -270],
        [391, -270],
        [391, 10],
        [335, 10],
      ]),
    },
  },
  wall(
    "w_pilot_01",
    "solid",
    "PILOT synthetic solid wall between Mess and Volleyball Court",
    [mx - 14, (my + loc(OSM.volley)[1]) / 2],
    [mx + 18, (my + loc(OSM.volley)[1]) / 2],
  ),
  wall(
    "w_pilot_02",
    "glass",
    "PILOT synthetic glass wall south of Central Library",
    [lx - 20, ly - 22],
    [lx + 20, ly - 22],
  ),
  wall(
    "w_pilot_03",
    "fence",
    "PILOT synthetic fence north of Canteen",
    [cx - 20, cy + 25],
    [cx + 20, cy + 25],
  ),
  node("n_landmark_mess", "JIET Mess", "mess", ["osm:node/13483505553", "food"]),
  node("n_landmark_canteen", "JIET Canteen", "canteen", ["osm:way/1502223850", "food"]),
  node("n_landmark_volleyball", "Volleyball Court", "volley", ["sport"]),
  node("n_landmark_bus_parking", "JIET Bus Parking", "bus", ["osm:node/13483505554", "parking"]),
  node("n_landmark_library", "Central Library", "library", ["calibration"]),
];

const lngs = [],
  lats = [];
for (const f of features) {
  const g = f.geometry;
  const pts =
    g.type === "Point"
      ? [g.coordinates]
      : g.type === "LineString"
        ? g.coordinates
        : g.coordinates[0];
  for (const [x, y] of pts) {
    lngs.push(x);
    lats.push(y);
  }
}

const map = {
  type: "FeatureCollection",
  meta: {
    id: "pilot-v0",
    version: "0.1.0",
    origin: ORIGIN,
    bbox: [Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)].map(r6),
    attribution:
      "Node positions: (c) OpenStreetMap contributors, ODbL 1.0. Zone and wall shapes: synthetic pilot test geometry, not survey data.",
  },
  features,
};

const out = join(dirname(fileURLToPath(import.meta.url)), "..", "pilot-v0.geojson");
writeFileSync(out, JSON.stringify(map, null, 2) + "\n");
console.log("wrote", out);
