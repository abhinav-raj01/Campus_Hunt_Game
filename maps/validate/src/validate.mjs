import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { computeMapHash, toLocalMeters, pointInPolygonM, segmentsIntersectM } from "@campus/shared";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..", "..");
const schema = JSON.parse(readFileSync(join(root, "docs/contracts/02-map-schema.json"), "utf8"));
const balance = JSON.parse(readFileSync(join(root, "packages/shared/balance.json"), "utf8"));
const MAX_BYTES = 500 * 1024;
const ajv = new Ajv2020({ allErrors: true, strict: false });
const validateSchema = ajv.compile(schema);

const decimals = (n) => {
  const s = String(n);
  if (s.includes("e")) return 99;
  const i = s.indexOf(".");
  return i < 0 ? 0 : s.length - i - 1;
};
const ringArea2 = (ring) => {
  let a = 0;
  for (let i = 0; i < ring.length - 1; i++)
    a += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  return a;
};

/** @returns {Promise<{errors: string[], warnings: string[]}>} */
export async function validateMap(map, { bytes = 0 } = {}) {
  const errors = [];
  const warnings = [];
  if (bytes > MAX_BYTES) errors.push(`file is ${bytes} bytes, limit is ${MAX_BYTES}`);

  if (!validateSchema(map)) {
    for (const e of validateSchema.errors.slice(0, 25))
      errors.push(`schema ${e.instancePath || "/"}: ${e.message}`);
    return { errors, warnings };
  }

  const origin = map.meta.origin;
  const loc = ([lng, lat]) => toLocalMeters(origin, { lat, lng });
  const ids = new Map();
  const nodes = new Map();
  const lens = new Map();
  const zones = [];
  let minLng = Infinity,
    minLat = Infinity,
    maxLng = -Infinity,
    maxLat = -Infinity;
  const seeCoord = (c, where) => {
    for (const v of c)
      if (decimals(v) > 6) errors.push(`${where}: coordinate ${v} has more than 6 decimals`);
    minLng = Math.min(minLng, c[0]);
    maxLng = Math.max(maxLng, c[0]);
    minLat = Math.min(minLat, c[1]);
    maxLat = Math.max(maxLat, c[1]);
  };

  for (const f of map.features) {
    const p = f.properties;
    const where = `${p.layer}/${p.id}`;
    if (ids.has(p.id)) errors.push(`duplicate id ${p.id} (${ids.get(p.id)} and ${p.layer})`);
    ids.set(p.id, p.layer);
    const g = f.geometry;
    const coords =
      g.type === "Point"
        ? [g.coordinates]
        : g.type === "LineString"
          ? g.coordinates
          : g.coordinates.flat();
    coords.forEach((c) => seeCoord(c, where));
    if (p.layer === "nodes") nodes.set(p.id, f);
    if (p.layer === "scopes") seeCoord(p.center, where + " center");

    if (g.type === "Polygon") {
      g.coordinates.forEach((r, i) => {
        const a = r[0],
          b = r[r.length - 1];
        if (a[0] !== b[0] || a[1] !== b[1]) errors.push(`${where}: ring ${i} is not closed`);
        const area2 = ringArea2(r);
        if (area2 === 0) errors.push(`${where}: ring ${i} has zero area`);
        else if (i === 0 && area2 < 0)
          errors.push(`${where}: exterior ring must be counter-clockwise`);
        else if (i > 0 && area2 > 0) errors.push(`${where}: hole ${i} must be clockwise`);
        const pts = r.map(loc);
        for (let s = 0; s < pts.length - 1; s++)
          for (let t = s + 2; t < pts.length - 1; t++) {
            if (s === 0 && t === pts.length - 2) continue;
            if (
              segmentsIntersectM(
                pts[s].x,
                pts[s].y,
                pts[s + 1].x,
                pts[s + 1].y,
                pts[t].x,
                pts[t].y,
                pts[t + 1].x,
                pts[t + 1].y,
              )
            )
              errors.push(`${where}: ring ${i} crosses itself (segments ${s} and ${t})`);
          }
      });
      if (p.layer === "zones")
        zones.push({
          type: p.type,
          id: p.id,
          name: p.name,
          ring: g.coordinates[0].map(loc),
          holes: g.coordinates.slice(1).map((h) => h.map(loc)),
        });
    }
    if (g.type === "LineString") {
      const L = g.coordinates
        .slice(1)
        .reduce(
          (s, c, i) =>
            s + Math.hypot(loc(c).x - loc(g.coordinates[i]).x, loc(c).y - loc(g.coordinates[i]).y),
          0,
        );
      if (L < 0.5) errors.push(`${where}: line is shorter than 0.5 m`);
      lens.set(f, L);
    }
  }

  for (const f of map.features) {
    if (f.properties.layer !== "edges") continue;
    const p = f.properties,
      where = `edges/${p.id}`;
    const a = nodes.get(p.from),
      b = nodes.get(p.to);
    if (!a) errors.push(`${where}: from ${p.from} is not a node`);
    if (!b) errors.push(`${where}: to ${p.to} is not a node`);
    if (p.from === p.to) errors.push(`${where}: from equals to`);
    if (a && b) {
      const c = f.geometry.coordinates,
        first = loc(c[0]),
        last = loc(c[c.length - 1]);
      const da = Math.hypot(
        first.x - loc(a.geometry.coordinates).x,
        first.y - loc(a.geometry.coordinates).y,
      );
      const db = Math.hypot(
        last.x - loc(b.geometry.coordinates).x,
        last.y - loc(b.geometry.coordinates).y,
      );
      if (da > 2 || db > 2)
        errors.push(
          `${where}: geometry ends are ${da.toFixed(1)} m / ${db.toFixed(1)} m from its nodes (max 2 m)`,
        );
      if (Math.abs(lens.get(f) - p.weight) > Math.max(2, 0.1 * lens.get(f)))
        warnings.push(
          `${where}: weight ${p.weight} differs from length ${lens.get(f).toFixed(1)} m`,
        );
    }
  }

  const inZone = (pt, z) =>
    pointInPolygonM(pt, z.ring) && !z.holes.some((h) => pointInPolygonM(pt, h));
  const nodePt = new Map();
  for (const [id, f] of nodes) {
    const pt = loc(f.geometry.coordinates);
    nodePt.set(id, pt);
    const k = f.properties.kind;
    const hitR = zones.find((z) => z.type === "restricted" && inZone(pt, z));
    const hitS = zones.find((z) => z.type === "safe" && inZone(pt, z));
    if (hitS)
      errors.push(
        `nodes/${id}: ${k} node lies inside building footprint ${hitS.id} (${hitS.name})`,
      );
    if (hitR)
      errors.push(`nodes/${id}: ${k} node lies inside restricted zone ${hitR.id} (${hitR.name})`);
    if (
      !zones.some(
        (z) => (z.type === "start" || z.type === "hide" || z.type === "battle") && inZone(pt, z),
      )
    )
      warnings.push(`nodes/${id}: not inside any start/hide/battle zone`);
    if (k === "hide_spot" && zones.some((z) => z.type === "start" && inZone(pt, z)))
      errors.push(`nodes/${id}: hide_spot lies inside the start zone`);
  }

  // start and hide zones must not overlap safe or restricted zones
  const bboxOf = (z) => {
    const xs = z.ring.map((p) => p.x);
    const ys = z.ring.map((p) => p.y);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  };
  const boxes = new Map(zones.map((z) => [z, bboxOf(z)]));
  const segHit = (a, b, c, d) => segmentsIntersectM(a.x, a.y, b.x, b.y, c.x, c.y, d.x, d.y);
  const overlaps = (a, b) => {
    const A = boxes.get(a);
    const B = boxes.get(b);
    if (A[2] < B[0] || B[2] < A[0] || A[3] < B[1] || B[3] < A[1]) return false;
    if (a.ring.some((p) => inZone(p, b)) || b.ring.some((p) => inZone(p, a))) return true;
    for (let i = 0; i < a.ring.length - 1; i++)
      for (let j = 0; j < b.ring.length - 1; j++)
        if (segHit(a.ring[i], a.ring[i + 1], b.ring[j], b.ring[j + 1])) return true;
    return false;
  };
  for (const a of zones.filter((z) => z.type === "start" || z.type === "hide"))
    for (const b of zones.filter((z) => z.type === "safe" || z.type === "restricted"))
      if (overlaps(a, b))
        warnings.push(`zones/${a.id}: ${a.type} zone overlaps ${b.type} zone ${b.id}`);

  // walking graph
  const edgeFeatures = map.features.filter((f) => f.properties.layer === "edges");
  if (edgeFeatures.length > 0) {
    const adj = new Map([...nodes.keys()].map((k) => [k, []]));
    for (const f of edgeFeatures) {
      adj.get(f.properties.from)?.push(f.properties.to);
      adj.get(f.properties.to)?.push(f.properties.from);
    }
    const seen = new Set();
    const first = [...nodes.keys()][0];
    const stack = [first];
    while (stack.length) {
      const x = stack.pop();
      if (seen.has(x)) continue;
      seen.add(x);
      for (const y of adj.get(x) ?? []) stack.push(y);
    }
    const lost = [...nodes.keys()].filter((k) => !seen.has(k));
    if (lost.length)
      warnings.push(
        `walking graph is not connected: ${lost.length} node(s) unreachable from ${first}, e.g. ${lost.slice(0, 5).join(", ")}`,
      );
    const restrictedZones = zones.filter((z) => z.type === "restricted");
    const solidWalls = map.features.filter(
      (f) => f.properties.layer === "walls" && f.properties.kind === "solid",
    );
    for (const f of edgeFeatures) {
      const pts = f.geometry.coordinates.map(loc);
      const crossesZone = restrictedZones.find(
        (z) =>
          pts.some((p) => inZone(p, z)) ||
          pts
            .slice(1)
            .some((p, i) => z.ring.slice(1).some((q, j) => segHit(pts[i], p, z.ring[j], q))),
      );
      if (crossesZone)
        warnings.push(
          `edges/${f.properties.id}: walking edge crosses restricted zone ${crossesZone.id}`,
        );
      let hitWall = null;
      for (const w of solidWalls) {
        const wp = w.geometry.coordinates.map(loc);
        for (let i = 0; i < pts.length - 1 && !hitWall; i++)
          for (let j = 0; j < wp.length - 1; j++)
            if (segHit(pts[i], pts[i + 1], wp[j], wp[j + 1])) {
              hitWall = w;
              break;
            }
        if (hitWall) break;
      }
      if (hitWall)
        warnings.push(
          `edges/${f.properties.id}: walking edge crosses solid wall ${hitWall.properties.id}`,
        );
    }
  }

  // completeness checks for the real campus map (ids starting with "campus")
  if (map.meta.id.startsWith("campus")) {
    const count = (pred) => map.features.filter(pred).length;
    const kindN = (k) => count((f) => f.properties.layer === "nodes" && f.properties.kind === k);
    const zoneN = (t) => count((f) => f.properties.layer === "zones" && f.properties.type === t);
    if (kindN("spawn") < 4) warnings.push(`only ${kindN("spawn")} spawn nodes (need 4)`);
    if (zoneN("start") < 1) warnings.push("no start zone");
    if (zoneN("hide") < 3) warnings.push(`only ${zoneN("hide")} hide zones (need at least 3)`);
    if (kindN("hide_spot") < 8)
      warnings.push(`only ${kindN("hide_spot")} hide_spot nodes (need at least 8)`);
    if (kindN("loot") < 10 || kindN("loot") > 14)
      warnings.push(`${kindN("loot")} loot nodes (expected 10 to 14)`);
    if (kindN("landmark") < 3 || kindN("landmark") > 5)
      warnings.push(`${kindN("landmark")} landmark nodes (expected 3 to 5)`);
    if (!map.features.some((f) => f.properties.layer === "scopes" && f.properties.id === "classic"))
      warnings.push("no classic scope");
    for (const [id, f] of nodes) {
      const k = f.properties.kind;
      const at = nodePt.get(id);
      if (k === "spawn" && !zones.some((z) => z.type === "start" && inZone(at, z)))
        warnings.push(`nodes/${id}: spawn is outside the start zone`);
      if (k === "hide_spot" && !zones.some((z) => z.type === "hide" && inZone(at, z)))
        warnings.push(`nodes/${id}: hide_spot is outside every hide zone`);
      if (k === "loot" && zones.some((z) => z.type === "start" && inZone(at, z)))
        warnings.push(`nodes/${id}: loot is inside the start zone`);
    }
  }
  if (String(map.meta.status ?? "").startsWith("draft"))
    warnings.push(
      `meta.status is ${map.meta.status} (${map.meta.source ?? "not surveyed"}): replace before beta`,
    );
  const loot = [...nodes.values()].filter((f) => f.properties.kind === "loot");
  const minSp = balance.items.lootMinSpacingM;
  for (let i = 0; i < loot.length; i++)
    for (let j = i + 1; j < loot.length; j++) {
      const a = loc(loot[i].geometry.coordinates),
        b = loc(loot[j].geometry.coordinates);
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d < minSp)
        warnings.push(
          `loot ${loot[i].properties.id} and ${loot[j].properties.id} are ${d.toFixed(1)} m apart (min ${minSp})`,
        );
    }

  const bb = map.meta.bbox;
  if (bb[0] !== minLng || bb[1] !== minLat || bb[2] !== maxLng || bb[3] !== maxLat)
    errors.push(
      `meta.bbox ${JSON.stringify(bb)} should be ${JSON.stringify([minLng, minLat, maxLng, maxLat])}`,
    );
  const o = map.meta.origin;
  if (decimals(o.lat) > 6 || decimals(o.lng) > 6)
    errors.push("meta.origin has more than 6 decimals");
  if (o.lng < bb[0] - 0.01 || o.lng > bb[2] + 0.01 || o.lat < bb[1] - 0.01 || o.lat > bb[3] + 0.01)
    warnings.push("meta.origin is far outside bbox");

  if (!zones.some((z) => z.type === "battle")) warnings.push("no battle zone");
  if (map.meta.hash === undefined) warnings.push("meta.hash missing (run seal)");
  else {
    const h = await computeMapHash(map);
    if (h !== map.meta.hash) errors.push(`meta.hash ${map.meta.hash} does not match computed ${h}`);
  }
  return { errors, warnings };
}
