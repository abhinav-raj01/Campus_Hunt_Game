import type { LatLng } from "./types";

import { fromLocalMeters, haversineDistanceM, toLocalMeters } from "@campus/shared";

/**
 * Local metres around an origin: x = east, y = north. Delegates to @campus/shared so the client and the server
 * always use the SAME projection (Account C: shared geo.ts uses latitude-dependent WGS84 metres per degree).
 */
export const toMeters = (p: LatLng, o: LatLng) => toLocalMeters(o, p);
export const fromMeters = (o: LatLng, x: number, y: number): LatLng => fromLocalMeters(o, { x, y });
export const haversine = (a: LatLng, b: LatLng) => haversineDistanceM(a, b);
/** Compass bearing (0 = north, clockwise) of a vector given in east/north metres. */
export const bearingDeg = (dx: number, dy: number) =>
  ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;
export const angleDiff = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);
export const fmtDist = (m: number) =>
  m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(2)} km`;
