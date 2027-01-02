import { DurableObject } from "cloudflare:workers";
import {
  BALANCE,
  CLOSE_CODES,
  ECHO_ROOM_CODE,
  PROTOCOL_VERSION,
  closeCodeForError,
  distanceM,
  findZoneTypeAt,
  haversineDistanceM,
  parseClientMessage,
  randomOffsetWithinRadius,
  toLocalMeters,
  validateRoomConfigRanges,
  type ActiveMatchPhase,
  type CloseErrorCode,
  type ErrorCode,
  type FireMessage,
  type HostPlayerAlert,
  type LatLng,
  type LobbyPlayerView,
  type MatchPhase,
  type PassItemMessage,
  type PickupMessage,
  type PlayerRole,
  type PlayerStatus,
  type PlayerTeam,
  type Pos,
  type ProtocolZoneType,
  type ReloadMessage,
  type RevealCircle,
  type RoomConfig,
  type ServerMessage,
  type SpectatePlayer,
  type SwapWeaponMessage,
  type UseItemMessage,
  type WeaponKey,
} from "@campus/shared";
import { resolveFire, type CombatPlayerSnapshot } from "./combat.js";
import type { Env } from "./env.js";
import { staticMapLoader, type LoadedMap } from "./mapLoader.js";
import { persistMatchSummary, type MatchEventRecord } from "./supabase.js";

interface WeaponSlotState {
  mag: number;
  reserve: number;
}

interface PlayerState {
  playerId: string;
  name: string;
  token: string;
  isHost: boolean;
  connected: boolean;
  disconnectedAtMs: number | null;
  status: PlayerStatus;
  ready: boolean;
  rulesAck: boolean;
  aiOffline: boolean;
  hidden: boolean;
  gpsLost: boolean;
  antiCheatFlag: string | null;
  role: PlayerRole;
  team: PlayerTeam;
  hp: number;
  alive: boolean;
  activeSlot: 1 | 2;
  weapons: Record<WeaponKey, WeaponSlotState>;
  reloading: boolean;
  reloadEndsAtMs: number | null;
  reloadSlot: WeaponKey | null;
  swapUntil: number;
  lastFireAtMs: number | null;
  recentShotTsMs?: number[];
  lastFireSeq: number;
  spawnProtectedUntilMs: number;
  respawnAtMs: number | null;
  healingEndsAtMs: number | null;
  lastPassAtMs: number | null;
  items: { health_kit: number; ammo_pack: number };
  pos: Pos | null;
  heading: number;
  lastPosClientTs: number | null;
  lastPosServerTs: number | null;
  prevPos: Pos | null;
  prevPosServerTs: number | null;
  posRateMs: number;
  zoneType: ProtocolZoneType | null;
  zoneGraceType: "restricted" | "start" | null;
  zoneGraceEndsAt: number | null;
  kills: number;
  deaths: number;
  shots: number;
  hits: number;
  damage: number;
  lastKillAtMs: number | null;
  eliminatedAtMs: number | null;
  lastSeenMs: number;
}

interface SocketAttachment {
  playerId: string | null;
  joined: boolean;
  closing: boolean;
  msgWindowStartMs: number;
  msgCount: number;
}

type RoomMode = "echo" | "match";

interface ShrinkState {
  centerLat: number;
  centerLng: number;
  radiusM: number;
  nextShrinkAt: number;
  warned: boolean;
}

interface LootNodeState {
  id: string;
  item: "health_kit" | "ammo_pack";
  lat: number;
  lng: number;
  availableAtMs: number;
}

interface MatchSnapshot {
  initialized: boolean;
  roomCode: string;
  roomMode: RoomMode;
  createdAtMs: number;
  expiresAtMs: number | null;
  config: RoomConfig | null;
  phase: MatchPhase;
  pausedFrom: ActiveMatchPhase | null;
  pausedAtMs: number | null;
  pausedBy?: string | null;
  pauseReason?: string | null;
  phaseStartedAtMs: number | null;
  phaseEndsAtMs: number | null;
  matchStartedAtMs: number | null;
  huntStartedAtMs: number | null;
  nextRevealAtMs: number | null;
  revealSeq: number;
  shrink: ShrinkState | null;
  players: PlayerState[];
  lootNodes?: LootNodeState[];
  matchEvents?: MatchEventRecord[];
}

function defaultMatchConfig(): RoomConfig {
  return {
    mode: "hide_seek",
    scope: "classic",
    mapId: "pilot-v0",
    findersCount: BALANCE.match.hideSeekDefaultFinders,
    durationSec: BALANCE.match.huntSec,
    hideSec: BALANCE.match.hideSec,
    huntSec: BALANCE.match.huntSec,
    revealEverySec: BALANCE.reveal.everySec,
    hiderSeesFinders: BALANCE.reveal.hiderRadar,
    allowManualAim: BALANCE.fallback.enabled,
    testMatch: false,
  };
}

function makeEmptyPlayer(
  playerId: string,
  name: string,
  token: string,
  isHost: boolean,
  now: number,
): PlayerState {
  return {
    playerId,
    name,
    token,
    isHost,
    connected: true,
    disconnectedAtMs: null,
    status: "ACTIVE",
    ready: false,
    rulesAck: false,
    aiOffline: false,
    hidden: false,
    gpsLost: false,
    antiCheatFlag: null,
    role: "hider",
    team: "hider",
    hp: BALANCE.roles.hider.hp,
    alive: true,
    activeSlot: 1,
    weapons: {
      rifle: {
        mag: BALANCE.weapons.rifle.magSize,
        reserve: BALANCE.roles.hider.reserveAmmo.rifle,
      },
      sidearm: {
        mag: BALANCE.weapons.sidearm.magSize,
        reserve: BALANCE.roles.hider.reserveAmmo.sidearm,
      },
    },
    reloading: false,
    reloadEndsAtMs: null,
    reloadSlot: null,
    swapUntil: 0,
    lastFireAtMs: null,
    recentShotTsMs: [],
    lastFireSeq: -1,
    spawnProtectedUntilMs: 0,
    respawnAtMs: null,
    healingEndsAtMs: null,
    lastPassAtMs: null,
    items: { health_kit: 0, ammo_pack: 0 },
    pos: null,
    heading: 0,
    lastPosClientTs: null,
    lastPosServerTs: null,
    prevPos: null,
    prevPosServerTs: null,
    posRateMs: BALANCE.network.posRateIdleMs,
    zoneType: null,
    zoneGraceType: null,
    zoneGraceEndsAt: null,
    kills: 0,
    deaths: 0,
    shots: 0,
    hits: 0,
    damage: 0,
    lastKillAtMs: null,
    eliminatedAtMs: null,
    lastSeenMs: now,
  };
}

export class MatchRoom extends DurableObject<Env> {
  private initialized = false;
  private roomCode = "";
  private roomMode: RoomMode = "match";
  private createdAtMs = 0;
  private expiresAtMs: number | null = null;
  private config: RoomConfig | null = null;
  private phase: MatchPhase = "LOBBY";
  private pausedFrom: ActiveMatchPhase | null = null;
  private pausedAtMs: number | null = null;
  private pausedBy: string | null = null;
  private pauseReason: string | null = null;
  private phaseStartedAtMs: number | null = null;
  private phaseEndsAtMs: number | null = null;
  private matchStartedAtMs: number | null = null;
  private huntStartedAtMs: number | null = null;
  private nextRevealAtMs: number | null = null;
  private revealSeq = 0;
  private shrink: ShrinkState | null = null;
  private players = new Map<string, PlayerState>();
  private lootNodes = new Map<string, LootNodeState>();
  private matchEvents: MatchEventRecord[] = [];
  private tickCount = 0;
  private loadedMap: LoadedMap | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    void ctx.blockConcurrencyWhile(async () => {
      this.initSchema();
      await this.loadSnapshotFromSql();
    });
  }

  private initSchema(): void {
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS room_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS players (
        player_id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        token TEXT NOT NULL,
        is_host INTEGER NOT NULL DEFAULT 0,
        connected INTEGER NOT NULL DEFAULT 0,
        last_seen_ms INTEGER NOT NULL
      );
    `);
  }

  private async loadSnapshotFromSql(): Promise<void> {
    const row = this.ctx.storage.sql
      .exec<{ value: string }>("SELECT value FROM room_meta WHERE key = 'match_snapshot'")
      .toArray()[0];

    if (row) {
      const snap = JSON.parse(row.value) as MatchSnapshot;
      this.initialized = snap.initialized;
      this.roomCode = snap.roomCode;
      this.roomMode = snap.roomMode;
      this.createdAtMs = snap.createdAtMs;
      this.expiresAtMs = snap.expiresAtMs;
      this.config = snap.config;
      this.phase = snap.phase;
      this.pausedFrom = snap.pausedFrom;
      this.pausedAtMs = snap.pausedAtMs;
      this.pausedBy = snap.pausedBy ?? null;
      this.pauseReason = snap.pauseReason ?? null;
      this.phaseStartedAtMs = snap.phaseStartedAtMs;
      this.phaseEndsAtMs = snap.phaseEndsAtMs;
      this.matchStartedAtMs = snap.matchStartedAtMs;
      this.huntStartedAtMs = snap.huntStartedAtMs;
      this.nextRevealAtMs = snap.nextRevealAtMs;
      this.revealSeq = snap.revealSeq;
      this.shrink = snap.shrink;
      this.players.clear();
      for (const p of snap.players) {
        this.players.set(p.playerId, p);
      }
      this.lootNodes.clear();
      for (const node of snap.lootNodes ?? []) {
        this.lootNodes.set(node.id, node);
      }
      this.matchEvents = snap.matchEvents ?? [];
      if (this.config) {
        this.loadedMap = await staticMapLoader.getMap(this.config.mapId);
      }
      return;
    }

    // Legacy v0.1 table hydration if room_meta used individual keys
    const metaRows = this.ctx.storage.sql
      .exec<{ key: string; value: string }>("SELECT key, value FROM room_meta")
      .toArray();
    const metaMap = new Map(metaRows.map((r) => [r.key, r.value]));
    if (metaMap.get("initialized") === "1") {
      const expiresRaw = metaMap.get("expiresAtMs");
      this.initialized = true;
      this.roomCode = metaMap.get("roomCode") ?? "";
      this.roomMode = metaMap.get("mode") === "echo" ? "echo" : "match";
      this.createdAtMs = Number(metaMap.get("createdAtMs") ?? "0");
      this.expiresAtMs = expiresRaw ? Number(expiresRaw) : null;
      this.config = this.roomMode === "match" ? defaultMatchConfig() : null;
      if (this.config) {
        this.loadedMap = await staticMapLoader.getMap(this.config.mapId);
      }
    }
  }

  private persistSnapshot(): void {
    const snap: MatchSnapshot = {
      initialized: this.initialized,
      roomCode: this.roomCode,
      roomMode: this.roomMode,
      createdAtMs: this.createdAtMs,
      expiresAtMs: this.expiresAtMs,
      config: this.config,
      phase: this.phase,
      pausedFrom: this.pausedFrom,
      pausedAtMs: this.pausedAtMs,
      pausedBy: this.pausedBy,
      pauseReason: this.pauseReason,
      phaseStartedAtMs: this.phaseStartedAtMs,
      phaseEndsAtMs: this.phaseEndsAtMs,
      matchStartedAtMs: this.matchStartedAtMs,
      huntStartedAtMs: this.huntStartedAtMs,
      nextRevealAtMs: this.nextRevealAtMs,
      revealSeq: this.revealSeq,
      shrink: this.shrink,
      players: [...this.players.values()],
      lootNodes: [...this.lootNodes.values()],
      matchEvents: this.matchEvents,
    };
    this.ctx.storage.sql.exec(
      "INSERT INTO room_meta (key, value) VALUES ('match_snapshot', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      JSON.stringify(snap),
    );
  }

  private async ensureMapLoaded(): Promise<LoadedMap | null> {
    if (!this.config) {
      return null;
    }
    if (this.loadedMap && this.loadedMap.raw.meta.id === this.config.mapId) {
      return this.loadedMap;
    }
    this.loadedMap = await staticMapLoader.getMap(this.config.mapId);
    return this.loadedMap;
  }

  private async scheduleNextAlarm(now: number = Date.now()): Promise<void> {
    if (this.roomMode === "echo") {
      return;
    }
    const isTicking =
      this.phase === "COUNTDOWN" ||
      this.phase === "HIDE" ||
      this.phase === "HUNT" ||
      this.phase === "OVERTIME";

    let nextAlarm: number | null = this.expiresAtMs;
    if (isTicking) {
      const nextTick = now + 1000;
      nextAlarm = nextAlarm === null ? nextTick : Math.min(nextTick, nextAlarm);
    }

    if (nextAlarm !== null) {
      await this.ctx.storage.setAlarm(nextAlarm);
    }
  }

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "POST" && url.pathname === "/internal/init") {
      const body = (await request.json()) as {
        roomCode: string;
        mode?: RoomMode;
        expiresAtMs: number;
        config?: RoomConfig;
      };
      const now = Date.now();
      this.initialized = true;
      this.roomCode = body.roomCode;
      this.roomMode = body.mode ?? "match";
      this.createdAtMs = now;
      this.expiresAtMs = body.expiresAtMs;
      this.phase = "LOBBY";
      this.config = this.roomMode === "match" ? (body.config ?? defaultMatchConfig()) : null;
      this.loadedMap = this.config ? await staticMapLoader.getMap(this.config.mapId) : null;
      this.persistSnapshot();
      await this.scheduleNextAlarm(now);
      return Response.json({ ok: true, roomCode: this.roomCode, expiresAtMs: this.expiresAtMs });
    }

    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Expected WebSocket upgrade", { status: 426 });
    }

    const roomCode = (request.headers.get("X-Room-Code") ?? "").toUpperCase();
    if (roomCode === ECHO_ROOM_CODE && !this.initialized) {
      this.initialized = true;
      this.roomCode = ECHO_ROOM_CODE;
      this.roomMode = "echo";
      this.createdAtMs = Date.now();
      this.expiresAtMs = null;
      this.config = null;
      this.persistSnapshot();
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];

    const initialAttachment: SocketAttachment = {
      playerId: null,
      joined: false,
      closing: false,
      msgWindowStartMs: Date.now(),
      msgCount: 0,
    };
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment(initialAttachment);

    const isExpired = this.expiresAtMs !== null && Date.now() > this.expiresAtMs;
    if (!this.initialized || isExpired) {
      this.sendErrorAndClose(server, "ROOM_NOT_FOUND", "Room does not exist or has expired");
    }

    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const now = Date.now();
    const attachment = this.getAttachment(ws);

    if (attachment.closing || ws.readyState !== WebSocket.OPEN) {
      return;
    }

    if (now - attachment.msgWindowStartMs >= 1000) {
      attachment.msgWindowStartMs = now;
      attachment.msgCount = 1;
    } else {
      attachment.msgCount += 1;
    }

    if (attachment.msgCount > BALANCE.network.rateLimitMsgPerSec) {
      this.sendErrorAndClose(ws, "RATE_LIMIT", "Rate limit exceeded");
      return;
    }
    ws.serializeAttachment(attachment);

    if (typeof message !== "string") {
      this.rejectMessage(ws, attachment.joined, "BAD_MESSAGE", "Binary messages are not supported");
      return;
    }

    let json: unknown;
    try {
      json = JSON.parse(message);
    } catch {
      this.rejectMessage(ws, attachment.joined, "BAD_MESSAGE", "Invalid JSON payload");
      return;
    }

    const parsed = parseClientMessage(json);
    if (!parsed.success) {
      this.rejectMessage(ws, attachment.joined, "BAD_MESSAGE", "Message failed schema validation");
      return;
    }

    const msg = parsed.data;

    if (!attachment.joined) {
      await this.handleHello(ws, attachment, msg, now);
      return;
    }

    const player = attachment.playerId ? this.players.get(attachment.playerId) : undefined;
    if (!player) {
      this.sendErrorAndClose(ws, "BAD_MESSAGE", "Player session missing");
      return;
    }
    player.lastSeenMs = now;

    if (msg.t === "PING") {
      this.sendMessage(ws, { t: "PONG", id: msg.id, clientTs: msg.clientTs, serverTs: now });
      return;
    }

    if (this.roomMode === "echo") {
      if (msg.t === "ECHO") {
        this.sendMessage(ws, { t: "ECHO", data: msg.data, serverTs: now });
        return;
      }
      this.sendActionError(ws, "BAD_MESSAGE", `${msg.t} is not active in Week-0 echo mode`);
      return;
    }

    switch (msg.t) {
      case "HELLO":
        this.sendActionError(ws, "BAD_MESSAGE", "Already joined this room");
        return;
      case "ECHO":
        this.sendActionError(ws, "BAD_MESSAGE", "ECHO is only enabled in Week-0 echo rooms");
        return;
      case "READY":
        if (this.phase !== "LOBBY") {
          this.sendActionError(ws, "INVALID_STATE", "READY is only valid in LOBBY");
          return;
        }
        player.ready = msg.ready;
        this.persistSnapshot();
        this.broadcastLobbyState(now);
        return;
      case "ACK_RULES": {
        const wasAck = player.rulesAck;
        player.rulesAck = true;
        this.persistSnapshot();
        if (this.phase === "LOBBY") {
          this.broadcastLobbyState(now);
        } else if (this.phase === "COUNTDOWN") {
          const handled = await this.tryAdvanceFromCountdown(now);
          if (!handled && this.phase === "COUNTDOWN" && !wasAck) {
            this.broadcastToAll(this.buildPhaseMessage(now));
          }
        }
        return;
      }
      case "SET_SETTINGS":
        await this.handleSetSettings(ws, player, msg.config, now);
        return;
      case "START_MATCH":
        await this.handleStartMatch(ws, player, now);
        return;
      case "HOST_CTRL":
        await this.handleHostCtrl(ws, player, msg.action, msg.playerId, msg.reason, now);
        return;
      case "CLIENT_STATUS":
        if (msg.ai !== undefined) {
          player.aiOffline = msg.ai === "offline";
        }
        if (msg.hidden !== undefined) {
          player.hidden = msg.hidden;
        }
        this.persistSnapshot();
        if (this.phase === "LOBBY") {
          this.broadcastLobbyState(now);
        }
        return;
      case "POS":
        this.handlePos(player, msg, now);
        return;
      case "FIRE":
        await this.handleFire(ws, player, msg, now);
        return;
      case "SWAP_WEAPON":
        this.handleSwapWeapon(ws, player, msg, now);
        return;
      case "RELOAD":
        this.handleReload(ws, player, msg, now);
        return;
      case "PICKUP":
        await this.handlePickup(ws, player, msg, now);
        return;
      case "USE_ITEM":
        this.handleUseItem(ws, player, msg, now);
        return;
      case "PASS_ITEM":
        this.handlePassItem(ws, player, msg, now);
        return;
    }
  }

  private async handleHello(
    ws: WebSocket,
    attachment: SocketAttachment,
    msg: ReturnType<typeof parseClientMessage>["data"] & object,
    now: number,
  ): Promise<void> {
    if (msg.t !== "HELLO") {
      this.sendErrorAndClose(ws, "BAD_MESSAGE", "First message must be HELLO");
      return;
    }

    if (msg.pv !== PROTOCOL_VERSION) {
      this.sendErrorAndClose(
        ws,
        "BAD_VERSION",
        `Unsupported protocol version ${msg.pv}; expected ${PROTOCOL_VERSION}`,
      );
      return;
    }

    if (!this.initialized) {
      this.sendErrorAndClose(ws, "ROOM_NOT_FOUND", "Room not found");
      return;
    }

    const existing = this.players.get(msg.playerId);

    if (msg.token !== null) {
      if (!existing || existing.token !== msg.token) {
        this.sendErrorAndClose(ws, "BAD_MESSAGE", "Invalid resume token");
        return;
      }
      if (existing.status === "OUT" && this.roomMode === "match" && this.phase !== "LOBBY") {
        // Kicked or timed-out players reconnect as spectating/OUT unless host overrides; allow resume
      }
      this.closePreviousSockets(msg.playerId, ws);
      existing.name = msg.name;
      existing.connected = true;
      existing.disconnectedAtMs = null;
      existing.hidden = false;
      if (existing.status === "AWAY") {
        existing.status = "ACTIVE";
      }
      existing.lastSeenMs = now;
      this.persistSnapshot();
      await this.attachAndSendJoinOk(ws, attachment, existing, now);
      this.sendPostJoinSync(ws, existing, now);
      return;
    }

    if (existing) {
      const allowRejoinWithoutToken = this.roomMode === "echo" && !existing.connected;
      if (!allowRejoinWithoutToken) {
        this.sendErrorAndClose(ws, "BAD_MESSAGE", "Player already exists; resume token required");
        return;
      }
      existing.name = msg.name;
      existing.token = crypto.randomUUID();
      existing.connected = true;
      existing.disconnectedAtMs = null;
      existing.lastSeenMs = now;
      this.persistSnapshot();
      await this.attachAndSendJoinOk(ws, attachment, existing, now);
      return;
    }

    if (this.players.size >= BALANCE.match.maxPlayersPerRoom) {
      this.sendErrorAndClose(ws, "ROOM_FULL", "Room is full");
      return;
    }

    if (this.roomMode === "match" && this.phase !== "LOBBY") {
      this.sendErrorAndClose(ws, "BAD_MESSAGE", "Match already in progress");
      return;
    }

    const isHost = this.players.size === 0;
    const player = makeEmptyPlayer(msg.playerId, msg.name, crypto.randomUUID(), isHost, now);
    this.players.set(player.playerId, player);
    this.persistSnapshot();

    await this.attachAndSendJoinOk(ws, attachment, player, now);
    if (this.roomMode === "match") {
      this.broadcastLobbyState(now);
    }
  }

  private async handleSetSettings(
    ws: WebSocket,
    player: PlayerState,
    config: RoomConfig,
    now: number,
  ): Promise<void> {
    if (!player.isHost) {
      this.sendActionError(ws, "FORBIDDEN", "Only the host can change room settings");
      return;
    }
    if (this.phase !== "LOBBY") {
      this.sendActionError(ws, "INVALID_STATE", "Settings can only be changed in LOBBY");
      return;
    }
    const rangeErr = validateRoomConfigRanges(config);
    if (rangeErr) {
      this.sendActionError(ws, "BAD_MESSAGE", rangeErr);
      return;
    }
    const map = await staticMapLoader.getMap(config.mapId);
    if (!map) {
      this.sendActionError(ws, "BAD_MESSAGE", `Unknown mapId: ${config.mapId}`);
      return;
    }

    const normalized: RoomConfig = {
      ...config,
      hideSec: config.mode === "hide_seek" ? config.hideSec : 0,
      huntSec:
        config.mode === "hide_seek"
          ? config.huntSec
          : (config.durationSec ?? BALANCE.modes[config.mode].durationSec),
      durationSec:
        config.mode === "hide_seek"
          ? config.huntSec
          : (config.durationSec ?? BALANCE.modes[config.mode].durationSec),
    };
    this.config = normalized;
    this.loadedMap = map;
    this.persistSnapshot();
    this.broadcastLobbyState(now);
  }

  private async handleStartMatch(ws: WebSocket, player: PlayerState, now: number): Promise<void> {
    if (!player.isHost) {
      this.sendActionError(ws, "FORBIDDEN", "Only the host can start the match");
      return;
    }
    if (this.phase !== "LOBBY" || !this.config) {
      this.sendActionError(ws, "INVALID_STATE", "Match can only start from LOBBY");
      return;
    }

    const connectedPlayers = [...this.players.values()].filter((p) => p.connected);
    const minRequired = this.config.testMatch
      ? BALANCE.match.testMatchMinPlayers
      : BALANCE.match.minPlayers;

    if (connectedPlayers.length < minRequired) {
      this.sendActionError(
        ws,
        "NOT_ENOUGH_PLAYERS",
        `Need at least ${minRequired} connected players (have ${connectedPlayers.length})`,
      );
      return;
    }

    await this.assignRolesAndSpawns(connectedPlayers, now);
    this.nextRevealAtMs = null;
    this.pausedFrom = null;
    this.pausedAtMs = null;
    this.pausedBy = null;
    this.pauseReason = null;
    this.phase = "COUNTDOWN";
    this.phaseStartedAtMs = now;
    this.phaseEndsAtMs = now + BALANCE.match.countdownSec * 1000;
    this.matchStartedAtMs = now;
    this.tickCount = 0;

    this.persistSnapshot();
    this.broadcastPhase(now);
    await this.scheduleNextAlarm(now);
  }

  private async assignRolesAndSpawns(players: PlayerState[], now: number): Promise<void> {
    const config = this.config ?? defaultMatchConfig();
    const map = await this.ensureMapLoaded();
    const spawnNodes = map ? map.flat.nodes.filter((n) => n.kind === "spawn") : [];
    const fallbackPoint: LatLng = map?.flat.origin ?? { lat: 26.2735, lng: 73.009 };

    // Shuffle copy for fair random assignment
    const shuffled = [...players];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = shuffled[i];
      const swap = shuffled[j];
      if (tmp && swap) {
        shuffled[i] = swap;
        shuffled[j] = tmp;
      }
    }

    if (config.mode === "hide_seek") {
      const requestedFinders = config.findersCount ?? BALANCE.match.hideSeekDefaultFinders;
      const findersCount = Math.min(requestedFinders, Math.max(1, shuffled.length - 1));
      shuffled.forEach((p, idx) => {
        const isFinder = idx < findersCount;
        p.role = isFinder ? "finder" : "hider";
        p.team = isFinder ? "finder" : "hider";
      });
    } else if (config.mode === "team_battle") {
      shuffled.forEach((p, idx) => {
        p.role = "free";
        p.team = idx % 2 === 0 ? "red" : "blue";
      });
    } else {
      shuffled.forEach((p) => {
        p.role = "free";
        p.team = "solo";
      });
    }

    shuffled.forEach((p, idx) => {
      const roleBal = BALANCE.roles[p.role];
      p.hp = roleBal.hp;
      p.alive = true;
      p.status = "ACTIVE";
      p.activeSlot = 1;
      p.weapons = {
        rifle: { mag: BALANCE.weapons.rifle.magSize, reserve: roleBal.reserveAmmo.rifle },
        sidearm: { mag: BALANCE.weapons.sidearm.magSize, reserve: roleBal.reserveAmmo.sidearm },
      };
      p.reloading = false;
      p.reloadEndsAtMs = null;
      p.reloadSlot = null;
      p.swapUntil = 0;
      p.lastFireAtMs = null;
      p.recentShotTsMs = [];
      p.lastFireSeq = -1;
      p.spawnProtectedUntilMs = 0;
      p.respawnAtMs = null;
      p.healingEndsAtMs = null;
      p.lastPassAtMs = null;
      p.items = { health_kit: 0, ammo_pack: 0 };
      p.kills = 0;
      p.deaths = 0;
      p.shots = 0;
      p.hits = 0;
      p.damage = 0;
      p.lastKillAtMs = null;
      p.eliminatedAtMs = null;
      p.zoneGraceType = null;
      p.zoneGraceEndsAt = null;
      const spawnNode = spawnNodes.length > 0 ? spawnNodes[idx % spawnNodes.length] : undefined;
      const spawnLat = spawnNode?.lat ?? fallbackPoint.lat;
      const spawnLng = spawnNode?.lng ?? fallbackPoint.lng;
      p.pos = { lat: spawnLat, lng: spawnLng, acc: 5, spd: 0 };
      p.lastPosServerTs = now;
      p.prevPos = null;
      p.prevPosServerTs = null;
      p.zoneType = map ? findZoneTypeAt(map.flat, p.pos, config.scope) : null;
      p.gpsLost = false;
    });

    this.lootNodes.clear();
    this.matchEvents = [];
    if (map) {
      let lootIdx = 0;
      for (const node of map.flat.nodes) {
        if (node.kind === "loot") {
          this.lootNodes.set(node.id, {
            id: node.id,
            item: lootIdx % 2 === 0 ? "health_kit" : "ammo_pack",
            lat: node.lat,
            lng: node.lng,
            availableAtMs: 0,
          });
          lootIdx += 1;
        }
      }
    }

    const normalizedScopeId = config.scope.startsWith("small:")
      ? config.scope.slice("small:".length)
      : config.scope;
    const smallScope =
      normalizedScopeId !== "classic" && map
        ? (map.flat.scopes.find((s) => s.id === normalizedScopeId && s.id !== "classic") ??
          map.flat.scopes.find((s) => s.id !== "classic"))
        : undefined;
    if (smallScope) {
      this.shrink = {
        centerLat: smallScope.center.lat,
        centerLng: smallScope.center.lng,
        radiusM: smallScope.startRadiusM,
        nextShrinkAt: now + BALANCE.zones.shrink.intervalSec * 1000,
        warned: false,
      };
    } else {
      this.shrink = null;
    }
  }

  private async tryAdvanceFromCountdown(now: number): Promise<boolean> {
    if (this.phase !== "COUNTDOWN" || !this.config) {
      return false;
    }
    const timerDone = this.phaseEndsAtMs === null || now >= this.phaseEndsAtMs;
    if (!timerDone) {
      return false;
    }

    const missingAck = [...this.players.values()]
      .filter((p) => p.connected && !p.rulesAck)
      .map((p) => p.playerId);

    if (missingAck.length > 0) {
      // Hold in COUNTDOWN until all connected players send ACK_RULES (R-98)
      this.phaseEndsAtMs = null;
      this.persistSnapshot();
      this.broadcastToAll(this.buildPhaseMessage(now, missingAck));
      return true;
    }

    if (this.config.mode === "hide_seek" && this.config.hideSec > 0) {
      this.phase = "HIDE";
      this.phaseStartedAtMs = now;
      this.phaseEndsAtMs = now + this.config.hideSec * 1000;
      this.persistSnapshot();
      this.broadcastPhase(now);
      await this.scheduleNextAlarm(now);
      return true;
    }

    await this.enterHuntPhase(now);
    return true;
  }

  private async enterHuntPhase(now: number): Promise<void> {
    const config = this.config ?? defaultMatchConfig();
    const totalHuntMs =
      (config.mode === "hide_seek"
        ? config.huntSec
        : (config.durationSec ?? BALANCE.modes[config.mode].durationSec)) * 1000;
    const overtimeMs =
      config.mode === "hide_seek" ? Math.min(BALANCE.match.overtimeSec * 1000, totalHuntMs) : 0;

    this.phase = "HUNT";
    this.phaseStartedAtMs = now;
    this.huntStartedAtMs = now;
    this.phaseEndsAtMs = now + (totalHuntMs - overtimeMs);
    this.nextRevealAtMs = config.mode === "hide_seek" ? now + config.revealEverySec * 1000 : null;

    for (const p of this.players.values()) {
      p.zoneGraceType = null;
      p.zoneGraceEndsAt = null;
    }

    this.persistSnapshot();
    this.broadcastPhase(now);
    await this.scheduleNextAlarm(now);
  }

  private async enterOvertimePhase(now: number): Promise<void> {
    this.phase = "OVERTIME";
    this.phaseStartedAtMs = now;
    this.phaseEndsAtMs = now + BALANCE.match.overtimeSec * 1000;
    if (this.nextRevealAtMs !== null) {
      this.nextRevealAtMs = Math.min(
        this.nextRevealAtMs,
        now + BALANCE.reveal.overtimeEverySec * 1000,
      );
    }
    this.persistSnapshot();
    this.broadcastPhase(now);
    await this.scheduleNextAlarm(now);
  }

  private async handleHostCtrl(
    ws: WebSocket,
    player: PlayerState,
    action: "pause" | "resume" | "kick" | "end",
    targetId: string | undefined,
    reason: string | undefined,
    now: number,
  ): Promise<void> {
    if (!player.isHost) {
      this.sendActionError(ws, "FORBIDDEN", "Only the host can send HOST_CTRL");
      return;
    }

    if (action === "pause") {
      if (
        this.phase !== "COUNTDOWN" &&
        this.phase !== "HIDE" &&
        this.phase !== "HUNT" &&
        this.phase !== "OVERTIME"
      ) {
        this.sendActionError(ws, "INVALID_STATE", `Cannot pause from ${this.phase}`);
        return;
      }
      this.pausedFrom = this.phase;
      this.pausedAtMs = now;
      this.pausedBy = player.name;
      this.pauseReason = reason ?? "HOST_PAUSED";
      this.phase = "PAUSED";
      this.persistSnapshot();
      this.broadcastPhase(now);
      return;
    }

    if (action === "resume") {
      if (this.phase !== "PAUSED" || !this.pausedFrom || this.pausedAtMs === null) {
        this.sendActionError(ws, "INVALID_STATE", "Room is not paused");
        return;
      }
      const pauseDuration = Math.max(0, now - this.pausedAtMs);
      if (this.phaseEndsAtMs !== null) this.phaseEndsAtMs += pauseDuration;
      if (this.nextRevealAtMs !== null) this.nextRevealAtMs += pauseDuration;
      if (this.shrink) this.shrink.nextShrinkAt += pauseDuration;
      for (const p of this.players.values()) {
        if (p.zoneGraceEndsAt !== null) p.zoneGraceEndsAt += pauseDuration;
        if (p.lastPosServerTs !== null) p.lastPosServerTs += pauseDuration;
        if (p.prevPosServerTs !== null) p.prevPosServerTs += pauseDuration;
        if (p.lastFireAtMs !== null) p.lastFireAtMs += pauseDuration;
        if (p.recentShotTsMs && p.recentShotTsMs.length > 0) {
          p.recentShotTsMs = p.recentShotTsMs.map((ts) => ts + pauseDuration);
        }
        if (p.swapUntil > 0) p.swapUntil += pauseDuration;
        if (p.reloadEndsAtMs !== null) p.reloadEndsAtMs += pauseDuration;
        if (p.spawnProtectedUntilMs > 0) p.spawnProtectedUntilMs += pauseDuration;
        if (p.respawnAtMs !== null) p.respawnAtMs += pauseDuration;
        if (p.healingEndsAtMs !== null) p.healingEndsAtMs += pauseDuration;
        if (p.lastPassAtMs !== null) p.lastPassAtMs += pauseDuration;
        if (p.lastKillAtMs !== null) p.lastKillAtMs += pauseDuration;
      }
      for (const node of this.lootNodes.values()) {
        if (node.availableAtMs > 0) node.availableAtMs += pauseDuration;
      }
      this.phase = this.pausedFrom;
      this.pausedFrom = null;
      this.pausedAtMs = null;
      this.pausedBy = null;
      this.pauseReason = null;
      this.persistSnapshot();
      this.broadcastPhase(now);
      this.broadcastStateToPlayers(now);
      await this.scheduleNextAlarm(now);
      return;
    }

    if (action === "kick") {
      if (!targetId) {
        this.sendActionError(ws, "BAD_MESSAGE", "playerId is required for kick");
        return;
      }
      const target = this.players.get(targetId);
      if (!target) {
        this.sendActionError(ws, "BAD_MESSAGE", "Target player not found");
        return;
      }
      this.kickPlayerSockets(targetId, reason ?? "Kicked by host");
      if (this.phase === "LOBBY") {
        this.players.delete(targetId);
        this.persistSnapshot();
        this.broadcastLobbyState(now);
      } else {
        target.connected = false;
        target.status = "OUT";
        target.alive = false;
        target.eliminatedAtMs = now;
        this.persistSnapshot();
        this.broadcastToAll({
          t: "ELIMINATED",
          victimId: target.playerId,
          killerName: null,
          reason: "KICKED",
          respawnAt: null,
        });
        if (!(await this.tryAdvanceFromCountdown(now)) && this.phase === "COUNTDOWN") {
          this.broadcastToAll(this.buildPhaseMessage(now));
        }
        this.checkHideSeekWinCondition(now);
      }
      return;
    }

    if (action === "end") {
      this.endMatch(this.determineLeaderWinner(), reason ?? "HOST_ENDED", now);
    }
  }

  private handlePos(
    player: PlayerState,
    msg: { lat: number; lng: number; acc: number; heading: number; spd: number; ts: number },
    now: number,
  ): void {
    let isTeleport = false;
    if (player.pos && player.lastPosServerTs !== null && player.lastPosClientTs !== null) {
      const dtSec = Math.max(0.25, (now - player.lastPosServerTs) / 1000);
      const dist = haversineDistanceM(player.pos, { lat: msg.lat, lng: msg.lng });
      if (dist > BALANCE.antiCheat.teleportFlagM) {
        player.antiCheatFlag = `TELEPORT_${Math.round(dist)}M`;
        isTeleport = true;
      } else if (dist / dtSec > BALANCE.antiCheat.maxSpeedMps) {
        player.antiCheatFlag = `SPEED_${(dist / dtSec).toFixed(1)}MPS`;
      } else {
        player.antiCheatFlag = null;
      }
    }

    // Do not turn initial pre-GPS spawn placeholders or teleports into walking velocity
    if (
      player.pos &&
      player.lastPosServerTs !== null &&
      player.lastPosClientTs !== null &&
      !isTeleport
    ) {
      player.prevPos = player.pos;
      player.prevPosServerTs = player.lastPosServerTs;
    } else {
      player.prevPos = null;
      player.prevPosServerTs = null;
    }
    player.pos = { lat: msg.lat, lng: msg.lng, acc: msg.acc, spd: msg.spd };
    player.heading = msg.heading;
    player.lastPosClientTs = msg.ts;
    player.lastPosServerTs = now;
    player.gpsLost = false;
    if (player.status === "AWAY") {
      player.status = "ACTIVE";
    }

    if (this.loadedMap) {
      player.zoneType = findZoneTypeAt(this.loadedMap.flat, player.pos, this.config?.scope);
    }
    player.posRateMs = this.computeAdaptivePosRateMs(player);
  }

  private settleReloadIfDone(player: PlayerState, now: number): void {
    if (!player.reloading || player.reloadEndsAtMs === null || now < player.reloadEndsAtMs) {
      return;
    }
    const wepId: WeaponKey = player.reloadSlot ?? (player.activeSlot === 1 ? "rifle" : "sidearm");
    const slotState = player.weapons[wepId];
    const maxMag = BALANCE.weapons[wepId].magSize;
    const needed = Math.max(0, maxMag - slotState.mag);
    const transferred = Math.min(needed, slotState.reserve);
    slotState.mag += transferred;
    slotState.reserve -= transferred;
    player.reloading = false;
    player.reloadEndsAtMs = null;
    player.reloadSlot = null;
  }

  private settleHealingIfDone(player: PlayerState, now: number): void {
    if (player.healingEndsAtMs === null || now < player.healingEndsAtMs) {
      return;
    }
    if (player.alive) {
      const maxHp = BALANCE.roles[player.role].hp;
      player.hp = Math.min(maxHp, player.hp + BALANCE.items.health_kit.healAmount);
    }
    player.healingEndsAtMs = null;
  }

  private recordMatchEvent(
    type: MatchEventRecord["type"],
    payload: Record<string, unknown>,
    now: number,
  ): void {
    if (this.roomMode !== "match" || this.matchEvents.length >= 500) {
      return;
    }
    const baseMs = this.matchStartedAtMs ?? now;
    this.matchEvents.push({
      tMs: Math.max(0, Math.round(now - baseMs)),
      type,
      payload,
    });
  }

  private async handlePickup(
    ws: WebSocket,
    player: PlayerState,
    msg: PickupMessage,
    now: number,
  ): Promise<void> {
    if (!player.alive || (this.phase !== "HUNT" && this.phase !== "OVERTIME")) {
      this.sendActionError(ws, "INVALID_STATE", "Cannot pick up items in current state");
      return;
    }
    if (!player.pos || player.gpsLost) {
      this.sendActionError(ws, "INVALID_STATE", "Fresh GPS fix required to pick up items");
      return;
    }

    await this.ensureMapLoaded();
    const node = this.lootNodes.get(msg.nodeId);
    if (!node) {
      this.sendActionError(ws, "INVALID_STATE", `Unknown loot node: ${msg.nodeId}`);
      return;
    }
    if (now < node.availableAtMs) {
      this.sendActionError(ws, "INVALID_STATE", "Item is respawning");
      return;
    }

    const dist = haversineDistanceM(player.pos, node);
    if (dist > BALANCE.items.pickupRadiusM) {
      this.sendActionError(ws, "INVALID_STATE", "Too far from loot node");
      return;
    }

    const maxCarry = BALANCE.items[node.item].maxCarry;
    if (player.items[node.item] >= maxCarry) {
      this.sendActionError(ws, "INVALID_STATE", `Inventory full for ${node.item}`);
      return;
    }

    player.items[node.item] += 1;
    node.availableAtMs = now + BALANCE.items[node.item].respawnSec * 1000;
    this.recordMatchEvent(
      "pickup",
      { playerId: player.playerId, nodeId: node.id, item: node.item },
      now,
    );
    this.sendMessage(ws, this.buildStateForPlayer(player, now));
    this.persistSnapshot();
  }

  private handleUseItem(
    ws: WebSocket,
    player: PlayerState,
    msg: UseItemMessage,
    now: number,
  ): void {
    if (!player.alive || (this.phase !== "HUNT" && this.phase !== "OVERTIME")) {
      this.sendActionError(ws, "INVALID_STATE", "Cannot use items in current state");
      return;
    }

    this.settleHealingIfDone(player, now);

    if (player.items[msg.item] <= 0) {
      this.sendActionError(ws, "INVALID_STATE", `No ${msg.item} available`);
      return;
    }

    if (msg.item === "ammo_pack") {
      const wepId: WeaponKey = player.activeSlot === 1 ? "rifle" : "sidearm";
      player.weapons[wepId].reserve += BALANCE.items.ammo_pack.ammo;
      player.items.ammo_pack -= 1;
      this.sendMessage(ws, this.buildStateForPlayer(player, now));
      this.persistSnapshot();
      return;
    }

    const maxHp = BALANCE.roles[player.role].hp;
    if (player.hp >= maxHp) {
      this.sendActionError(ws, "INVALID_STATE", "Cannot use health_kit at full HP");
      return;
    }
    if (player.healingEndsAtMs !== null) {
      this.sendActionError(ws, "INVALID_STATE", "Health kit already in use");
      return;
    }

    player.items.health_kit -= 1;
    player.healingEndsAtMs = now + BALANCE.items.health_kit.healDurationMs;
    this.sendMessage(ws, this.buildStateForPlayer(player, now));
    this.persistSnapshot();
  }

  private handlePassItem(
    ws: WebSocket,
    player: PlayerState,
    msg: PassItemMessage,
    now: number,
  ): void {
    if (
      !player.alive ||
      (this.phase !== "HIDE" && this.phase !== "HUNT" && this.phase !== "OVERTIME")
    ) {
      this.sendActionError(ws, "INVALID_STATE", "Cannot pass items in current state");
      return;
    }
    if (player.items[msg.item] <= 0) {
      this.sendActionError(ws, "INVALID_STATE", `No ${msg.item} available`);
      return;
    }
    if (player.lastPassAtMs !== null && now - player.lastPassAtMs < BALANCE.passing.cooldownMs) {
      this.sendActionError(ws, "INVALID_STATE", "Passing is on cooldown");
      return;
    }

    const recipient = this.players.get(msg.toPlayerId);
    if (!recipient || recipient.playerId === player.playerId || !recipient.alive) {
      this.sendActionError(ws, "INVALID_STATE", "Invalid pass recipient");
      return;
    }
    if (BALANCE.passing.sameTeamOnly && this.areEnemies(player, recipient)) {
      this.sendActionError(ws, "INVALID_STATE", "Can only pass items to teammates");
      return;
    }
    if (recipient.items[msg.item] >= BALANCE.items[msg.item].maxCarry) {
      this.sendActionError(ws, "INVALID_STATE", `Recipient ${msg.item} inventory is full`);
      return;
    }
    if (!player.pos || !recipient.pos || player.gpsLost || recipient.gpsLost) {
      this.sendActionError(ws, "INVALID_STATE", "Fresh GPS fix required to pass items");
      return;
    }

    const gpsTol = Math.min(
      Math.max(player.pos.acc, recipient.pos.acc),
      BALANCE.passing.toleranceM,
    );
    const maxDist = BALANCE.passing.rangeM + gpsTol;
    if (haversineDistanceM(player.pos, recipient.pos) > maxDist) {
      this.sendActionError(ws, "INVALID_STATE", "Teammate is out of passing range");
      return;
    }

    player.items[msg.item] -= 1;
    recipient.items[msg.item] += 1;
    player.lastPassAtMs = now;
    this.recordMatchEvent(
      "pass",
      { fromPlayerId: player.playerId, toPlayerId: recipient.playerId, item: msg.item },
      now,
    );

    this.sendToPlayer(recipient.playerId, {
      t: "ITEM_RECEIVED",
      item: msg.item,
      fromPlayerId: player.playerId,
      fromName: player.name,
    });
    this.sendMessage(ws, this.buildStateForPlayer(player, now));
    this.sendToPlayer(recipient.playerId, this.buildStateForPlayer(recipient, now));
    this.persistSnapshot();
  }

  private toCombatSnapshot(p: PlayerState): CombatPlayerSnapshot {
    const wepId: WeaponKey = p.activeSlot === 1 ? "rifle" : "sidearm";
    return {
      playerId: p.playerId,
      name: p.name,
      team: p.team,
      alive: p.alive,
      hp: p.hp,
      activeSlot: p.activeSlot,
      mag: p.weapons[wepId].mag,
      reloading: p.reloading,
      swapUntil: p.swapUntil,
      lastFireAtMs: p.lastFireAtMs,
      recentShotTsMs: p.recentShotTsMs ?? [],
      lastFireSeq: p.lastFireSeq ?? -1,
      spawnProtectedUntilMs: p.spawnProtectedUntilMs ?? 0,
      zoneType: p.zoneType,
      pos: p.pos,
      lastPosServerTs: p.lastPosServerTs,
      prevPos: p.prevPos ?? null,
      prevPosServerTs: p.prevPosServerTs ?? null,
      gpsLost: p.gpsLost,
    };
  }

  private handleSwapWeapon(
    ws: WebSocket,
    player: PlayerState,
    msg: SwapWeaponMessage,
    now: number,
  ): void {
    if (
      !player.alive ||
      (this.phase !== "HIDE" && this.phase !== "HUNT" && this.phase !== "OVERTIME")
    ) {
      this.sendActionError(ws, "INVALID_STATE", "Cannot swap weapons in current state");
      return;
    }

    this.settleReloadIfDone(player, now);
    for (const p of this.players.values()) {
      this.settleHealingIfDone(p, now);
    }
    const targetSlot: 1 | 2 =
      msg.to === "rifle" ? 1 : msg.to === "sidearm" ? 2 : player.activeSlot === 1 ? 2 : 1;

    if (targetSlot === player.activeSlot) {
      this.sendMessage(ws, this.buildStateForPlayer(player, now));
      return;
    }

    if (BALANCE.weaponSwap.cancelsReload && player.reloading) {
      player.reloading = false;
      player.reloadEndsAtMs = null;
      player.reloadSlot = null;
    }
    player.activeSlot = targetSlot;
    player.swapUntil = now + BALANCE.weaponSwap.swapMs;
    this.sendMessage(ws, this.buildStateForPlayer(player, now));
  }

  private handleReload(ws: WebSocket, player: PlayerState, _msg: ReloadMessage, now: number): void {
    if (
      !player.alive ||
      (this.phase !== "HIDE" && this.phase !== "HUNT" && this.phase !== "OVERTIME")
    ) {
      this.sendActionError(ws, "INVALID_STATE", "Cannot reload in current state");
      return;
    }

    this.settleReloadIfDone(player, now);
    for (const p of this.players.values()) {
      this.settleHealingIfDone(p, now);
    }

    if (now < player.swapUntil) {
      this.sendActionError(ws, "INVALID_STATE", "Cannot reload while swapping weapons");
      return;
    }
    if (player.reloading) {
      this.sendMessage(ws, this.buildStateForPlayer(player, now));
      return;
    }

    const wepId: WeaponKey = player.activeSlot === 1 ? "rifle" : "sidearm";
    const slotState = player.weapons[wepId];
    const maxMag = BALANCE.weapons[wepId].magSize;
    if (slotState.mag >= maxMag || slotState.reserve <= 0) {
      this.sendActionError(ws, "INVALID_STATE", "Magazine is full or reserve ammo is empty");
      return;
    }

    player.reloading = true;
    player.reloadSlot = wepId;
    player.reloadEndsAtMs = now + BALANCE.weapons[wepId].reloadMs;
    this.sendMessage(ws, this.buildStateForPlayer(player, now));
  }

  private async handleFire(
    ws: WebSocket,
    player: PlayerState,
    msg: FireMessage,
    now: number,
  ): Promise<void> {
    if (!this.config) {
      this.sendActionError(ws, "INVALID_STATE", "Room is not configured");
      return;
    }
    const map = await this.ensureMapLoaded();
    if (!map) {
      this.sendActionError(ws, "INVALID_STATE", "Map not loaded");
      return;
    }

    this.settleReloadIfDone(player, now);
    for (const p of this.players.values()) {
      this.settleHealingIfDone(p, now);
    }

    const shooterSnapshot = this.toCombatSnapshot(player);
    const snapshots = [...this.players.values()].map((p) => this.toCombatSnapshot(p));
    const resolution = resolveFire({
      shooter: shooterSnapshot,
      players: snapshots,
      msg,
      map: map.flat,
      config: this.config,
      phase: this.phase,
      now,
      areEnemies: (a, b) => {
        if (this.config?.mode === "solo") {
          return a.playerId !== b.playerId;
        }
        return a.team !== b.team;
      },
    });

    if (resolution.kind === "rejected") {
      this.sendMessage(ws, resolution.hitResult);
      return;
    }

    // R-46a: valid preconditions always spend 1 ammo from active weapon
    player.weapons[resolution.weaponId].mag = Math.max(
      0,
      player.weapons[resolution.weaponId].mag - 1,
    );
    player.shots += 1;
    player.lastFireAtMs = now;
    const recentShots = (player.recentShotTsMs ?? []).filter((ts) => now - ts < 1000);
    recentShots.push(now);
    player.recentShotTsMs = recentShots;
    player.lastFireSeq = msg.seq;

    if (msg.claim.zoom !== undefined) {
      console.debug(`[fire] seq=${msg.seq} player=${player.playerId} zoom=${msg.claim.zoom}`);
    }

    // R-44a: auto-start timed reload when magazine reaches 0 with reserve ammo remaining
    const firedSlot = player.weapons[resolution.weaponId];
    if (
      BALANCE.fireRules.autoReloadOnEmpty &&
      firedSlot.mag === 0 &&
      firedSlot.reserve > 0 &&
      !player.reloading
    ) {
      player.reloading = true;
      player.reloadSlot = resolution.weaponId;
      player.reloadEndsAtMs = now + BALANCE.weapons[resolution.weaponId].reloadMs;
    }

    this.sendMessage(ws, resolution.hitResult);

    if (resolution.kind === "miss") {
      this.sendMessage(ws, this.buildStateForPlayer(player, now));
      return;
    }

    const target = this.players.get(resolution.targetId);
    if (!target) {
      this.sendMessage(ws, this.buildStateForPlayer(player, now));
      return;
    }

    player.hits += 1;
    player.damage += resolution.damage;
    target.hp = resolution.damageMsg.hp;
    if (BALANCE.items.health_kit.cancelOnDamage && resolution.damage > 0) {
      target.healingEndsAtMs = null;
    }
    this.sendToPlayer(target.playerId, resolution.damageMsg);

    if (resolution.kill) {
      player.kills += 1;
      player.lastKillAtMs = now;
      this.recordMatchEvent(
        "kill",
        {
          victimId: target.playerId,
          killerId: player.playerId,
          weapon: resolution.weaponId,
          head: resolution.head,
          ...(msg.claim.zoom !== undefined ? { zoom: msg.claim.zoom } : {}),
        },
        now,
      );
      this.broadcastToAll({
        t: "KILL_FEED",
        victimId: target.playerId,
        victimName: target.name,
        killerId: player.playerId,
        killerName: player.name,
        weapon: resolution.weaponId,
        head: resolution.head,
        ts: now,
      });
      this.eliminatePlayer(target, "SHOT", now, player.name, {
        weapon: resolution.weaponId,
        head: resolution.head,
        distanceM: resolution.distanceM,
      });
      this.checkHideSeekWinCondition(now);
      this.checkTeamBattleWinCondition(now);
    }

    this.sendMessage(ws, this.buildStateForPlayer(player, now));
    this.sendToPlayer(target.playerId, this.buildStateForPlayer(target, now));
    this.persistSnapshot();
  }

  private checkTeamBattleWinCondition(now: number): void {
    if (
      this.config?.mode !== "team_battle" ||
      (this.phase !== "HUNT" && this.phase !== "OVERTIME")
    ) {
      return;
    }
    let red = 0;
    let blue = 0;
    for (const p of this.players.values()) {
      if (p.team === "red") red += p.kills;
      if (p.team === "blue") blue += p.kills;
    }
    const limit = BALANCE.modes.team_battle.killLimit;
    if (red >= limit) {
      this.endMatch("red", "KILL_LIMIT", now);
    } else if (blue >= limit) {
      this.endMatch("blue", "KILL_LIMIT", now);
    }
  }

  private computeAdaptivePosRateMs(player: PlayerState): number {
    if (!player.pos || !this.loadedMap || !player.alive) {
      return BALANCE.network.posRateIdleMs;
    }
    const selfLocal = toLocalMeters(this.loadedMap.flat.origin, player.pos);
    for (const other of this.players.values()) {
      if (other.playerId === player.playerId || !other.alive || !other.pos) continue;
      if (!this.areEnemies(player, other)) continue;
      const otherLocal = toLocalMeters(this.loadedMap.flat.origin, other.pos);
      if (distanceM(selfLocal, otherLocal) <= BALANCE.network.combatDistanceM) {
        return BALANCE.network.posRateCombatMs;
      }
    }
    return BALANCE.network.posRateIdleMs;
  }

  private areEnemies(a: PlayerState, b: PlayerState): boolean {
    if (this.config?.mode === "solo") {
      return a.playerId !== b.playerId;
    }
    return a.team !== b.team;
  }

  override async webSocketClose(ws: WebSocket): Promise<void> {
    const attachment = this.getAttachment(ws);
    if (!attachment.playerId) {
      return;
    }
    const player = this.players.get(attachment.playerId);
    if (!player) {
      return;
    }

    // Check if another socket is still open for this player
    const stillConnected = this.ctx.getWebSockets().some((sock) => {
      if (sock === ws || sock.readyState !== WebSocket.OPEN) return false;
      const att = sock.deserializeAttachment() as SocketAttachment | null;
      return att?.playerId === player.playerId;
    });

    if (stillConnected) {
      return;
    }

    const now = Date.now();
    player.connected = false;
    player.disconnectedAtMs = now;
    player.lastSeenMs = now;

    if (player.isHost && this.roomMode === "match") {
      // R-92: promote longest-connected remaining player
      const candidates = [...this.players.values()].filter(
        (p) => p.connected && p.playerId !== player.playerId,
      );
      if (candidates.length > 0) {
        player.isHost = false;
        const nextHost = candidates[0];
        if (nextHost) {
          nextHost.isHost = true;
        }
      }
    }

    this.persistSnapshot();
    if (this.roomMode === "match") {
      if (this.phase === "LOBBY") {
        this.broadcastLobbyState(now);
      } else if (this.phase === "COUNTDOWN") {
        if (!(await this.tryAdvanceFromCountdown(now)) && this.phase === "COUNTDOWN") {
          this.broadcastToAll(this.buildPhaseMessage(now));
        }
      }
    }
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    await this.webSocketClose(ws);
  }

  override async alarm(): Promise<void> {
    if (this.roomMode === "echo") {
      return;
    }

    const now = Date.now();
    if (this.expiresAtMs !== null && now >= this.expiresAtMs) {
      for (const socket of this.ctx.getWebSockets()) {
        socket.close(1001, "Room expired");
      }
      this.ctx.storage.sql.exec("DELETE FROM players; DELETE FROM room_meta;");
      this.players.clear();
      this.initialized = false;
      return;
    }

    if (this.phase === "PAUSED" || this.phase === "LOBBY" || this.phase === "ENDED") {
      await this.scheduleNextAlarm(now);
      return;
    }

    await this.ensureMapLoaded();

    if (this.phase === "COUNTDOWN") {
      await this.tryAdvanceFromCountdown(now);
    } else if (this.phase === "HIDE") {
      if (this.phaseEndsAtMs !== null && now >= this.phaseEndsAtMs) {
        await this.enterHuntPhase(now);
      } else {
        this.tickActivePlayers(now);
      }
    } else if (this.phase === "HUNT") {
      if (this.phaseEndsAtMs !== null && now >= this.phaseEndsAtMs) {
        if (this.config?.mode === "hide_seek" && BALANCE.match.overtimeSec > 0) {
          await this.enterOvertimePhase(now);
        } else {
          this.endMatch(this.determineLeaderWinner(), "TIMER_EXPIRED", now);
          return;
        }
      } else {
        this.tickActivePlayers(now);
        this.maybeSendReveal(now);
      }
    } else if (this.phase === "OVERTIME") {
      if (this.phaseEndsAtMs !== null && now >= this.phaseEndsAtMs) {
        this.endMatch("hiders", "TIMER_EXPIRED", now);
        return;
      }
      this.tickActivePlayers(now);
      this.maybeSendReveal(now);
    }

    this.broadcastStateToPlayers(now);
    this.tickCount += 1;
    if (this.tickCount % 10 === 0) {
      this.persistSnapshot();
    }
    await this.scheduleNextAlarm(now);
  }

  private tickActivePlayers(now: number): void {
    const map = this.loadedMap;

    for (const p of this.players.values()) {
      // R-90 / R-91 disconnect transitions
      if (!p.connected && p.disconnectedAtMs !== null && p.status !== "OUT") {
        const offlineSec = (now - p.disconnectedAtMs) / 1000;
        if (offlineSec >= BALANCE.network.disconnectOutSec) {
          p.status = "OUT";
          p.alive = false;
          p.eliminatedAtMs = now;
          this.broadcastToAll({
            t: "ELIMINATED",
            victimId: p.playerId,
            killerName: null,
            reason: "DISCONNECT",
            respawnAt: null,
          });
          continue;
        }
        if (offlineSec >= BALANCE.network.disconnectAwaySec) {
          p.status = "AWAY";
        }
      }

      if (!p.alive) {
        if (
          p.respawnAtMs !== null &&
          p.status !== "OUT" &&
          (this.phase === "HUNT" || this.phase === "OVERTIME") &&
          now >= p.respawnAtMs
        ) {
          const roleBal = BALANCE.roles[p.role];
          p.alive = true;
          p.hp = roleBal.hp;
          // R-71: respawn restores full HP, full ammo, and spawn protection
          p.weapons = {
            rifle: { mag: BALANCE.weapons.rifle.magSize, reserve: roleBal.reserveAmmo.rifle },
            sidearm: { mag: BALANCE.weapons.sidearm.magSize, reserve: roleBal.reserveAmmo.sidearm },
          };
          p.respawnAtMs = null;
          p.eliminatedAtMs = null;
          p.spawnProtectedUntilMs = now + BALANCE.respawn.spawnProtectionSec * 1000;
          p.reloading = false;
          p.reloadEndsAtMs = null;
          p.reloadSlot = null;
          p.recentShotTsMs = [];
          p.healingEndsAtMs = null;
          p.swapUntil = 0;
          p.zoneGraceType = null;
          p.zoneGraceEndsAt = null;
        }
        continue;
      }

      this.settleReloadIfDone(p, now);
      this.settleHealingIfDone(p, now);

      // R-94: GPS staleness check (> 10 s without POS)
      if (
        p.lastPosServerTs !== null &&
        now - p.lastPosServerTs > BALANCE.hitValidation.maxGpsAgeMs
      ) {
        p.gpsLost = true;
      }

      p.posRateMs = this.computeAdaptivePosRateMs(p);

      // Zone rules (R-60..R-64, R-S2)
      if (!p.pos || !map) continue;
      p.zoneType = findZoneTypeAt(map.flat, p.pos, this.config?.scope);

      if (this.phase === "HIDE" || this.phase === "HUNT" || this.phase === "OVERTIME") {
        if (p.zoneType === "restricted" || p.zoneType === null) {
          this.applyGraceDamage(
            p,
            "restricted",
            BALANCE.zones.restricted.graceSec,
            BALANCE.zones.restricted.damagePerSec,
            0,
            now,
          );
        } else if (
          this.phase === "HIDE" &&
          this.config?.mode === "hide_seek" &&
          p.role === "finder" &&
          p.zoneType !== "start"
        ) {
          this.applyGraceDamage(
            p,
            "start",
            BALANCE.zones.startZoneExitDuringHide.graceSec,
            BALANCE.zones.startZoneExitDuringHide.damagePerSec,
            BALANCE.zones.startZoneExitDuringHide.hpFloor,
            now,
          );
        } else {
          p.zoneGraceType = null;
          p.zoneGraceEndsAt = null;
        }
      }
    }

    // R-63: Small Area shrinking play circle
    if ((this.phase === "HUNT" || this.phase === "OVERTIME") && this.shrink && map) {
      const warnMs = BALANCE.zones.shrink.warnSec * 1000;
      if (!this.shrink.warned && now >= this.shrink.nextShrinkAt - warnMs) {
        this.shrink.warned = true;
        this.broadcastToAll({
          t: "ZONE_WARN",
          zoneType: "shrink",
          graceMs: Math.max(0, this.shrink.nextShrinkAt - now),
          endsAt: this.shrink.nextShrinkAt,
        });
      }
      if (now >= this.shrink.nextShrinkAt) {
        this.shrink.radiusM = Math.max(
          BALANCE.zones.shrink.minRadiusM,
          Math.round(this.shrink.radiusM * BALANCE.zones.shrink.radiusFactor),
        );
        this.shrink.nextShrinkAt = now + BALANCE.zones.shrink.intervalSec * 1000;
        this.shrink.warned = false;
      }

      const centerLocal = toLocalMeters(map.flat.origin, {
        lat: this.shrink.centerLat,
        lng: this.shrink.centerLng,
      });
      for (const p of this.players.values()) {
        if (!p.alive || !p.pos) continue;
        const pLocal = toLocalMeters(map.flat.origin, p.pos);
        if (distanceM(centerLocal, pLocal) > this.shrink.radiusM) {
          const prevHp = p.hp;
          p.hp = Math.max(0, p.hp - BALANCE.zones.shrink.outsideDamagePerSec);
          if (BALANCE.items.health_kit.cancelOnDamage && p.hp < prevHp) {
            p.healingEndsAtMs = null;
          }
          if (p.hp === 0) {
            this.eliminatePlayer(p, "OUT_OF_BOUNDS", now);
          }
        }
      }
    }

    this.checkHideSeekWinCondition(now);
  }

  private applyGraceDamage(
    player: PlayerState,
    kind: "restricted" | "start",
    graceSec: number,
    damagePerSec: number,
    hpFloor: number,
    now: number,
  ): void {
    if (player.zoneGraceType !== kind || player.zoneGraceEndsAt === null) {
      player.zoneGraceType = kind;
      player.zoneGraceEndsAt = now + graceSec * 1000;
      this.sendToPlayer(player.playerId, {
        t: "ZONE_WARN",
        zoneType: kind,
        graceMs: graceSec * 1000,
        endsAt: player.zoneGraceEndsAt,
      });
      return;
    }

    if (now >= player.zoneGraceEndsAt) {
      const prevHp = player.hp;
      player.hp = Math.max(hpFloor, player.hp - damagePerSec);
      if (BALANCE.items.health_kit.cancelOnDamage && player.hp < prevHp) {
        player.healingEndsAtMs = null;
      }
      if (player.hp === 0 && hpFloor === 0) {
        this.eliminatePlayer(player, "OUT_OF_BOUNDS", now);
      }
    }
  }

  private eliminatePlayer(
    player: PlayerState,
    reason: "SHOT" | "OUT_OF_BOUNDS" | "DISCONNECT" | "KICKED",
    now: number,
    killerName: string | null = null,
    killMeta?: { weapon?: WeaponKey; head?: boolean; distanceM?: number },
  ): void {
    player.alive = false;
    player.deaths += 1;
    player.eliminatedAtMs = now;
    player.reloading = false;
    player.reloadEndsAtMs = null;
    player.reloadSlot = null;
    player.healingEndsAtMs = null;

    let respawnAt: number | null = null;
    if (
      (reason === "SHOT" || reason === "OUT_OF_BOUNDS") &&
      player.status !== "OUT" &&
      (this.phase === "HUNT" || this.phase === "OVERTIME")
    ) {
      const respawnSec =
        this.config?.mode === "team_battle"
          ? BALANCE.respawn.teamBattleSec
          : this.config?.mode === "solo"
            ? BALANCE.respawn.soloSec
            : null;
      if (respawnSec !== null) {
        respawnAt = now + respawnSec * 1000;
      }
    }
    player.respawnAtMs = respawnAt;

    this.broadcastToAll({
      t: "ELIMINATED",
      victimId: player.playerId,
      killerName,
      reason,
      respawnAt,
      ...(killMeta?.weapon !== undefined ? { weapon: killMeta.weapon } : {}),
      ...(killMeta?.head !== undefined ? { head: killMeta.head } : {}),
      ...(killMeta?.distanceM !== undefined ? { distanceM: killMeta.distanceM } : {}),
    });
  }

  private checkHideSeekWinCondition(now: number): void {
    if (
      this.config?.mode !== "hide_seek" ||
      (this.phase !== "HIDE" && this.phase !== "HUNT" && this.phase !== "OVERTIME")
    ) {
      return;
    }
    const hidersAlive = [...this.players.values()].some((p) => p.role === "hider" && p.alive);
    if (!hidersAlive) {
      this.endMatch("finders", "ALL_HIDERS_OUT", now);
    }
  }

  private determineLeaderWinner(): string {
    if (this.config?.mode === "hide_seek") {
      const hidersAlive = [...this.players.values()].some((p) => p.role === "hider" && p.alive);
      return hidersAlive ? "hiders" : "finders";
    }
    if (this.config?.mode === "team_battle") {
      let red = 0;
      let blue = 0;
      for (const p of this.players.values()) {
        if (p.team === "red") red += p.kills;
        if (p.team === "blue") blue += p.kills;
      }
      if (red === blue) return "draw";
      return red > blue ? "red" : "blue";
    }
    let leader: PlayerState | null = null;
    for (const p of this.players.values()) {
      if (!leader) {
        leader = p;
        continue;
      }
      // R-82: most kills -> fewer deaths -> earlier last kill
      const moreKills = p.kills > leader.kills;
      const fewerDeaths = p.kills === leader.kills && p.deaths < leader.deaths;
      const earlierLastKill =
        p.kills === leader.kills &&
        p.deaths === leader.deaths &&
        (p.lastKillAtMs ?? Number.POSITIVE_INFINITY) <
          (leader.lastKillAtMs ?? Number.POSITIVE_INFINITY);
      if (moreKills || fewerDeaths || earlierLastKill) {
        leader = p;
      }
    }
    return leader?.playerId ?? "none";
  }

  private endMatch(winner: string, reason: string, now: number): void {
    if (this.phase === "ENDED") {
      return;
    }
    this.phase = "ENDED";
    this.phaseEndsAtMs = null;
    this.nextRevealAtMs = null;
    this.pausedFrom = null;
    this.pausedAtMs = null;
    this.pausedBy = null;
    this.pauseReason = null;
    const matchStart = this.matchStartedAtMs ?? now;

    const stats = [...this.players.values()].map((p) => ({
      id: p.playerId,
      name: p.name,
      role: p.role,
      team: p.team,
      kills: p.kills,
      deaths: p.deaths,
      shots: p.shots,
      hits: p.hits,
      damage: p.damage,
      survivedSeconds: Math.max(0, Math.round(((p.eliminatedAtMs ?? now) - matchStart) / 1000)),
    }));

    this.recordMatchEvent("phase", { phase: "ENDED", winner, reason }, now);

    this.persistSnapshot();
    this.broadcastPhase(now);
    this.broadcastToAll({
      t: "MATCH_END",
      reason,
      winner,
      testMatch: this.config?.testMatch ?? false,
      stats,
      serverTs: now,
    });

    if (this.config && this.roomMode === "match") {
      const configSnap = this.config;
      const loaded = this.loadedMap;
      const roomCode = this.roomCode;
      const eventsSnap = [...this.matchEvents];
      this.ctx.waitUntil(
        persistMatchSummary(this.env, {
          roomCode,
          config: configSnap,
          mapName: loaded?.raw.meta.id ?? configSnap.mapId,
          mapVersion: loaded?.raw.meta.version ?? "0.1.0",
          mapGeoJson: loaded?.raw ?? { type: "FeatureCollection", features: [] },
          startedAtMs: matchStart,
          endedAtMs: now,
          winner,
          players: stats,
          events: eventsSnap,
        }).catch((err) => {
          console.error("Failed to persist match summary to Supabase:", err);
        }),
      );
    }
  }

  private maybeSendReveal(now: number): void {
    if (this.config?.mode !== "hide_seek" || this.nextRevealAtMs === null) {
      return;
    }
    if (now < this.nextRevealAtMs) {
      return;
    }

    this.revealSeq += 1;
    const intervalSec =
      this.phase === "OVERTIME" ? BALANCE.reveal.overtimeEverySec : this.config.revealEverySec;
    this.nextRevealAtMs = now + intervalSec * 1000;

    const expiresAt = now + BALANCE.reveal.visibleSec * 1000;
    const ghostUntil = expiresAt + BALANCE.reveal.ghostSec * 1000;

    const hiderCircles: RevealCircle[] = [];
    const finderCircles: RevealCircle[] = [];

    for (const p of this.players.values()) {
      if (!p.alive || !p.pos) continue;
      if (p.role === "hider") {
        // R-31: exclude live Hiders inside a Safe zone
        if (BALANCE.reveal.excludeSafeZone && p.zoneType === "safe") {
          continue;
        }
        const offset = randomOffsetWithinRadius(p.pos, BALANCE.reveal.jitterM);
        hiderCircles.push({
          id: `rev-${this.revealSeq}-${p.playerId}`,
          kind: "hider_ping",
          lat: offset.lat,
          lng: offset.lng,
          radiusM: BALANCE.reveal.radiusM,
          expiresAt,
          ghostUntil,
        });
      } else if (p.role === "finder" && this.config.hiderSeesFinders) {
        const offset = randomOffsetWithinRadius(p.pos, BALANCE.reveal.radarBlurM * 0.5);
        finderCircles.push({
          id: `rad-${this.revealSeq}-${p.playerId}`,
          kind: "finder_radar",
          lat: offset.lat,
          lng: offset.lng,
          radiusM: BALANCE.reveal.radarBlurM,
          expiresAt,
          ghostUntil,
        });
      }
    }

    for (const socket of this.ctx.getWebSockets()) {
      if (socket.readyState !== WebSocket.OPEN) continue;
      const att = socket.deserializeAttachment() as SocketAttachment | null;
      if (!att?.joined || !att.playerId) continue;
      const recipient = this.players.get(att.playerId);
      if (!recipient) continue;

      if (!recipient.alive) {
        this.sendMessage(socket, {
          t: "REVEAL",
          circles: [...hiderCircles, ...finderCircles],
          serverTs: now,
        });
      } else if (recipient.role === "finder") {
        this.sendMessage(socket, { t: "REVEAL", circles: hiderCircles, serverTs: now });
      } else if (recipient.role === "hider" && this.config.hiderSeesFinders) {
        this.sendMessage(socket, { t: "REVEAL", circles: finderCircles, serverTs: now });
      }
    }

    this.recordMatchEvent(
      "reveal",
      { seq: this.revealSeq, hiderPings: hiderCircles.length, finderPings: finderCircles.length },
      now,
    );
  }

  private buildStateForPlayer(player: PlayerState, now: number): ServerMessage {
    this.settleHealingIfDone(player, now);
    const activeId: WeaponKey = player.activeSlot === 1 ? "rifle" : "sidearm";
    const otherId: WeaponKey = player.activeSlot === 1 ? "sidearm" : "rifle";
    const activeWep = player.weapons[activeId];
    const otherWep = player.weapons[otherId];

    const teammates = [...this.players.values()]
      .filter(
        (other) =>
          other.playerId !== player.playerId &&
          !this.areEnemies(player, other) &&
          other.pos !== null,
      )
      .map((other) => ({
        id: other.playerId,
        name: other.name,
        lat: other.pos?.lat ?? 0,
        lng: other.pos?.lng ?? 0,
        alive: other.alive,
        hp: other.hp,
      }));

    let findersAlive = 0;
    let hidersAlive = 0;
    let leaderKills = 0;
    const teamKills: Record<string, number> = {};
    for (const p of this.players.values()) {
      if (p.role === "finder" && p.alive) findersAlive += 1;
      if (p.role === "hider" && p.alive) hidersAlive += 1;
      if (p.kills > leaderKills) leaderKills = p.kills;
      teamKills[p.team] = (teamKills[p.team] ?? 0) + p.kills;
    }

    const hostAlerts: HostPlayerAlert[] | undefined = player.isHost
      ? [...this.players.values()].map((p) => ({
          playerId: p.playerId,
          name: p.name,
          status: p.status,
          aiOffline: p.aiOffline,
          gpsLost: p.gpsLost,
          ...(p.antiCheatFlag ? { antiCheatFlag: p.antiCheatFlag } : {}),
        }))
      : undefined;

    // R-34: spectators ONLY see exact enemy positions; never active players
    const spectatePlayers: SpectatePlayer[] | undefined = !player.alive
      ? [...this.players.values()]
          .filter((p) => p.pos !== null)
          .map((p) => ({
            id: p.playerId,
            name: p.name,
            role: p.role,
            team: p.team,
            lat: p.pos?.lat ?? 0,
            lng: p.pos?.lng ?? 0,
            hp: p.hp,
            alive: p.alive,
          }))
      : undefined;

    return {
      t: "STATE",
      hp: player.hp,
      alive: player.alive,
      weapon: {
        slot: player.activeSlot,
        id: activeId,
        fireMode: BALANCE.weapons[activeId].fireMode,
        mag: activeWep.mag,
        reserve: activeWep.reserve,
        reloading: player.reloading,
        reloadEndsAt: player.reloading ? player.reloadEndsAtMs : null,
        swapUntil: player.swapUntil,
      },
      other: {
        id: otherId,
        mag: otherWep.mag,
        reserve: otherWep.reserve,
      },
      score: {
        kills: player.kills,
        deaths: player.deaths,
        ...(this.config?.mode === "hide_seek"
          ? { alive: { finders: findersAlive, hiders: hidersAlive } }
          : this.config?.mode === "team_battle"
            ? { teamKills }
            : { leaderKills }),
      },
      items: player.items,
      posRateMs: player.posRateMs,
      nextRevealAt: this.getPublicNextRevealAt(),
      zoneFlags: {
        currentZoneType: player.zoneType,
        inGrace: player.zoneGraceEndsAt !== null,
        graceEndsAt: player.zoneGraceEndsAt,
      },
      role: player.role,
      team: player.team,
      teammates,
      ...(this.shrink
        ? {
            shrinkCircle: {
              lat: this.shrink.centerLat,
              lng: this.shrink.centerLng,
              radiusM: this.shrink.radiusM,
              nextShrinkAt: this.shrink.nextShrinkAt,
            },
          }
        : {}),
      ...(hostAlerts ? { hostAlerts } : {}),
      ...(spectatePlayers ? { spectatePlayers } : {}),
      serverTs: now,
    };
  }

  private broadcastStateToPlayers(now: number): void {
    for (const socket of this.ctx.getWebSockets()) {
      if (socket.readyState !== WebSocket.OPEN) continue;
      const att = socket.deserializeAttachment() as SocketAttachment | null;
      if (!att?.joined || !att.playerId) continue;
      const p = this.players.get(att.playerId);
      if (!p) continue;
      this.sendMessage(socket, this.buildStateForPlayer(p, now));
    }
  }

  private broadcastLobbyState(now: number): void {
    if (!this.config) return;
    const host = [...this.players.values()].find((p) => p.isHost);
    const hostId = host?.playerId ?? [...this.players.values()][0]?.playerId ?? "";

    for (const socket of this.ctx.getWebSockets()) {
      if (socket.readyState !== WebSocket.OPEN) continue;
      const att = socket.deserializeAttachment() as SocketAttachment | null;
      if (!att?.joined || !att.playerId) continue;
      const recipient = this.players.get(att.playerId);
      const isRecipientHost = Boolean(recipient?.isHost);

      const players: LobbyPlayerView[] = [...this.players.values()].map((p) => ({
        id: p.playerId,
        name: p.name,
        isHost: p.isHost,
        ready: p.ready,
        rulesAck: p.rulesAck,
        connected: p.connected,
        status: p.status,
        ...(isRecipientHost ? { aiOffline: p.aiOffline, gpsLost: p.gpsLost } : {}),
      }));

      this.sendMessage(socket, {
        t: "LOBBY_STATE",
        roomCode: this.roomCode,
        hostId,
        players,
        config: this.config,
        serverTs: now,
      });
    }
  }

  private getPublicNextRevealAt(): number | null {
    if (this.config?.mode !== "hide_seek") {
      return null;
    }
    const activePhase = this.phase === "PAUSED" ? this.pausedFrom : this.phase;
    if (activePhase !== "HUNT" && activePhase !== "OVERTIME") {
      return null;
    }
    return this.nextRevealAtMs;
  }

  private getCountdownCounts(): { ackCount: number; playerCount: number } {
    let playerCount = 0;
    let ackCount = 0;
    for (const p of this.players.values()) {
      if (!p.connected) continue;
      playerCount += 1;
      if (p.rulesAck) ackCount += 1;
    }
    return { ackCount, playerCount };
  }

  private buildPhaseMessage(now: number, waitingForAck?: string[]): ServerMessage {
    const isCountdown =
      this.phase === "COUNTDOWN" || (this.phase === "PAUSED" && this.pausedFrom === "COUNTDOWN");
    const counts = isCountdown ? this.getCountdownCounts() : null;
    return {
      t: "PHASE",
      phase: this.phase,
      endsAt: this.phase === "PAUSED" ? null : this.phaseEndsAtMs,
      nextRevealAt: this.getPublicNextRevealAt(),
      serverTs: now,
      ...(counts ? counts : {}),
      ...(waitingForAck && waitingForAck.length > 0 ? { waitingForAck } : {}),
      ...(this.phase === "PAUSED" && this.pausedFrom
        ? {
            pausedFrom: this.pausedFrom,
            by: this.pausedBy ?? "Host",
            reason: this.pauseReason ?? "HOST_PAUSED",
            pausedAt: this.pausedAtMs ?? now,
          }
        : {}),
    };
  }

  private broadcastPhase(now: number): void {
    if (this.phase !== "LOBBY" && this.phase !== "ENDED") {
      this.recordMatchEvent(
        "phase",
        {
          phase: this.phase,
          ...(this.phase === "PAUSED" ? { by: this.pausedBy, reason: this.pauseReason } : {}),
        },
        now,
      );
    }
    this.broadcastToAll(this.buildPhaseMessage(now));
  }

  private sendPostJoinSync(ws: WebSocket, player: PlayerState, now: number): void {
    if (this.roomMode !== "match") {
      return;
    }
    if (this.phase === "LOBBY") {
      this.broadcastLobbyState(now);
      return;
    }
    this.sendMessage(ws, this.buildPhaseMessage(now));
    this.sendMessage(ws, this.buildStateForPlayer(player, now));
  }

  private getAttachment(ws: WebSocket): SocketAttachment {
    const raw = ws.deserializeAttachment() as SocketAttachment | null;
    if (raw) return raw;
    return {
      playerId: null,
      joined: false,
      closing: false,
      msgWindowStartMs: Date.now(),
      msgCount: 0,
    };
  }

  private closePreviousSockets(playerId: string, currentWs: WebSocket): void {
    for (const socket of this.ctx.getWebSockets()) {
      if (socket === currentWs) continue;
      const other = socket.deserializeAttachment() as SocketAttachment | null;
      if (other?.playerId === playerId) {
        socket.close(1000, "Replaced by reconnect");
      }
    }
  }

  private kickPlayerSockets(playerId: string, msg: string): void {
    for (const socket of this.ctx.getWebSockets()) {
      const att = socket.deserializeAttachment() as SocketAttachment | null;
      if (att?.playerId === playerId) {
        this.sendErrorAndClose(socket, "KICKED", msg);
      }
    }
  }

  private async attachAndSendJoinOk(
    ws: WebSocket,
    attachment: SocketAttachment,
    player: PlayerState,
    serverTs: number,
  ): Promise<void> {
    const nextAttachment: SocketAttachment = {
      ...attachment,
      playerId: player.playerId,
      joined: true,
    };
    ws.serializeAttachment(nextAttachment);
    const map = this.roomMode === "match" ? await this.ensureMapLoaded() : null;
    this.sendMessage(ws, {
      t: "JOIN_OK",
      pv: PROTOCOL_VERSION,
      roomCode: this.roomCode || ECHO_ROOM_CODE,
      you: {
        id: player.playerId,
        name: player.name,
        isHost: player.isHost,
      },
      token: player.token,
      serverTs,
      mapHash: map?.mapHash ?? null,
      config: this.roomMode === "match" ? this.config : null,
    });
  }

  private rejectMessage(ws: WebSocket, joined: boolean, code: CloseErrorCode, msg: string): void {
    if (!joined) {
      this.sendErrorAndClose(ws, code, msg);
      return;
    }
    this.sendActionError(ws, code, msg);
  }

  private sendActionError(ws: WebSocket, code: ErrorCode, msg: string): void {
    this.sendMessage(ws, { t: "ERROR", code, msg });
  }

  private sendToPlayer(playerId: string, payload: ServerMessage): void {
    for (const socket of this.ctx.getWebSockets()) {
      if (socket.readyState !== WebSocket.OPEN) continue;
      const att = socket.deserializeAttachment() as SocketAttachment | null;
      if (att?.playerId === playerId) {
        this.sendMessage(socket, payload);
      }
    }
  }

  private broadcastToAll(payload: ServerMessage): void {
    const encoded = JSON.stringify(payload);
    for (const socket of this.ctx.getWebSockets()) {
      if (socket.readyState === WebSocket.OPEN) {
        socket.send(encoded);
      }
    }
  }

  private sendMessage(ws: WebSocket, payload: ServerMessage): void {
    if (ws.readyState !== WebSocket.OPEN) {
      return;
    }
    ws.send(JSON.stringify(payload));
  }

  private sendErrorAndClose(ws: WebSocket, code: CloseErrorCode, msg: string): void {
    const attachment = this.getAttachment(ws);
    if (!attachment.closing) {
      attachment.closing = true;
      ws.serializeAttachment(attachment);
    }
    if (ws.readyState === WebSocket.OPEN) {
      this.sendMessage(ws, { t: "ERROR", code, msg });
      ws.close(closeCodeForError(code), code);
    }
  }
}

export { CLOSE_CODES };
