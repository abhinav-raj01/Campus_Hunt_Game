export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  score: number;
} // video pixels
export interface ScreenBox {
  x: number;
  y: number;
  w: number;
  h: number;
  score: number;
  videoH: number;
} // CSS pixels

/**
 * Maps a box from video pixels to screen pixels for a <video> shown with object-fit: cover
 * and a centred zoom (the scope). The overlay and the lock test both rely on this.
 */
export function videoToScreen(
  b: Box,
  vw: number,
  vh: number,
  W: number,
  H: number,
  zoom: number,
): ScreenBox {
  const s = Math.max(W / vw, H / vh),
    ox = (W - vw * s) / 2,
    oy = (H - vh * s) / 2;
  const X = (x: number) => W / 2 + (x * s + ox - W / 2) * zoom;
  const Y = (y: number) => H / 2 + (y * s + oy - H / 2) * zoom;
  return {
    x: X(b.x),
    y: Y(b.y),
    w: X(b.x + b.w) - X(b.x),
    h: Y(b.y + b.h) - Y(b.y),
    score: b.score,
    videoH: b.h,
  };
}

/** Rough distance from box height: assumes a 1.7 m person and ~64 degree horizontal FOV. Expect +-30%. */
export function estimateDistance(videoBoxH: number, videoW: number): number {
  const focalPx = videoW * 0.8;
  return (focalPx * 1.7) / Math.max(1, videoBoxH);
}
