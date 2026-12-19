import type { FireMessage, PassItemMessage } from "@campus/shared";
import type { LockState } from "./state";

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/**
 * Builds a FIRE message (claim v1). FIRE is always sent: with no (fresh) lock the claim is
 * hasTarget:false and the server counts a miss; ai is "offline" when the camera AI failed to load.
 */
export function buildFire(o: {
  seq: number;
  ts: number;
  lock: LockState | null;
  ageMs: number;
  pos: { lat: number; lng: number; acc: number; spd: number };
  heading: number;
  ai: "online" | "offline";
}): FireMessage {
  const L = o.lock;
  return {
    t: "FIRE",
    seq: o.seq,
    ts: o.ts,
    pos: {
      lat: o.pos.lat,
      lng: o.pos.lng,
      acc: Math.max(0, o.pos.acc),
      spd: Math.max(0, o.pos.spd),
    },
    heading: Math.round((((o.heading % 360) + 360) % 360) * 10) / 10,
    claim: L
      ? {
          v: 1,
          ai: o.ai,
          hasTarget: true,
          head: L.head,
          conf: clamp01(L.conf),
          bboxH: clamp01(L.boxFrac),
          ageMs: Math.max(0, Math.round(o.ageMs)),
          ...(L.distM != null ? { estDistM: Math.max(0, L.distM) } : {}),
        }
      : { v: 1, ai: o.ai, hasTarget: false, head: false, conf: 0, bboxH: 0, ageMs: 0 },
  };
}

export function buildPass(o: {
  seq: number;
  toPlayerId: string;
  score: number;
  method: "bearing+color" | "manual";
}): PassItemMessage {
  return {
    t: "PASS_ITEM",
    seq: o.seq,
    item: "health_kit",
    toPlayerId: o.toPlayerId,
    hint: { score: clamp01(o.score), method: o.method },
  };
}
