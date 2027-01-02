import { computed, effect, signal } from "@preact/signals";
import {
  GPS_MAX_AGE_MS,
  LOCK,
  PLAYER,
  POS_IDLE_MS,
  REVEAL,
  SLOTS,
  WEAPONS,
  reserveFor,
  type RoleKey,
  type WeaponId,
} from "./balance";
import { roomWsUrl } from "../config";
import { buildFire, buildPass } from "./fire";
import { angleDiff, bearingDeg, toMeters } from "./geo";
import { MockTransport, WsTransport, getPlayerId, type ConnState, type Transport } from "./net";
import type {
  ClientMessage,
  Fix,
  GameEvent,
  LatLng,
  LobbyStateMessage,
  Mate,
  MatchStat,
  Phase,
  RevealCircle,
} from "./types";
import { buzz, sfx } from "../audio";

export { GPS_MAX_AGE_MS };

// ---------- shared state (signals: any component reading .value re-renders) ----------
export interface LockState {
  locked: boolean;
  head: boolean;
  conf: number;
  distM: number | null;
  boxFrac: number;
  box: { x: number; y: number; w: number; h: number } | null;
  at: number; // performance.now() when the frame behind this lock was captured
}
export const NO_LOCK: LockState = {
  locked: false,
  head: false,
  conf: 0,
  distM: null,
  boxFrac: 0,
  box: null,
  at: 0,
};

export const phase = signal<"gate" | "play">("gate");
export const demo = signal(false);
export const detStatus = signal<"loading" | "ready" | "error" | "demo">("loading");
export const detMode = signal<"worker" | "main" | "demo" | "-">("-");
export const lock = signal<LockState>(NO_LOCK);
export const scoped = signal(false);
export const scopeT = signal(0);

export const hp = signal<number>(PLAYER.maxHp);
export const alive = computed(() => hp.value > 0);
export interface Gun {
  id: WeaponId;
  mag: number;
  reserve: number;
}
export const guns = signal<Gun[]>(
  SLOTS.map((id) => ({ id, mag: WEAPONS[id].mag, reserve: reserveFor("finder", id) })),
);
export const slot = signal(0);
export const gun = computed(() => guns.value[slot.value]);
export const reload = signal<{ until: number; total: number } | null>(null);
export const switching = signal(false);
export const kits = signal<number>(PLAYER.kits);
export const healing = signal(false);

export const role = signal<RoleKey>("finder");
export const kills = signal(0);
export const teamScore = signal({ us: 0, them: 0 });
export const team = signal<Mate[]>([]);
export const reveals = signal<RevealCircle[]>([]);

export const gps = signal<Fix | null>(null);
export const origin = signal<LatLng>({ lat: 26.2735, lng: 73.009 }); // placeholder until the first GPS fix
export const heading = signal(0);
export const headingOffset = signal(0); // set by the compass calibration screen (point at a landmark)
export const speed = signal(0);
export const traveled = signal(0);
export const safetyBlocked = computed(() => speed.value > PLAYER.fireLockMps);
// Contract: the scope is also disabled while moving (safety.scopeDisabledAboveMps).
effect(() => {
  if (speed.value > PLAYER.scopeLockMps) scoped.value = false;
});
export function toggleScope() {
  if (!scoped.value && speed.value > PLAYER.scopeLockMps)
    return say("Stop moving to use the scope");
  if (!scoped.value && reload.value) return;
  scoped.value = !scoped.value;
}

// UI event signals (each carries an id so animations restart)
export const flashN = signal(0);
export const weaponReload = signal<{ id: number; ms: number } | null>(null);
export const toast = signal<{ id: number; text: string } | null>(null);
export const hitMarker = signal<{ id: number; kill: boolean; dmg: number; head: boolean } | null>(
  null,
);
export const damage = signal<{ id: number; bearing: number; dmg: number; from: string } | null>(
  null,
);
export const picker = signal(false);
export const spotted = signal(false); // a person is in view but not under the crosshair (reticle state)
export const lastFeed = signal<{ text: string; at: number } | null>(null);
/** Client-side estimate for the reveal countdown: base = hunt start or last REVEAL as received. Server gives no reveal timer (question to C). */
export const revealBase = signal<number | null>(null);
export const conn = signal<ConnState>("idle");
export const myId = getPlayerId();
export const eliminated = signal<{
  killerName: string | null;
  reason: string;
  respawnAt: number | null;
} | null>(null);
export const lobby = signal<LobbyStateMessage | null>(null);
export const phaseInfo = signal<{ phase: Phase; endsAt: number | null } | null>(null);
export const matchEnd = signal<{ winner: string; reason: string; stats: MatchStat[] } | null>(null);
export const items = signal({ health_kit: 0, ammo_pack: 0 });
export const posRateMs = signal<number>(POS_IDLE_MS);
export const gpsAt = signal(0); // Date.now() of the last accepted GPS fix
/** Real matches need a recent fix (C: acc <= 40 m, maxGpsAgeMs from balance.json). Mock GPS is dev-only. */
export const hasGpsFix = () =>
  !!gps.value && gps.value.acc <= 40 && Date.now() - gpsAt.value <= GPS_MAX_AGE_MS;

// ---------- helpers ----------
let uid = 0;
let toastTimer = 0;
export function say(text: string) {
  toast.value = { id: ++uid, text };
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (toast.value = null), 2200);
}
let reloadSeq = 0;
let itemSeq = 0;
const setGun = (i: number, f: (g: Gun) => Gun) =>
  (guns.value = guns.value.map((g, k) => (k === i ? f(g) : g)));

// ---------- transport ----------
let transport: Transport | null = null;
let hasServerScore = false;
let reschedulePos: (() => void) | null = null;
let clockOffsetMs = 0;
let hasClockOffset = false;
let serverSawReloading = false;

/** Estimated server epoch ms using PONG clock sync when available. */
export function serverNow(fallbackMs = Date.now()): number {
  return hasClockOffset ? Date.now() + clockOffsetMs : fallbackMs;
}

function sendClientStatus() {
  if (detStatus.value !== "ready" && detStatus.value !== "error") return;
  transport?.send({
    t: "CLIENT_STATUS",
    ai: detStatus.value === "error" ? "offline" : "online",
    ...(typeof document !== "undefined" ? { hidden: document.visibilityState !== "visible" } : {}),
  });
}

/**
 * Offline mock by default. `?room=CODE` talks to the real Worker over the pv=1 protocol (v0.3).
 */
export function connect(name: string) {
  hasServerScore = false;
  clockOffsetMs = 0;
  hasClockOffset = false;
  serverSawReloading = false;
  const room = new URLSearchParams(location.search).get("room");
  transport = room
    ? new WsTransport(roomWsUrl(room), room.toUpperCase(), name, {
        onState: (s) => (conn.value = s),
        onJoin: () => sendClientStatus(),
        onPong: (_rtt, offset) => {
          clockOffsetMs = offset;
          hasClockOffset = true;
        },
      })
    : new MockTransport({
        origin: () => origin.value,
        hp: () => hp.value,
        weapon: () => gun.value.id,
        loadout: () => ({
          slot: (slot.value + 1) as 1 | 2,
          guns: guns.value,
          reloading: !!reload.value,
        }),
        myId,
      });
  transport.onGame(applyGame);
  transport.start();
  let posTimer = 0;
  const schedulePos = () => {
    clearTimeout(posTimer);
    posTimer = window.setTimeout(() => {
      const g = gps.value;
      if (g)
        transport?.send({
          t: "POS",
          lat: g.lat,
          lng: g.lng,
          acc: g.acc,
          heading: Math.round(heading.value),
          spd: Math.round(speed.value * 10) / 10,
          ts: Date.now(),
        });
      schedulePos();
    }, posRateMs.value);
  };
  reschedulePos = schedulePos;
  schedulePos();
  effect(() => {
    if (detStatus.value === "ready" || detStatus.value === "error") sendClientStatus();
  });
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", () => {
      transport?.send({ t: "CLIENT_STATUS", hidden: document.visibilityState !== "visible" });
    });
  }
  window.setInterval(() => {
    // drop old reveal ghosts
    const now = Date.now();
    if (reveals.value.some((r) => now > r.expiresAt + REVEAL.ghostMs))
      reveals.value = reveals.value.filter((r) => now <= r.expiresAt + REVEAL.ghostMs);
  }, 5000);
}

const teamIds = () => new Set([myId, ...team.value.map((t) => t.id)]);
export function applyGame(m: GameEvent) {
  switch (m.t) {
    case "LOBBY_STATE":
      lobby.value = m;
      break;
    case "PHASE":
      if (m.phase === "HUNT" && phaseInfo.value?.phase !== "HUNT") revealBase.value = Date.now();
      phaseInfo.value = { phase: m.phase, endsAt: m.endsAt };
      break;
    case "HIT_RESULT":
      if (m.outcome === "hit") {
        hitMarker.value = { id: ++uid, kill: m.kill, dmg: m.dmg, head: m.head };
        if (m.kill) sfx.kill();
        else sfx.hit();
        buzz(m.kill ? [30, 40, 60] : 20);
      } else if (m.outcome === "rejected")
        say(m.reason ? `Shot rejected: ${m.reason}` : "Shot rejected");
      break;
    case "DAMAGE":
      hp.value = m.hp;
      cancelHeal();
      damage.value = { id: ++uid, bearing: m.shooterBearing, dmg: m.dmg, from: m.shooterName };
      sfx.damage();
      buzz([60, 40, 90]);
      break;
    case "STATE": {
      // the server is authoritative for HP, both weapons, items, score and the swap window
      hp.value = m.hp;
      items.value = m.items;
      kits.value = m.items.health_kit;
      const prevRate = posRateMs.value;
      posRateMs.value = m.posRateMs;
      if (m.posRateMs !== prevRate) reschedulePos?.();
      if (m.role) role.value = m.role;
      if (m.score) {
        hasServerScore = true;
        kills.value = m.score.kills;
        if (m.score.teamKills && m.team) {
          const us = m.score.teamKills[m.team] ?? 0;
          const them = Object.entries(m.score.teamKills).reduce(
            (sum, [k, v]) => (k === m.team ? sum : sum + v),
            0,
          );
          teamScore.value = { us, them };
        }
      }
      team.value = m.teammates;
      const next = [...guns.value];
      next[m.weapon.slot - 1] = { id: m.weapon.id, mag: m.weapon.mag, reserve: m.weapon.reserve };
      next[m.weapon.slot === 1 ? 1 : 0] = {
        id: m.other.id,
        mag: m.other.mag,
        reserve: m.other.reserve,
      };
      guns.value = next;
      slot.value = m.weapon.slot - 1;
      const swapLeft = m.weapon.swapUntil - m.serverTs;
      if (swapLeft > 0) {
        switching.value = true;
        window.setTimeout(() => (switching.value = false), swapLeft);
      }
      const srvNow = serverNow(m.serverTs);
      if (m.weapon.reloading) {
        serverSawReloading = true;
        const w = WEAPONS[m.weapon.id];
        const rawMs = m.weapon.reloadEndsAt != null ? m.weapon.reloadEndsAt - srvNow : w.reloadMs;
        if (rawMs > 0) {
          const ms = Math.round(rawMs);
          if (!reload.value) {
            scoped.value = false;
            reload.value = { until: Date.now() + ms, total: Math.max(w.reloadMs, ms) };
            weaponReload.value = { id: ++uid, ms };
            clearTimeout(reloadTimer);
            reloadTimer = setTimeout(() => {
              reload.value = null;
              weaponReload.value = null;
            }, ms);
          } else if (m.weapon.reloadEndsAt != null) {
            reload.value = { until: Date.now() + ms, total: Math.max(reload.value.total, ms) };
          }
        }
      } else if (reload.value && serverSawReloading) {
        cancelReload();
      }
      break;
    }
    case "REVEAL":
      reveals.value = [...reveals.value.filter((r) => Date.now() < r.ghostUntil), ...m.circles];
      if (m.circles.some((c) => c.kind === "hider_ping")) {
        say("Reveal: hiders spotted");
        revealBase.value = Date.now();
      }
      buzz(40);
      break;
    case "KILL_FEED": {
      // real matches send authoritative STATE.score; demo derives scores from the feed
      if (!hasServerScore) {
        const mine = teamIds();
        if (m.killerId === myId) kills.value++;
        if (m.killerId && mine.has(m.killerId))
          teamScore.value = { ...teamScore.value, us: teamScore.value.us + 1 };
        else teamScore.value = { ...teamScore.value, them: teamScore.value.them + 1 };
      }
      lastFeed.value = { text: `${m.killerName ?? "Someone"} > ${m.victimName}`, at: Date.now() };
      break;
    }
    case "ELIMINATED":
      if (m.victimId === myId) {
        hp.value = 0;
        scoped.value = false;
        cancelReload();
        cancelHeal();
        eliminated.value = { killerName: m.killerName, reason: m.reason, respawnAt: m.respawnAt };
      }
      break;
    case "ITEM_RECEIVED":
      if (m.item === "health_kit") kits.value = Math.min(PLAYER.kits, kits.value + 1);
      sfx.heal();
      say(`${m.item === "health_kit" ? "Medkit" : "Ammo pack"} from ${m.fromName}`);
      break;
    case "ZONE_WARN":
      say(m.zoneType === "shrink" ? "Move inside the circle" : "Leave this zone now");
      buzz([80, 60, 80]);
      break;
    case "MATCH_END":
      matchEnd.value = { winner: m.winner, reason: m.reason, stats: m.stats };
      break;
  }
}

// ---------- player actions ----------
let seq = 0;
let lastFireAt = 0;

export function fire() {
  const g = gun.value,
    w = WEAPONS[g.id],
    t = Date.now();
  if (!alive.value || reload.value || switching.value) return;
  if (t - lastFireAt < w.intervalMs) return;
  if (safetyBlocked.value) return say("Stop moving to aim");
  if (g.mag <= 0) {
    sfx.empty();
    return say("Empty. Reload.");
  }
  const f = hasGpsFix()
    ? gps.value
    : import.meta.env.DEV && demo.value
      ? { ...origin.value, acc: 5 }
      : null; // mock GPS: dev only
  if (!f) return say(gps.value ? "GPS stale" : "Waiting for GPS fix");
  // Rules v0.2: FIRE is always enabled. No lock (or a stale one) = hasTarget:false and the server counts a miss.
  const L = lock.value;
  const ageMs = Math.round(performance.now() - L.at);
  const useLock = L.locked && ageMs <= LOCK.maxAgeMs;
  lastFireAt = t;
  setGun(slot.value, (x) => ({ ...x, mag: x.mag - 1 }));
  flashN.value++;
  sfx.fire();
  buzz(25);
  transport?.send(
    buildFire({
      seq: ++seq,
      ts: t,
      lock: useLock ? L : null,
      ageMs,
      heading: heading.value,
      pos: { lat: f.lat, lng: f.lng, acc: f.acc, spd: speed.value },
      ai: detStatus.value === "error" ? "offline" : "online",
    }) as ClientMessage,
  );
}

let reloadTimer: ReturnType<typeof setTimeout> | undefined;
export function cancelReload() {
  clearTimeout(reloadTimer);
  reloadTimer = undefined;
  reload.value = null;
  weaponReload.value = null;
  serverSawReloading = false;
}
export function startReload() {
  const g = gun.value,
    w = WEAPONS[g.id];
  if (reload.value || !alive.value || g.mag >= w.mag) return;
  if (g.reserve <= 0) return say("No spare ammo");
  const i = slot.value;
  scoped.value = false;
  serverSawReloading = false;
  reload.value = { until: Date.now() + w.reloadMs, total: w.reloadMs };
  weaponReload.value = { id: ++uid, ms: w.reloadMs };
  transport?.send({ t: "RELOAD", seq: ++reloadSeq, ts: Date.now() });
  sfx.reload();
  clearTimeout(reloadTimer);
  reloadTimer = setTimeout(() => {
    setGun(i, (x) => {
      const take = Math.min(w.mag - x.mag, x.reserve);
      return { ...x, mag: x.mag + take, reserve: x.reserve - take };
    });
    reload.value = null;
    weaponReload.value = null;
  }, w.reloadMs);
}

let swapSeq = 0;
/** One button, one tap: Rifle <-> Sidearm (R-40a). FIRE is ignored during the swap; an unfinished reload is cancelled. */
export function swapWeapon() {
  if (switching.value || !alive.value) return;
  if (PLAYER.swapCancelsReload) cancelReload();
  slot.value = (slot.value + 1) % SLOTS.length;
  switching.value = true;
  sfx.switch();
  window.setTimeout(() => (switching.value = false), PLAYER.switchMs);
  transport?.send({ t: "SWAP_WEAPON", seq: ++swapSeq, ts: Date.now(), to: SLOTS[slot.value] });
}

let healTimer = 0;
export function cancelHeal() {
  clearInterval(healTimer);
  healing.value = false;
}
export function useMedkit() {
  if (!alive.value || healing.value) return;
  if (kits.value <= 0) return say("No medkits left");
  if (hp.value >= PLAYER.maxHp) return say("Health is full");
  healing.value = true;
  sfx.heal();
  transport?.send({ t: "USE_ITEM", seq: ++itemSeq, item: "health_kit" });
  const steps = 6;
  let n = 0;
  healTimer = window.setInterval(() => {
    hp.value = Math.min(PLAYER.maxHp, hp.value + PLAYER.healAmount / steps);
    if (++n >= steps) {
      clearInterval(healTimer);
      healing.value = false;
      kits.value--;
      hp.value = Math.round(hp.value);
    }
  }, PLAYER.healMs / steps);
}

const meNow = () => toMeters(gps.value ?? origin.value, origin.value);
const mateRel = (m: Mate) => {
  const me = meNow(),
    p = toMeters(m, origin.value);
  return { dx: p.x - me.x, dy: p.y - me.y };
};
export function mateDistance(m: Mate) {
  const r = mateRel(m);
  return Math.hypot(r.dx, r.dy);
}

/** Pick the teammate the player is facing: bearing within 30 degrees and inside pass range. */
function resolveMate(): { mate: Mate; score: number } | null {
  let best: { mate: Mate; score: number } | null = null,
    bestDiff = 30;
  for (const m of team.value) {
    const r = mateRel(m),
      diff = angleDiff(bearingDeg(r.dx, r.dy), heading.value);
    if (diff < bestDiff && Math.hypot(r.dx, r.dy) <= PLAYER.passRangeM) {
      best = { mate: m, score: 1 - diff / 30 };
      bestDiff = diff;
    }
  }
  return best;
}
/** The teammate under the crosshair (needs a lock and a bearing match): reticle turns cyan, item pass is enabled. */
export function aimedTeammate(): Mate | null {
  return lock.value.locked ? (resolveMate()?.mate ?? null) : null;
}
let lastPassAt = 0;
let passSeq = 0;
export function passTo(m: Mate, score = 0, method: "bearing+color" | "manual" = "manual") {
  if (kits.value <= 0) return say("No medkits to give");
  if (Date.now() - lastPassAt < PLAYER.passCooldownMs)
    return say("Wait a moment before passing again");
  lastPassAt = Date.now();
  kits.value--;
  picker.value = false;
  transport?.send(buildPass({ seq: ++passSeq, toPlayerId: m.id, score, method }));
  sfx.heal();
  say(`Medkit sent to ${m.name}`);
}
/** Swipe up on Medic: needs a lock on a person and one teammate in the aim direction. Armband colour is not read yet. */
export function passMedkit() {
  if (kits.value <= 0) return say("No medkits to give");
  const hit = lock.value.locked ? resolveMate() : null;
  if (hit) passTo(hit.mate, hit.score, "bearing+color");
  else {
    picker.value = true;
    say("Could not tell who. Pick a teammate.");
  } // manual fallback list
}

export function respawn() {
  // demo only: the server decides respawns in real matches
  hp.value = PLAYER.maxHp;
  kits.value = PLAYER.kits;
  guns.value = SLOTS.map((id) => ({
    id,
    mag: WEAPONS[id].mag,
    reserve: reserveFor(role.value, id),
  }));
  scoped.value = false;
  cancelReload();
  cancelHeal();
  eliminated.value = null;
}
