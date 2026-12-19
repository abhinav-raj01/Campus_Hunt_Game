import type { LatLng } from "./types";

const M_PER_DEG = 111_320;
const rad = (d: number) => (d * Math.PI) / 180;

/** Local metres around an origin: x = east, y = north (equirectangular; fine for a campus). */
export function toMeters(p: LatLng, o: LatLng) {
  return { x: (p.lng - o.lng) * Math.cos(rad(o.lat)) * M_PER_DEG, y: (p.lat - o.lat) * M_PER_DEG };
}
export function fromMeters(o: LatLng, x: number, y: number): LatLng {
  return { lat: o.lat + y / M_PER_DEG, lng: o.lng + x / (Math.cos(rad(o.lat)) * M_PER_DEG) };
}
export function haversine(a: LatLng, b: LatLng): number {
  const R = 6_371_000,
    dLat = rad(b.lat - a.lat),
    dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
/** Compass bearing (0 = north, clockwise) of a vector given in east/north metres. */
export const bearingDeg = (dx: number, dy: number) =>
  ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;
export const angleDiff = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);
export const fmtDist = (m: number) =>
  m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(2)} km`;
