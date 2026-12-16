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
  const diff = ((aDeg - bDeg + 540) % 360) - 180;
  return diff;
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
