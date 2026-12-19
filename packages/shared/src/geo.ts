export interface LatLng {
  lat: number;
  lng: number;
}

export interface LocalPointM {
  x: number;
  y: number;
}

const EARTH_RADIUS_M = 6_371_000;
const METERS_PER_DEG_LAT = 111_320;

export function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function radToDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

/** Normalize an angle in degrees into [0, 360). */
export function normalizeHeadingDeg(deg: number): number {
  const mod = deg % 360;
  return mod < 0 ? mod + 360 : mod;
}

/** Return the smallest signed angular difference (a - b) in [-180, 180]. */
export function angleDiffDeg(aDeg: number, bDeg: number): number {
  return ((aDeg - bDeg + 540) % 360) - 180;
}

/** Spherical haversine distance in meters between two WGS84 points. */
export function haversineDistanceM(a: LatLng, b: LatLng): number {
  const dLat = degToRad(b.lat - a.lat);
  const dLng = degToRad(b.lng - a.lng);
  const lat1 = degToRad(a.lat);
  const lat2 = degToRad(b.lat);

  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

/** Forward azimuth bearing in degrees [0, 360) clockwise from true north. */
export function bearingDeg(from: LatLng, to: LatLng): number {
  const lat1 = degToRad(from.lat);
  const lat2 = degToRad(to.lat);
  const dLng = degToRad(to.lng - from.lng);

  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return normalizeHeadingDeg(radToDeg(Math.atan2(y, x)));
}

/**
 * Convert WGS84 coordinates to local meters (east = +x, north = +y)
 * using an equirectangular projection centered at `origin`.
 */
export function toLocalMeters(origin: LatLng, point: LatLng): LocalPointM {
  const cosLat = Math.cos(degToRad(origin.lat));
  return {
    x: (point.lng - origin.lng) * METERS_PER_DEG_LAT * cosLat,
    y: (point.lat - origin.lat) * METERS_PER_DEG_LAT,
  };
}

/** Convert local meter offsets back to WGS84 coordinates around `origin`. */
export function fromLocalMeters(origin: LatLng, point: LocalPointM): LatLng {
  const cosLat = Math.cos(degToRad(origin.lat));
  return {
    lat: origin.lat + point.y / METERS_PER_DEG_LAT,
    lng: origin.lng + point.x / (METERS_PER_DEG_LAT * cosLat),
  };
}

/** Euclidean distance in meters between two local points. */
export function distanceM(a: LocalPointM, b: LocalPointM): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/** Offset a WGS84 point randomly within `maxRadiusM` (uniform over circle area). */
export function randomOffsetWithinRadius(
  center: LatLng,
  maxRadiusM: number,
  randAngle: number = Math.random(),
  randRadius: number = Math.random(),
): LatLng {
  const angle = randAngle * 2 * Math.PI;
  const r = Math.sqrt(Math.max(0, Math.min(1, randRadius))) * maxRadiusM;
  const local = { x: r * Math.cos(angle), y: r * Math.sin(angle) };
  const cosLat = Math.cos(degToRad(center.lat));
  return {
    lat: center.lat + local.y / METERS_PER_DEG_LAT,
    lng: center.lng + local.x / (METERS_PER_DEG_LAT * cosLat),
  };
}

/** Ray-casting point-in-polygon check in local meter coordinates. */
export function pointInPolygonM(point: LocalPointM, ring: readonly LocalPointM[]): boolean {
  if (ring.length < 3) {
    return false;
  }
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const pi = ring[i];
    const pj = ring[j];
    if (!pi || !pj) {
      continue;
    }
    const intersects =
      pi.y > point.y !== pj.y > point.y &&
      point.x < ((pj.x - pi.x) * (point.y - pi.y)) / (pj.y - pi.y + 1e-12) + pi.x;
    if (intersects) {
      inside = !inside;
    }
  }
  return inside;
}

function orientation(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
): number {
  const val = (by - ay) * (cx - bx) - (bx - ax) * (cy - by);
  if (Math.abs(val) < 1e-9) {
    return 0;
  }
  return val > 0 ? 1 : 2;
}

function onSegment(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
): boolean {
  return (
    bx <= Math.max(ax, cx) + 1e-9 &&
    bx >= Math.min(ax, cx) - 1e-9 &&
    by <= Math.max(ay, cy) + 1e-9 &&
    by >= Math.min(ay, cy) - 1e-9
  );
}

/** Fast 2D segment-segment intersection test for wall line-of-sight. */
export function segmentsIntersectM(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
): boolean {
  const o1 = orientation(ax, ay, bx, by, cx, cy);
  const o2 = orientation(ax, ay, bx, by, dx, dy);
  const o3 = orientation(cx, cy, dx, dy, ax, ay);
  const o4 = orientation(cx, cy, dx, dy, bx, by);

  if (o1 !== o2 && o3 !== o4) {
    return true;
  }
  if (o1 === 0 && onSegment(ax, ay, cx, cy, bx, by)) return true;
  if (o2 === 0 && onSegment(ax, ay, dx, dy, bx, by)) return true;
  if (o3 === 0 && onSegment(cx, cy, ax, ay, dx, dy)) return true;
  if (o4 === 0 && onSegment(cx, cy, bx, by, dx, dy)) return true;
  return false;
}
