#!/usr/bin/env node
// Converts maps/source/campus-v1-layers.json (local metres, produced by design_campus_v1.py)
// into maps/campus-v1.geojson (WGS84 [lng, lat], 6 decimals). Run `seal` afterwards for meta.hash:
//   node maps/tools/export-geojson.mjs && pnpm --filter @campus/validate-map seal
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import console from "node:console";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const L = JSON.parse(readFileSync(join(root, "source", "campus-v1-layers.json"), "utf8"));

const ORIGIN = { lat: 26.149342, lng: 73.045585 };
const MLAT = 110790.27; // exact WGS84 metres per degree at the origin latitude
const MLON = 99990.75;
const r6 = (v) => Math.round(v * 1e6) / 1e6;
const ll = ([e, n]) => [r6(ORIGIN.lng + e / MLON), r6(ORIGIN.lat + n / MLAT)];

const features = [];
for (const z of L.zones) {
  features.push({
    type: "Feature",
    properties: { layer: "zones", id: z.id, type: z.type, name: z.name, rules: {} },
    geometry: { type: "Polygon", coordinates: z.rings.map((r) => r.map(ll)) },
  });
}
for (const w of L.walls) {
  features.push({
    type: "Feature",
    properties: { layer: "walls", id: w.id, kind: w.kind, note: w.note },
    geometry: { type: "LineString", coordinates: w.line.map(ll) },
  });
}
for (const n of L.nodes) {
  const properties = { layer: "nodes", id: n.id, kind: n.kind, name: n.name, tags: n.tags };
  if (n.orig) properties.origLngLat = ll(n.orig);
  features.push({
    type: "Feature",
    properties,
    geometry: { type: "Point", coordinates: ll([n.e, n.n]) },
  });
}
for (const e of L.edges) {
  features.push({
    type: "Feature",
    properties: { layer: "edges", id: e.id, from: e.frm, to: e.to, kind: e.kind, weight: e.weight },
    geometry: { type: "LineString", coordinates: e.pts.map(ll) },
  });
}
for (const s of L.scopes) {
  features.push({
    type: "Feature",
    properties: {
      layer: "scopes",
      id: s.id,
      name: s.name,
      center: ll(s.center),
      startRadiusM: s.startRadiusM,
    },
    geometry: { type: "Polygon", coordinates: [s.ring.map(ll)] },
  });
}

const lngs = [],
  lats = [];
for (const f of features) {
  const g = f.geometry;
  const pts =
    g.type === "Point"
      ? [g.coordinates]
      : g.type === "LineString"
        ? g.coordinates
        : g.coordinates.flat();
  for (const [x, y] of pts) {
    lngs.push(x);
    lats.push(y);
  }
}
const map = {
  type: "FeatureCollection",
  meta: {
    id: "campus-v1",
    version: "0.1.0",
    status: "draft-unverified",
    source: "traced from map screenshots, unverified",
    origin: ORIGIN,
    bbox: [Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)].map(r6),
    attribution:
      "DRAFT. Traced by hand from map screenshots, unverified, about 8 m accuracy. Five keypoint positions come from OpenStreetMap (c) OpenStreetMap contributors, ODbL 1.0. Gate buffers, parking extents and all game layers are proposals. To be replaced layer by layer with OpenStreetMap data and a GPS survey before beta.",
  },
  features,
};
const out = join(root, "campus-v1.geojson");
writeFileSync(out, JSON.stringify(map) + "\n");
console.log(
  "wrote",
  out,
  (JSON.stringify(map).length / 1024).toFixed(1),
  "KB,",
  features.length,
  "features",
);
