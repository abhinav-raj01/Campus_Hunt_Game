import {
  BALANCE,
  angleDiffDeg,
  bearingDeg,
  crossesSolidWall,
  findZoneTypeAt,
  fromLocalMeters,
  haversineDistanceM,
  radToDeg,
  toLocalMeters,
  type DamageMessage,
  type FireMessage,
  type FlattenedMap,
  type HitResultMessage,
  type LatLng,
  type MatchPhase,
  type Pos,
  type ProtocolZoneType,
  type RoomConfig,
  type WeaponKey,
} from "@campus/shared";

export interface CombatPlayerSnapshot {
  playerId: string;
  name: string;
  team: string;
  alive: boolean;
  hp: number;
  activeSlot: 1 | 2;
  mag: number;
  reloading: boolean;
  swapUntil: number;
  lastFireAtMs: number | null;
  recentShotTsMs?: readonly number[];
  lastFireSeq: number;
  spawnProtectedUntilMs: number;
  zoneType: ProtocolZoneType | null;
  pos: Pos | null;
  lastPosServerTs: number | null;
  prevPos: Pos | null;
  prevPosServerTs: number | null;
  gpsLost: boolean;
}

export type FireResolution =
  | { kind: "rejected"; hitResult: HitResultMessage }
  | { kind: "miss"; weaponId: WeaponKey; hitResult: HitResultMessage }
  | {
      kind: "hit";
      weaponId: WeaponKey;
      targetId: string;
      damage: number;
      head: boolean;
      kill: boolean;
      distanceM: number;
      hitResult: HitResultMessage;
      damageMsg: DamageMessage;
    };

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function extrapolateTargetPos(
  target: CombatPlayerSnapshot,
  map: FlattenedMap,
  now: number,
): LatLng {
  const cur = target.pos;
  if (!cur || target.lastPosServerTs === null) {
    return map.origin;
  }
  const ageMs = clamp(now - target.lastPosServerTs, 0, BALANCE.hitValidation.maxExtrapolationMs);
  if (ageMs <= 0 || !target.prevPos || target.prevPosServerTs === null) {
    return cur;
  }
  const dtSec = (target.lastPosServerTs - target.prevPosServerTs) / 1000;
  if (dtSec <= 0.05 || dtSec > 10) {
    return cur;
  }

  const curM = toLocalMeters(map.origin, cur);
  const prevM = toLocalMeters(map.origin, target.prevPos);
  let vx = (curM.x - prevM.x) / dtSec;
  let vy = (curM.y - prevM.y) / dtSec;

  // Cap velocity to anti-cheat sprint speed so spoofed deltas never teleport a hitbox
  const speed = Math.hypot(vx, vy);
  if (speed > BALANCE.antiCheat.maxSpeedMps) {
    const scale = BALANCE.antiCheat.maxSpeedMps / speed;
    vx *= scale;
    vy *= scale;
  }

  const extrapSec = ageMs / 1000;
  return fromLocalMeters(map.origin, {
    x: curM.x + vx * extrapSec,
    y: curM.y + vy * extrapSec,
  });
}

function computeFalloff(distanceM: number, weaponRangeM: number): number {
  const startM = BALANCE.damage.falloffStartM;
  if (distanceM <= startM) {
    return 1.0;
  }
  const minMult = BALANCE.damage.falloffMinMultiplier;
  const span = Math.max(1, weaponRangeM - startM);
  const t = clamp((distanceM - startM) / span, 0, 1);
  return 1.0 - (1.0 - minMult) * t;
}

function rejectResult(seq: number, mode: "ai" | "manual", reason: string): FireResolution {
  return {
    kind: "rejected",
    hitResult: {
      t: "HIT_RESULT",
      seq,
      outcome: "rejected",
      mode,
      reason,
      dmg: 0,
      head: false,
      kill: false,
    },
  };
}

/**
 * Resolve a FIRE claim according to Rules 4.2 & 4.3 (R-40..R-47, R-94).
 * Pure function with zero side effects so both DO and unit tests exercise identical logic.
 */
export function resolveFire(params: {
  shooter: CombatPlayerSnapshot;
  players: readonly CombatPlayerSnapshot[];
  msg: FireMessage;
  map: FlattenedMap;
  config: RoomConfig;
  phase: MatchPhase;
  now: number;
  areEnemies: (a: CombatPlayerSnapshot, b: CombatPlayerSnapshot) => boolean;
}): FireResolution {
  const { shooter, players, msg, map, config, phase, now, areEnemies } = params;
  const isManual = msg.claim.ai === "offline";
  const mode: "ai" | "manual" = isManual ? "manual" : "ai";
  const weaponId: WeaponKey = shooter.activeSlot === 1 ? "rifle" : "sidearm";
  const weaponStats = BALANCE.weapons[weaponId];

  // 1. Preconditions (rules §4.2): rejected shots spend 0 ammo
  if (!shooter.alive) {
    return rejectResult(msg.seq, mode, "DEAD");
  }
  if (phase === "PAUSED") {
    return rejectResult(msg.seq, mode, "PAUSED");
  }
  if (phase !== "HUNT" && phase !== "OVERTIME") {
    return rejectResult(msg.seq, mode, "WRONG_PHASE");
  }
  const shooterZone = findZoneTypeAt(map, msg.pos, config.scope);
  if (shooterZone === "safe" || shooter.zoneType === "safe") {
    return rejectResult(msg.seq, mode, "SAFE_ZONE");
  }
  if (msg.seq <= shooter.lastFireSeq) {
    return rejectResult(msg.seq, mode, "BAD_SEQ");
  }
  if (msg.pos.spd > BALANCE.safety.fireDisabledAboveMps) {
    return rejectResult(msg.seq, mode, "SAFETY_LOCK");
  }
  if (now < shooter.swapUntil) {
    return rejectResult(msg.seq, mode, "SWAPPING");
  }
  if (shooter.reloading) {
    return rejectResult(msg.seq, mode, "RELOADING");
  }
  if (shooter.mag <= 0) {
    return rejectResult(msg.seq, mode, "NO_AMMO");
  }
  const minIntervalMs = Math.max(0, weaponStats.fireIntervalMs - BALANCE.fireRules.intervalSlackMs);
  if (shooter.lastFireAtMs !== null && now - shooter.lastFireAtMs < minIntervalMs) {
    return rejectResult(msg.seq, mode, "FIRE_RATE");
  }
  if (shooter.recentShotTsMs && shooter.recentShotTsMs.length > 0) {
    let recentShotsInWindow = 0;
    for (const ts of shooter.recentShotTsMs) {
      if (now - ts < 1000) {
        recentShotsInWindow += 1;
      }
    }
    if (recentShotsInWindow >= BALANCE.fireRules.maxShotsPerSecond) {
      return rejectResult(msg.seq, mode, "FIRE_RATE");
    }
  }
  if (isManual && !(config.allowManualAim && BALANCE.fallback.enabled)) {
    return rejectResult(msg.seq, mode, "MANUAL_AIM_DISABLED");
  }

  // 2. Preconditions passed -> caller ALWAYS spends 1 ammo (R-46a)
  // Check AI-online claim gate (R-46b)
  if (!isManual) {
    const claim = msg.claim;
    const validClaim =
      claim.hasTarget &&
      claim.conf >= BALANCE.hitValidation.claimMinConf &&
      claim.bboxH >= BALANCE.hitValidation.minBboxHeightFraction &&
      claim.ageMs <= BALANCE.hitValidation.claimMaxAgeMs;

    if (!validClaim) {
      return {
        kind: "miss",
        weaponId,
        hitResult: {
          t: "HIT_RESULT",
          seq: msg.seq,
          outcome: "miss",
          mode: "ai",
          dmg: 0,
          head: false,
          kill: false,
        },
      };
    }
  }

  // 3. Hit resolution (§4.3)
  let bestCandidate: {
    target: CombatPlayerSnapshot;
    targetPos: LatLng;
    distanceM: number;
    bearingDiffDeg: number;
  } | null = null;

  const [errMin, errMax] = BALANCE.hitValidation.gpsErrClampM;
  const maxGpsAgeMs = BALANCE.hitValidation.maxGpsAgeMs;

  for (const target of players) {
    if (target.playerId === shooter.playerId) continue;
    if (!BALANCE.damage.friendlyFire && !areEnemies(shooter, target)) continue;
    if (!target.alive) continue;
    if (target.zoneType === "safe") continue;
    if (now < target.spawnProtectedUntilMs) continue;
    if (!target.pos || target.lastPosServerTs === null) continue;
    if (target.gpsLost || now - target.lastPosServerTs > maxGpsAgeMs) continue;

    const targetPos = extrapolateTargetPos(target, map, now);
    if (findZoneTypeAt(map, targetPos, config.scope) === "safe") continue;

    const gpsErr = clamp(Math.max(msg.pos.acc, target.pos.acc), errMin, errMax);
    const dist = haversineDistanceM(msg.pos, targetPos);
    const maxRange =
      weaponStats.rangeM + (BALANCE.hitValidation.rangeToleranceUsesGpsErr ? gpsErr : 0);
    if (dist > maxRange) continue;

    const bearingToTarget = bearingDeg(msg.pos, targetPos);
    const bearingDiff = Math.abs(angleDiffDeg(bearingToTarget, msg.heading));

    const rawCone = clamp(
      radToDeg(Math.atan2(BALANCE.hitValidation.coneBaseM + gpsErr, Math.max(dist, 0.5))),
      BALANCE.hitValidation.coneMinDeg,
      BALANCE.hitValidation.coneMaxDeg,
    );
    const cone = isManual ? Math.min(rawCone, BALANCE.fallback.coneMaxDeg) : rawCone;
    if (bearingDiff > cone) continue;

    if (crossesSolidWall(map, msg.pos, targetPos)) continue;

    if (!isManual && msg.claim.estDistM !== undefined) {
      const absDiff = Math.abs(msg.claim.estDistM - dist);
      const pctDiff = (absDiff / Math.max(dist, 1)) * 100;
      if (
        pctDiff > BALANCE.hitValidation.estDistTolerancePct &&
        absDiff > BALANCE.hitValidation.estDistToleranceM &&
        bearingDiff > cone / 2
      ) {
        continue;
      }
    }

    if (
      !bestCandidate ||
      bearingDiff < bestCandidate.bearingDiffDeg ||
      (bearingDiff === bestCandidate.bearingDiffDeg && dist < bestCandidate.distanceM)
    ) {
      bestCandidate = {
        target,
        targetPos,
        distanceM: dist,
        bearingDiffDeg: bearingDiff,
      };
    }
  }

  if (!bestCandidate) {
    return {
      kind: "miss",
      weaponId,
      hitResult: {
        t: "HIT_RESULT",
        seq: msg.seq,
        outcome: "miss",
        mode,
        dmg: 0,
        head: false,
        kill: false,
      },
    };
  }

  const head = isManual ? BALANCE.fallback.allowHeadshots && msg.claim.head : msg.claim.head;
  const baseDmg = head ? weaponStats.headDmg : weaponStats.bodyDmg;
  const falloff = computeFalloff(bestCandidate.distanceM, weaponStats.rangeM);
  const modeMult = isManual ? BALANCE.fallback.damageMultiplier : 1.0;
  const rawDamage = baseDmg * falloff * modeMult;
  const finalDamage = BALANCE.damage.roundDamageToInt
    ? Math.max(1, Math.round(rawDamage))
    : rawDamage;
  const remainingHp = Math.max(0, bestCandidate.target.hp - finalDamage);
  const kill = remainingHp === 0;
  const shooterBearing = bearingDeg(bestCandidate.targetPos, msg.pos);

  return {
    kind: "hit",
    weaponId,
    targetId: bestCandidate.target.playerId,
    damage: finalDamage,
    head,
    kill,
    distanceM: Math.round(bestCandidate.distanceM * 10) / 10,
    hitResult: {
      t: "HIT_RESULT",
      seq: msg.seq,
      outcome: "hit",
      mode,
      dmg: finalDamage,
      head,
      kill,
      targetId: bestCandidate.target.playerId,
    },
    damageMsg: {
      t: "DAMAGE",
      dmg: finalDamage,
      hp: remainingHp,
      shooterBearing,
      shooterName: shooter.name,
    },
  };
}
