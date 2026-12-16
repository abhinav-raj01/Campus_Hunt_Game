import { z } from "zod";
import rawBalance from "../balance.json" with { type: "json" };

const WeaponStatsSchema = z.object({
  bodyDmg: z.number().int().positive(),
  headDmg: z.number().int().positive(),
  magSize: z.number().int().positive(),
  reserveAmmo: z.number().int().nonnegative(),
  fireIntervalMs: z.number().int().positive(),
  reloadMs: z.number().int().positive(),
  rangeM: z.number().positive(),
});

export const BalanceSchema = z.object({
  version: z.string().min(1),
  status: z.string().min(1),
  match: z.object({
    minPlayers: z.number().int().positive(),
    testMatchMinPlayers: z.number().int().positive(),
    maxPlayersPerRoom: z.number().int().positive(),
    hideSeekDefaultFinders: z.number().int().positive(),
    hideSeekFinderRange: z.tuple([z.number().int().positive(), z.number().int().positive()]),
    countdownSec: z.number().int().nonnegative(),
    hideSec: z.number().int().nonnegative(),
    huntSec: z.number().int().positive(),
    huntSecRange: z.tuple([z.number().int().positive(), z.number().int().positive()]),
    overtimeSec: z.number().int().nonnegative(),
    roomTtlHours: z.number().positive(),
  }),
  reveal: z.object({
    everySec: z.number().int().positive(),
    everySecRange: z.tuple([z.number().int().positive(), z.number().int().positive()]),
    overtimeEverySec: z.number().int().positive(),
    jitterM: z.number().nonnegative(),
    radiusM: z.number().positive(),
    visibleSec: z.number().int().positive(),
    ghostSec: z.number().int().nonnegative(),
    hiderRadar: z.boolean(),
    radarBlurM: z.number().positive(),
    excludeSafeZone: z.boolean(),
  }),
  roles: z.object({
    finder: z.object({ hp: z.number().int().positive(), weapon: z.string().min(1) }),
    hider: z.object({ hp: z.number().int().positive(), weapon: z.string().min(1) }),
    free: z.object({ hp: z.number().int().positive(), weapon: z.string().min(1) }),
  }),
  weapons: z.object({
    blaster_rifle: WeaponStatsSchema,
    sidearm: WeaponStatsSchema,
    blaster_rifle_dm: WeaponStatsSchema,
  }),
  damage: z.object({
    falloffStartM: z.number().nonnegative(),
    falloffMinMultiplier: z.number().min(0).max(1),
    headZoneTopFraction: z.number().min(0).max(1),
    friendlyFire: z.boolean(),
    roundDamageToInt: z.boolean(),
  }),
  hitValidation: z.object({
    gpsErrClampM: z.tuple([z.number().nonnegative(), z.number().positive()]),
    coneBaseM: z.number().nonnegative(),
    coneMinDeg: z.number().positive(),
    coneMaxDeg: z.number().positive(),
    rangeToleranceUsesGpsErr: z.boolean(),
    maxExtrapolationMs: z.number().int().nonnegative(),
    claimMaxAgeMs: z.number().int().positive(),
    claimMinConf: z.number().min(0).max(1),
    minBboxHeightFraction: z.number().min(0).max(1),
    estDistTolerancePct: z.number().nonnegative(),
    estDistToleranceM: z.number().nonnegative(),
  }),
  items: z.object({
    health_kit: z.object({
      healAmount: z.number().int().positive(),
      healDurationMs: z.number().int().nonnegative(),
      maxCarry: z.number().int().positive(),
      respawnSec: z.number().int().positive(),
      cancelOnDamage: z.boolean(),
    }),
    ammo_pack: z.object({
      ammo: z.number().int().positive(),
      maxCarry: z.number().int().positive(),
      respawnSec: z.number().int().positive(),
    }),
    pickupRadiusM: z.number().positive(),
    visibleRadiusM: z.number().positive(),
    lootMinSpacingM: z.number().positive(),
  }),
  passing: z.object({
    rangeM: z.number().positive(),
    toleranceM: z.number().nonnegative(),
    cooldownMs: z.number().int().nonnegative(),
    sameTeamOnly: z.boolean(),
  }),
  respawn: z.object({
    hideSeekSec: z.number().int().nonnegative().nullable(),
    teamBattleSec: z.number().int().nonnegative(),
    soloSec: z.number().int().nonnegative(),
    spawnProtectionSec: z.number().int().nonnegative(),
  }),
  zones: z.object({
    restricted: z.object({
      graceSec: z.number().int().nonnegative(),
      damagePerSec: z.number().nonnegative(),
      eliminationReason: z.string().min(1),
    }),
    startZoneExitDuringHide: z.object({
      graceSec: z.number().int().nonnegative(),
      damagePerSec: z.number().nonnegative(),
      hpFloor: z.number().int().nonnegative(),
    }),
    shrink: z.object({
      intervalSec: z.number().int().positive(),
      radiusFactor: z.number().positive().max(1),
      minRadiusM: z.number().positive(),
      warnSec: z.number().int().nonnegative(),
      outsideDamagePerSec: z.number().nonnegative(),
    }),
  }),
  modes: z.object({
    team_battle: z.object({
      teamSizeRange: z.tuple([z.number().int().positive(), z.number().int().positive()]),
      killLimit: z.number().int().positive(),
      durationSec: z.number().int().positive(),
    }),
    solo: z.object({
      playersRange: z.tuple([z.number().int().positive(), z.number().int().positive()]),
      durationSec: z.number().int().positive(),
    }),
  }),
  safety: z.object({
    fireDisabledAboveMps: z.number().positive(),
    scopeDisabledAboveMps: z.number().positive(),
    hostPauseEnabled: z.boolean(),
    rulesCardAckRequired: z.boolean(),
  }),
  antiCheat: z.object({
    maxSpeedMps: z.number().positive(),
    teleportFlagM: z.number().positive(),
    awayAfterHiddenSec: z.number().int().positive(),
  }),
  network: z.object({
    posRateIdleMs: z.number().int().positive(),
    posRateCombatMs: z.number().int().positive(),
    combatDistanceM: z.number().positive(),
    pingIntervalMs: z.number().int().positive(),
    idleCloseSec: z.number().int().positive(),
    rateLimitMsgPerSec: z.number().int().positive(),
    disconnectAwaySec: z.number().int().positive(),
    disconnectOutSec: z.number().int().positive(),
  }),
});

export type BalanceConfig = z.infer<typeof BalanceSchema>;

/** Parse and validate an unknown balance JSON object against BalanceSchema. */
export function parseBalance(data: unknown): BalanceConfig {
  return BalanceSchema.parse(data);
}

/** Validated game balance parameters loaded from packages/shared/balance.json. */
export const BALANCE: BalanceConfig = parseBalance(rawBalance);
