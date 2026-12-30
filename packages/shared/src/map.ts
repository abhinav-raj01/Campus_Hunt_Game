import {
  pointInPolygonM,
  segmentsIntersectM,
  toLocalMeters,
  type LatLng,
  type LocalPointM,
} from "./geo.js";

export type ZoneType = "start" | "hide" | "battle" | "safe" | "restricted";
export type WallKind = "solid" | "glass" | "fence";
export type NodeKind =
  "spawn" | "hide_spot" | "loot" | "landmark" | "objective" | "choke" | "junction";
export type EdgeKind = "path" | "stairs" | "road";

export interface MapMeta {
  id: string;
  version: string;
  origin: LatLng;
  bbox?: [number, number, number, number];
  hash?: string;
  status?: "draft-unverified" | "draft-partial" | "release";
  source?: string;
  attribution?: string;
}

export interface ZoneFeature {
  type: "Feature";
  properties: {
    layer: "zones";
    id: string;
    type: ZoneType;
    name: string;
    rules?: Record<string, unknown>;
  };
  geometry: {
    type: "Polygon";
    coordinates: [number, number][][];
  };
}

export interface WallFeature {
  type: "Feature";
  properties: {
    layer: "walls";
    id: string;
    kind: WallKind;
    note?: string;
  };
  geometry: {
    type: "LineString";
    coordinates: [number, number][];
  };
}

export interface NodeFeature {
  type: "Feature";
  properties: {
    layer: "nodes";
    id: string;
    kind: NodeKind;
    name: string;
    tags?: string[];
    origLngLat?: [number, number];
  };
  geometry: {
    type: "Point";
    coordinates: [number, number];
  };
}

export interface EdgeFeature {
  type: "Feature";
  properties: {
    layer: "edges";
    id: string;
    from: string;
    to: string;
    kind: EdgeKind;
    weight: number;
  };
  geometry: {
    type: "LineString";
    coordinates: [number, number][];
  };
}

export interface ScopeFeature {
  type: "Feature";
  properties: {
    layer: "scopes";
    id: string;
    name: string;
    center: [number, number];
    startRadiusM: number;
  };
  geometry: {
    type: "Polygon";
    coordinates: [number, number][][];
  };
}

export type CampusFeature = ZoneFeature | WallFeature | NodeFeature | EdgeFeature | ScopeFeature;

export interface CampusMapGeoJson {
  type: "FeatureCollection";
  meta: MapMeta;
  features: CampusFeature[];
}

export interface FlatZone {
  id: string;
  type: ZoneType;
  name: string;
  outerRing: LocalPointM[];
  holes: LocalPointM[][];
}

export interface FlatWallSegment {
  id: string;
  kind: WallKind;
  ax: number;
  ay: number;
  bx: number;
  by: number;
}

export interface FlatNode {
  id: string;
  kind: NodeKind;
  name: string;
  tags: string[];
  lat: number;
  lng: number;
  x: number;
  y: number;
}

export interface FlatEdge {
  id: string;
  from: string;
  to: string;
  kind: EdgeKind;
  weight: number;
}

export interface FlatScope {
  id: string;
  name: string;
  center: LatLng;
  centerM: LocalPointM;
  startRadiusM: number;
  outerRing: LocalPointM[];
}

export interface FlattenedMap {
  id: string;
  version: string;
  origin: LatLng;
  zones: FlatZone[];
  solidWalls: FlatWallSegment[];
  allWalls: FlatWallSegment[];
  nodes: FlatNode[];
  edges: FlatEdge[];
  scopes: FlatScope[];
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function canonicalizeValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => canonicalizeValue(item));
  }
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      const prop = value[key];
      if (prop !== undefined) {
        out[key] = canonicalizeValue(prop);
      }
    }
    return out;
  }
  return value;
}

/**
 * Compute canonical SHA-256 hex digest (64 lowercase chars) of a map GeoJSON
 * after removing `meta.hash`, sorting all object keys recursively (preserving array order),
 * and serializing without whitespace. Uses Web Crypto (Node, browser, Workers).
 */
export async function computeMapHash(geojson: unknown): Promise<string> {
  let target: unknown = geojson;
  if (isPlainObject(geojson)) {
    const clone: Record<string, unknown> = { ...geojson };
    if (isPlainObject(clone.meta)) {
      const metaCopy: Record<string, unknown> = { ...clone.meta };
      delete metaCopy.hash;
      clone.meta = metaCopy;
    }
    target = clone;
  }

  const canonicalJson = JSON.stringify(canonicalizeValue(target));
  const bytes = new TextEncoder().encode(canonicalJson);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const hashBytes = new Uint8Array(digest);
  let hex = "";
  for (const byte of hashBytes) {
    hex += byte.toString(16).padStart(2, "0");
  }
  return hex;
}

function coordsRingToLocal(origin: LatLng, ring: readonly [number, number][]): LocalPointM[] {
  return ring.map(([lng, lat]) => toLocalMeters(origin, { lat, lng }));
}

/** Pre-flatten map GeoJSON into local-meter structures once per room. */
export function flattenCampusMap(map: CampusMapGeoJson): FlattenedMap {
  const origin = map.meta.origin;
  const zones: FlatZone[] = [];
  const allWalls: FlatWallSegment[] = [];
  const solidWalls: FlatWallSegment[] = [];
  const nodes: FlatNode[] = [];
  const edges: FlatEdge[] = [];
  const scopes: FlatScope[] = [];

  for (const feature of map.features) {
    const props = feature.properties;
    const geom = feature.geometry;

    if (props.layer === "zones" && geom.type === "Polygon") {
      const rings = geom.coordinates;
      const outer = rings[0] ? coordsRingToLocal(origin, rings[0]) : [];
      const holes = rings.slice(1).map((r) => coordsRingToLocal(origin, r));
      zones.push({
        id: props.id,
        type: props.type,
        name: props.name,
        outerRing: outer,
        holes,
      });
    } else if (props.layer === "walls" && geom.type === "LineString") {
      const coords = geom.coordinates;
      for (let i = 0; i < coords.length - 1; i++) {
        const c1 = coords[i];
        const c2 = coords[i + 1];
        if (!c1 || !c2) continue;
        const p1 = toLocalMeters(origin, { lat: c1[1], lng: c1[0] });
        const p2 = toLocalMeters(origin, { lat: c2[1], lng: c2[0] });
        const seg: FlatWallSegment = {
          id: props.id,
          kind: props.kind,
          ax: p1.x,
          ay: p1.y,
          bx: p2.x,
          by: p2.y,
        };
        allWalls.push(seg);
        if (seg.kind === "solid") {
          solidWalls.push(seg);
        }
      }
    } else if (props.layer === "nodes" && geom.type === "Point") {
      const [lng, lat] = geom.coordinates;
      const local = toLocalMeters(origin, { lat, lng });
      nodes.push({
        id: props.id,
        kind: props.kind,
        name: props.name,
        tags: props.tags ?? [],
        lat,
        lng,
        x: local.x,
        y: local.y,
      });
    } else if (props.layer === "edges") {
      edges.push({
        id: props.id,
        from: props.from,
        to: props.to,
        kind: props.kind,
        weight: props.weight ?? 1,
      });
    } else if (props.layer === "scopes" && geom.type === "Polygon") {
      const [cLng, cLat] = props.center;
      const center = { lat: cLat, lng: cLng };
      const outer = geom.coordinates[0] ? coordsRingToLocal(origin, geom.coordinates[0]) : [];
      scopes.push({
        id: props.id,
        name: props.name,
        center,
        centerM: toLocalMeters(origin, center),
        startRadiusM: props.startRadiusM,
        outerRing: outer,
      });
    }
  }

  return {
    id: map.meta.id,
    version: map.meta.version,
    origin,
    zones,
    solidWalls,
    allWalls,
    nodes,
    edges,
    scopes,
  };
}

function pointInFlatZone(pt: LocalPointM, zone: FlatZone): boolean {
  if (!pointInPolygonM(pt, zone.outerRing)) {
    return false;
  }
  for (const hole of zone.holes) {
    if (pointInPolygonM(pt, hole)) {
      return false;
    }
  }
  return true;
}

const ZONE_PRIORITY: Record<ZoneType, number> = {
  restricted: 5,
  safe: 4,
  start: 3,
  hide: 2,
  battle: 1,
};

/** Determine which zone type contains a WGS84 point (null if outside all zones, or "restricted" when outside a non-classic scope polygon per R-64). */
export function findZoneTypeAt(
  map: FlattenedMap,
  point: LatLng,
  scopeId?: string,
): ZoneType | null {
  const local = toLocalMeters(map.origin, point);
  if (scopeId && scopeId !== "classic") {
    const normalizedId = scopeId.startsWith("small:") ? scopeId.slice("small:".length) : scopeId;
    const scope = map.scopes.find((s) => s.id === normalizedId);
    if (scope && scope.outerRing.length >= 3 && !pointInPolygonM(local, scope.outerRing)) {
      return "restricted";
    }
  }
  let matched: ZoneType | null = null;
  let bestPriority = 0;

  for (const zone of map.zones) {
    if (pointInFlatZone(local, zone)) {
      const p = ZONE_PRIORITY[zone.type];
      if (p > bestPriority) {
        bestPriority = p;
        matched = zone.type;
      }
    }
  }
  return matched;
}

/** Check if a line between two WGS84 points crosses any solid wall segment. */
export function crossesSolidWall(map: FlattenedMap, a: LatLng, b: LatLng): boolean {
  const la = toLocalMeters(map.origin, a);
  const lb = toLocalMeters(map.origin, b);
  for (const wall of map.solidWalls) {
    if (segmentsIntersectM(la.x, la.y, lb.x, lb.y, wall.ax, wall.ay, wall.bx, wall.by)) {
      return true;
    }
  }
  return false;
}

/**
 * Built-in tiny stub map used until Account B delivers maps/pilot-v0.geojson.
 * Centered at 26.2735, 73.0090 (~180 m x 160 m campus quad).
 */
export const STUB_MAP: CampusMapGeoJson = {
  type: "FeatureCollection",
  meta: {
    id: "campus-stub-v0",
    version: "0.1.0",
    origin: { lat: 26.2735, lng: 73.009 },
    attribution: "Stub map for Week-1 development",
  },
  features: [
    {
      type: "Feature",
      properties: { layer: "zones", id: "z_battle_01", type: "battle", name: "Main Quad" },
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [73.0081, 26.2728],
            [73.0099, 26.2728],
            [73.0099, 26.2742],
            [73.0081, 26.2742],
            [73.0081, 26.2728],
          ],
        ],
      },
    },
    {
      type: "Feature",
      properties: { layer: "zones", id: "z_start_01", type: "start", name: "Finders Start" },
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [73.0082, 26.2729],
            [73.0087, 26.2729],
            [73.0087, 26.2733],
            [73.0082, 26.2733],
            [73.0082, 26.2729],
          ],
        ],
      },
    },
    {
      type: "Feature",
      properties: { layer: "zones", id: "z_hide_01", type: "hide", name: "East Garden" },
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [73.0092, 26.2735],
            [73.0098, 26.2735],
            [73.0098, 26.2741],
            [73.0092, 26.2741],
            [73.0092, 26.2735],
          ],
        ],
      },
    },
    {
      type: "Feature",
      properties: { layer: "zones", id: "z_safe_01", type: "safe", name: "Canteen Safe" },
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [73.0088, 26.2737],
            [73.0091, 26.2737],
            [73.0091, 26.2741],
            [73.0088, 26.2741],
            [73.0088, 26.2737],
          ],
        ],
      },
    },
    {
      type: "Feature",
      properties: {
        layer: "zones",
        id: "z_restricted_01",
        type: "restricted",
        name: "Perimeter Road",
      },
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [73.0096, 26.2728],
            [73.0099, 26.2728],
            [73.0099, 26.2731],
            [73.0096, 26.2731],
            [73.0096, 26.2728],
          ],
        ],
      },
    },
    {
      type: "Feature",
      properties: { layer: "walls", id: "w_solid_01", kind: "solid", note: "Brick divider" },
      geometry: {
        type: "LineString",
        coordinates: [
          [73.0089, 26.2732],
          [73.0092, 26.2732],
        ],
      },
    },
    {
      type: "Feature",
      properties: { layer: "walls", id: "w_glass_01", kind: "glass", note: "Glass corridor" },
      geometry: {
        type: "LineString",
        coordinates: [
          [73.0088, 26.2735],
          [73.0091, 26.2735],
        ],
      },
    },
    {
      type: "Feature",
      properties: { layer: "walls", id: "w_fence_01", kind: "fence", note: "Mesh railing" },
      geometry: {
        type: "LineString",
        coordinates: [
          [73.0092, 26.2733],
          [73.0095, 26.2733],
        ],
      },
    },
    {
      type: "Feature",
      properties: { layer: "nodes", id: "n_spawn_finder", kind: "spawn", name: "South Gate" },
      geometry: { type: "Point", coordinates: [73.00845, 26.2731] },
    },
    {
      type: "Feature",
      properties: { layer: "nodes", id: "n_landmark_quad", kind: "landmark", name: "Quad Center" },
      geometry: { type: "Point", coordinates: [73.00895, 26.27335] },
    },
    {
      type: "Feature",
      properties: { layer: "nodes", id: "n_choke_01", kind: "choke", name: "Path Arch" },
      geometry: { type: "Point", coordinates: [73.0093, 26.27345] },
    },
    {
      type: "Feature",
      properties: { layer: "nodes", id: "n_hide_01", kind: "hide_spot", name: "Garden Bench" },
      geometry: { type: "Point", coordinates: [73.0095, 26.2738] },
    },
    {
      type: "Feature",
      properties: { layer: "nodes", id: "n_loot_01", kind: "loot", name: "East Steps" },
      geometry: { type: "Point", coordinates: [73.00945, 26.27315] },
    },
    {
      type: "Feature",
      properties: { layer: "nodes", id: "n_spawn_hider", kind: "spawn", name: "North Lawn" },
      geometry: { type: "Point", coordinates: [73.00845, 26.2739] },
    },
    {
      type: "Feature",
      properties: {
        layer: "edges",
        id: "e_01",
        from: "n_spawn_finder",
        to: "n_landmark_quad",
        kind: "path",
        weight: 57.1,
      },
      geometry: {
        type: "LineString",
        coordinates: [
          [73.00845, 26.2731],
          [73.00895, 26.27335],
        ],
      },
    },
    {
      type: "Feature",
      properties: {
        layer: "edges",
        id: "e_02",
        from: "n_landmark_quad",
        to: "n_choke_01",
        kind: "path",
        weight: 36.6,
      },
      geometry: {
        type: "LineString",
        coordinates: [
          [73.00895, 26.27335],
          [73.0093, 26.27345],
        ],
      },
    },
    {
      type: "Feature",
      properties: {
        layer: "edges",
        id: "e_03",
        from: "n_choke_01",
        to: "n_hide_01",
        kind: "path",
        weight: 43.7,
      },
      geometry: {
        type: "LineString",
        coordinates: [
          [73.0093, 26.27345],
          [73.0095, 26.2738],
        ],
      },
    },
    {
      type: "Feature",
      properties: {
        layer: "edges",
        id: "e_04",
        from: "n_choke_01",
        to: "n_loot_01",
        kind: "path",
        weight: 36.6,
      },
      geometry: {
        type: "LineString",
        coordinates: [
          [73.0093, 26.27345],
          [73.00945, 26.27315],
        ],
      },
    },
    {
      type: "Feature",
      properties: {
        layer: "edges",
        id: "e_05",
        from: "n_landmark_quad",
        to: "n_spawn_hider",
        kind: "path",
        weight: 78.9,
      },
      geometry: {
        type: "LineString",
        coordinates: [
          [73.00895, 26.27335],
          [73.00845, 26.2739],
        ],
      },
    },
    {
      type: "Feature",
      properties: {
        layer: "scopes",
        id: "small_quad",
        name: "Quad Arena",
        center: [73.009, 26.2735],
        startRadiusM: 80,
      },
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [73.0081, 26.2728],
            [73.0099, 26.2728],
            [73.0099, 26.2742],
            [73.0081, 26.2742],
            [73.0081, 26.2728],
          ],
        ],
      },
    },
  ],
};
