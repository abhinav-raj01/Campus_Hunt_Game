// All numbers come from packages/shared/balance.json (AGENTS.md rule 10). Do not hard-code values here.
import { BALANCE as raw, type WeaponKey } from "@campus/shared";

export const BALANCE = raw;
export type WeaponId = WeaponKey;
export type RoleKey = "finder" | "hider" | "free";

export interface WeaponDef {
  id: WeaponId;
  name: string;
  dmg: number;
  headDmg: number;
  mag: number;
  intervalMs: number;
  reloadMs: number;
  range: number;
}
export const WEAPONS = Object.fromEntries(
  Object.entries(raw.weapons).map(([id, w]) => [
    id,
    {
      id,
      name: id === "rifle" ? "Rifle" : "Sidearm",
      dmg: w.bodyDmg,
      headDmg: w.headDmg,
      mag: w.magSize,
      intervalMs: w.fireIntervalMs,
      reloadMs: w.reloadMs,
      range: w.rangeM,
    },
  ]),
) as Record<WeaponId, WeaponDef>;

/** Rules v0.2: everyone carries these, slot 1 then slot 2; one button swaps. */
export const SLOTS: WeaponId[] = raw.roles.loadout;
/** Starting reserve ammo depends on the role (hiders carry less rifle ammo). */
export const reserveFor = (role: RoleKey, id: WeaponId) => raw.roles[role].reserveAmmo[id];

export const PLAYER = {
  maxHp: raw.roles.finder.hp,
  kits: raw.items.health_kit.maxCarry,
  healAmount: raw.items.health_kit.healAmount,
  healMs: raw.items.health_kit.healDurationMs,
  fireLockMps: raw.safety.fireDisabledAboveMps,
  scopeLockMps: raw.safety.scopeDisabledAboveMps,
  passRangeM: raw.passing.rangeM + raw.passing.toleranceM,
  passCooldownMs: raw.passing.cooldownMs,
  switchMs: raw.weaponSwap.swapMs,
  swapCancelsReload: raw.weaponSwap.cancelsReload,
};

export const LOCK = {
  hitFrames: 3,
  missFrames: 4,
  shrink: 0.1, // client-side hysteresis (not in balance.json)
  headFrac: raw.damage.headZoneTopFraction,
  minScore: raw.hitValidation.claimMinConf,
  minBoxHFrac: raw.hitValidation.minBboxHeightFraction,
  maxAgeMs: raw.hitValidation.claimMaxAgeMs,
  scopeZoom: 2.2,
};

export const MAP_RADIUS_M = 60;
export const REVEAL = {
  everySec: raw.reveal.everySec,
  radiusM: raw.reveal.radiusM,
  visibleMs: raw.reveal.visibleSec * 1000,
  ghostMs: raw.reveal.ghostSec * 1000,
};
export const POS_IDLE_MS = raw.network.posRateIdleMs;
export const PING_MS = raw.network.pingIntervalMs;
export const GPS_MAX_AGE_MS = raw.hitValidation.maxGpsAgeMs;

export function falloff(d: number, range: number): number {
  const s = raw.damage.falloffStartM,
    min = raw.damage.falloffMinMultiplier;
  if (d <= s) return 1;
  return Math.max(min, 1 - ((1 - min) * (d - s)) / Math.max(1, range - s));
}
