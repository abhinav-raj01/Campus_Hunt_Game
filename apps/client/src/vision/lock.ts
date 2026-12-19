import { LOCK } from "../game/balance";
import { NO_LOCK, type LockState } from "../game/state";
import type { ScreenBox } from "./geometry";
import { estimateDistance } from "./geometry";

/**
 * Crosshair test with hysteresis: needs 3 frames on a person to lock, 4 frames off to unlock,
 * so the Fire button does not flicker. Works in screen space, so the scope zoom narrows aiming.
 */
export class LockTracker {
  private hits = 0;
  private miss = 0;
  private locked = false;
  private cand: ScreenBox | null = null;

  update(
    boxes: ScreenBox[],
    cx: number,
    cy: number,
    videoW: number,
    videoH: number,
    at: number,
  ): LockState {
    let best: ScreenBox | null = null;
    for (const b of boxes) {
      const ix = b.w * LOCK.shrink,
        iy = b.h * LOCK.shrink;
      const inside = cx > b.x + ix && cx < b.x + b.w - ix && cy > b.y + iy && cy < b.y + b.h - iy;
      if (inside && b.videoH / videoH >= LOCK.minBoxHFrac && (!best || b.w * b.h > best.w * best.h))
        best = b;
    }
    if (best) {
      this.hits = Math.min(this.hits + 1, 10);
      this.miss = 0;
      this.cand = best;
      if (!this.locked && this.hits >= LOCK.hitFrames) this.locked = true;
    } else {
      this.miss++;
      this.hits = 0;
      if (this.locked && this.miss >= LOCK.missFrames) {
        this.locked = false;
        this.cand = null;
      }
    }
    const b = this.locked ? this.cand : null;
    if (!b) return NO_LOCK;
    const centering =
      1 -
      0.5 *
        Math.min(
          1,
          Math.hypot(cx - (b.x + b.w / 2), cy - (b.y + b.h / 2)) / (0.5 * Math.hypot(b.w, b.h)),
        );
    return {
      locked: true,
      head: (cy - b.y) / b.h < LOCK.headFrac,
      conf: Math.round(b.score * centering * 100) / 100,
      distM: Math.round(estimateDistance(b.videoH, videoW) * 10) / 10,
      boxFrac: Math.round((b.videoH / videoH) * 1000) / 1000,
      at,
      box: { x: b.x, y: b.y, w: b.w, h: b.h },
    };
  }
  reset() {
    this.hits = this.miss = 0;
    this.locked = false;
    this.cand = null;
  }
}
