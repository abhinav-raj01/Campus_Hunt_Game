import {
  ClientMessageSchema,
  CLOSE_CODES,
  PROTOCOL_VERSION,
  parseServerMessage,
  type ClientMessage,
  type ErrorMessage,
  type JoinOkMessage,
  type StateMessage,
} from "@campus/shared";
import { PING_MS, REVEAL, WEAPONS, falloff, type WeaponId } from "./balance";
import { fromMeters } from "./geo";
import type { GameEvent, LatLng, Mate } from "./types";

export type ConnState = "idle" | "connecting" | "open" | "reconnecting" | "closed";

/** What the game state needs from any transport (real server or offline mock). */
export interface Transport {
  start(): void;
  stop(): void;
  send(m: ClientMessage): void;
  onGame(cb: (e: GameEvent) => void): void;
}

export interface WsHandlers {
  onState?(s: ConnState, detail?: string): void;
  onJoin?(m: JoinOkMessage): void;
  onError?(m: ErrorMessage): void;
  onPong?(rttMs: number, clockOffsetMs: number): void;
  onEcho?(data: string, serverTs: number): void;
  onRaw?(dir: "in" | "out", text: string): void;
}

const BACKOFF_MS = [1000, 2000, 4000, 8000]; // 03-protocol.md section 5

const idKey = "campus.playerId";
export function getPlayerId(): string {
  if (typeof localStorage === "undefined") return crypto.randomUUID(); // tests / SSR
  let id = localStorage.getItem(idKey);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(idKey, id);
  }
  return id;
}

/**
 * Real server: pv=1 handshake (HELLO -> JOIN_OK), PING/PONG every 10 s, reconnect with the saved token
 * after 1, 2, 4, 8 s. Every incoming frame is validated with parseServerMessage; every outgoing one with
 * ClientMessageSchema.
 */
export class WsTransport implements Transport {
  private ws?: WebSocket;
  private retry = 0;
  private stopped = false;
  private pingTimer = 0;
  private pingId = 0;
  private retryTimer = 0;
  private token: string | null;
  private readonly tokenKey: string;

  constructor(
    private url: string,
    private roomCode: string,
    private name: string,
    private h: WsHandlers = {},
  ) {
    this.tokenKey = `campus.token.${roomCode}`;
    this.token = sessionStorage.getItem(this.tokenKey);
  }
  private gameCb: (e: GameEvent) => void = () => {};
  onGame(cb: (e: GameEvent) => void) {
    this.gameCb = cb;
  }

  start() {
    this.stopped = false;
    this.connect();
  }
  stop() {
    this.stopped = true;
    clearTimeout(this.retryTimer);
    clearInterval(this.pingTimer);
    this.ws?.close(1000);
  }

  send(m: ClientMessage) {
    const ok = ClientMessageSchema.safeParse(m);
    if (!ok.success) {
      console.error("Refusing to send an invalid message", m, ok.error.issues);
      return;
    }
    if (this.ws?.readyState !== WebSocket.OPEN) return;
    const text = JSON.stringify(ok.data);
    this.h.onRaw?.("out", text);
    this.ws.send(text);
  }

  private connect() {
    this.h.onState?.(this.retry === 0 ? "connecting" : "reconnecting");
    const ws = (this.ws = new WebSocket(this.url));
    ws.onopen = () =>
      this.send({
        t: "HELLO",
        pv: PROTOCOL_VERSION,
        playerId: getPlayerId(),
        name: this.name,
        token: this.token,
        clientTs: Date.now(),
      });
    ws.onmessage = (e) => {
      const text = String(e.data);
      this.h.onRaw?.("in", text);
      let raw: unknown;
      try {
        raw = JSON.parse(text);
      } catch {
        return;
      }
      const r = parseServerMessage(raw);
      if (!r.success) {
        console.warn("Ignored a server message that failed validation", raw);
        return;
      }
      const m = r.data;
      switch (m.t) {
        case "JOIN_OK":
          this.token = m.token;
          sessionStorage.setItem(this.tokenKey, m.token);
          this.retry = 0;
          clearInterval(this.pingTimer);
          this.pingTimer = window.setInterval(() => this.ping(), PING_MS);
          this.ping();
          this.h.onState?.("open");
          this.h.onJoin?.(m);
          break;
        case "ERROR":
          this.h.onError?.(m);
          break;
        case "PONG": {
          const now = Date.now(),
            rtt = now - m.clientTs;
          this.h.onPong?.(rtt, m.serverTs - (m.clientTs + rtt / 2));
          break;
        }
        case "ECHO":
          this.h.onEcho?.(m.data, m.serverTs);
          break;
        case "LOBBY_STATE":
        case "PHASE":
        case "STATE":
        case "REVEAL":
        case "HIT_RESULT":
        case "DAMAGE":
        case "KILL_FEED":
        case "ELIMINATED":
        case "ITEM_RECEIVED":
        case "ZONE_WARN":
        case "MATCH_END":
          this.gameCb(m);
          break;
      }
    };
    ws.onclose = (ev) => {
      clearInterval(this.pingTimer);
      if (this.stopped) return this.h.onState?.("closed");
      const fatal: number[] = [
        CLOSE_CODES.BAD_VERSION,
        CLOSE_CODES.ROOM_NOT_FOUND,
        CLOSE_CODES.ROOM_FULL,
        CLOSE_CODES.KICKED,
      ];
      if (fatal.includes(ev.code)) return this.h.onState?.("closed", `closed ${ev.code}`);
      if (ev.code === CLOSE_CODES.BAD_MESSAGE && this.token) {
        // saved token rejected: forget it and try once fresh
        this.token = null;
        sessionStorage.removeItem(this.tokenKey);
      }
      const wait = BACKOFF_MS[Math.min(this.retry, BACKOFF_MS.length - 1)]!;
      this.retry++;
      this.h.onState?.("reconnecting", `retry in ${wait / 1000}s (code ${ev.code})`);
      this.retryTimer = window.setTimeout(() => this.connect(), wait);
    };
  }
  private ping() {
    this.send({ t: "PING", id: ++this.pingId, clientTs: Date.now() });
  }
}

interface MockGun {
  id: WeaponId;
  mag: number;
  reserve: number;
}
interface MockCtx {
  origin: () => LatLng;
  hp: () => number;
  weapon: () => WeaponId;
  loadout: () => { slot: 1 | 2; guns: MockGun[]; reloading: boolean };
  myId: string;
}

/** Builds a STATE exactly as the Worker would (StateMessageSchema). Exported so a test can validate it. */
export function mockState(o: {
  hp: number;
  slot: 1 | 2;
  guns: MockGun[];
  reloading: boolean;
  teammates: Mate[];
  now: number;
}): StateMessage {
  const a = o.guns[o.slot - 1]!,
    b = o.guns[o.slot === 1 ? 1 : 0]!;
  return {
    t: "STATE",
    hp: Math.max(0, Math.min(100, Math.round(o.hp))),
    alive: o.hp > 0,
    weapon: {
      slot: o.slot,
      id: a.id,
      mag: a.mag,
      reserve: a.reserve,
      reloading: o.reloading,
      swapUntil: 0,
    },
    other: { id: b.id, mag: b.mag, reserve: b.reserve },
    items: { health_kit: 2, ammo_pack: 0 },
    posRateMs: 3000,
    zoneFlags: { currentZoneType: "battle", inGrace: false, graceEndsAt: null },
    role: "finder",
    team: "finder",
    teammates: o.teammates,
    serverTs: o.now,
  };
}

/** Offline stand-in for the missing combat server (events shaped like C's planned messages). */
export class MockTransport implements Transport {
  private cb: (e: GameEvent) => void = () => {};
  private timers: number[] = [];
  private enemyHp = 60;
  private enemyId = "8d4f0c2e-6b1a-4c55-8d7e-1a2b3c4d5f01";
  private kills = 0;
  private mates = [
    { id: "8d4f0c2e-6b1a-4c55-8d7e-1a2b3c4d5e01", name: "Meera", hp: 100, x: 3, y: 12 },
    { id: "8d4f0c2e-6b1a-4c55-8d7e-1a2b3c4d5e02", name: "Kabir", hp: 100, x: -14, y: 8 },
    { id: "8d4f0c2e-6b1a-4c55-8d7e-1a2b3c4d5e03", name: "Isha", hp: 100, x: 18, y: -6 },
  ];
  constructor(private ctx: MockCtx) {}
  onGame(cb: (e: GameEvent) => void) {
    this.cb = cb;
  }
  private rnd = (a: number, b: number) => a + Math.random() * (b - a);

  start() {
    const every = (ms: number, f: () => void) => this.timers.push(window.setInterval(f, ms));
    const later = (ms: number, f: () => void) => this.timers.push(window.setTimeout(f, ms));
    const pushState = () => {
      const o = this.ctx.origin();
      const teammates: Mate[] = this.mates.map((m) => ({
        id: m.id,
        name: m.name,
        hp: Math.round(m.hp),
        alive: m.hp > 0,
        ...fromMeters(o, m.x, m.y),
      }));
      const l = this.ctx.loadout();
      this.cb(
        mockState({
          hp: this.ctx.hp(),
          slot: l.slot,
          guns: l.guns,
          reloading: l.reloading,
          teammates,
          now: Date.now(),
        }),
      );
    };
    this.cb({ t: "PHASE", phase: "HUNT", endsAt: Date.now() + 20 * 60_000, serverTs: Date.now() });
    pushState();
    every(1000, () => {
      for (const m of this.mates) {
        m.x = Math.max(-25, Math.min(25, m.x + this.rnd(-1.2, 1.2)));
        m.y = Math.max(-25, Math.min(25, m.y + this.rnd(-1.2, 1.2)));
        if (Math.random() < 0.05) m.hp = Math.max(10, m.hp - 15);
      }
      pushState();
    });
    const hurt = () => {
      // incoming damage so the hit feedback can be seen without a second player
      const hp = Math.max(0, this.ctx.hp() - 20),
        from = Math.random() < 0.5 ? "Arjun" : "Dev";
      this.cb({
        t: "DAMAGE",
        dmg: 20,
        hp,
        shooterBearing: Math.round(this.rnd(0, 360)),
        shooterName: from,
      });
      if (hp <= 0)
        this.cb({
          t: "ELIMINATED",
          victimId: this.ctx.myId,
          killerName: from,
          reason: "SHOT",
          respawnAt: null,
        });
      later(this.rnd(14000, 24000), hurt);
    };
    later(9000, hurt);
    const reveal = () => {
      const o = this.ctx.origin(),
        now = Date.now();
      const circles = [1, 2].map((i) => ({
        id: `h${now}${i}`,
        kind: "hider_ping" as const,
        radiusM: REVEAL.radiusM,
        expiresAt: now + REVEAL.visibleMs,
        ghostUntil: now + REVEAL.visibleMs + REVEAL.ghostMs,
        ...fromMeters(o, this.rnd(-45, 45), this.rnd(-45, 45)),
      }));
      this.cb({ t: "REVEAL", circles, serverTs: now });
    };
    later(5000, reveal);
    every(25_000, reveal);
  }
  stop() {
    this.timers.forEach((t) => {
      clearInterval(t);
      clearTimeout(t);
    });
    this.timers = [];
  }

  send(m: ClientMessage) {
    if ((m as { t: string }).t !== "FIRE") return;
    const f = m as Extract<ClientMessage, { t: "FIRE" }>;
    const w = WEAPONS[this.ctx.weapon()];
    window.setTimeout(
      () => {
        if (!f.claim.hasTarget)
          return this.cb({
            t: "HIT_RESULT",
            seq: f.seq,
            outcome: "miss",
            mode: "ai",
            dmg: 0,
            head: false,
            kill: false,
          });
        const d = f.claim.estDistM ?? 10;
        if (d > w.range + 8)
          return this.cb({
            t: "HIT_RESULT",
            seq: f.seq,
            outcome: "rejected",
            mode: "ai",
            reason: "Out of range",
            dmg: 0,
            head: false,
            kill: false,
          });
        const dmg = Math.round((f.claim.head ? w.headDmg : w.dmg) * falloff(d, w.range));
        this.enemyHp -= dmg;
        const kill = this.enemyHp <= 0;
        if (kill) {
          this.enemyHp = 60;
          this.kills++;
          this.cb({
            t: "KILL_FEED",
            victimId: this.enemyId,
            victimName: "Hider",
            killerId: this.ctx.myId,
            killerName: "You",
            weapon: w.id,
            head: f.claim.head,
            ts: Date.now(),
          });
        }
        this.cb({
          t: "HIT_RESULT",
          seq: f.seq,
          outcome: "hit",
          mode: "ai",
          dmg,
          head: f.claim.head,
          kill,
          targetId: this.enemyId,
        });
      },
      120 + Math.random() * 120,
    ); // pretend network latency
  }
}
