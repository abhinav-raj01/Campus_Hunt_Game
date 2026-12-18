import { DurableObject } from "cloudflare:workers";
import {
  BALANCE,
  CLOSE_CODES,
  ECHO_ROOM_CODE,
  PROTOCOL_VERSION,
  closeCodeForError,
  parseClientMessage,
  type ErrorCode,
  type ServerMessage,
} from "@campus/shared";
import type { Env } from "./env.js";

interface PlayerRecord {
  playerId: string;
  name: string;
  token: string;
  isHost: boolean;
  connected: boolean;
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

interface RoomMeta {
  initialized: boolean;
  roomCode: string;
  mode: RoomMode;
  createdAtMs: number;
  expiresAtMs: number | null;
}

export class MatchRoom extends DurableObject<Env> {
  private meta: RoomMeta = {
    initialized: false,
    roomCode: "",
    mode: "match",
    createdAtMs: 0,
    expiresAtMs: null,
  };
  private players = new Map<string, PlayerRecord>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    void ctx.blockConcurrencyWhile(async () => {
      this.initSchema();
      this.loadStateFromSql();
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

  private loadStateFromSql(): void {
    const metaRows = this.ctx.storage.sql
      .exec<{ key: string; value: string }>("SELECT key, value FROM room_meta")
      .toArray();
    const metaMap = new Map(metaRows.map((row) => [row.key, row.value]));

    if (metaMap.get("initialized") === "1") {
      const expiresRaw = metaMap.get("expiresAtMs");
      this.meta = {
        initialized: true,
        roomCode: metaMap.get("roomCode") ?? "",
        mode: metaMap.get("mode") === "echo" ? "echo" : "match",
        createdAtMs: Number(metaMap.get("createdAtMs") ?? "0"),
        expiresAtMs: expiresRaw ? Number(expiresRaw) : null,
      };
    }

    const playerRows = this.ctx.storage.sql
      .exec<{
        player_id: string;
        name: string;
        token: string;
        is_host: number;
        connected: number;
        last_seen_ms: number;
      }>("SELECT player_id, name, token, is_host, connected, last_seen_ms FROM players")
      .toArray();

    this.players.clear();
    for (const row of playerRows) {
      this.players.set(row.player_id, {
        playerId: row.player_id,
        name: row.name,
        token: row.token,
        isHost: row.is_host === 1,
        connected: row.connected === 1,
        lastSeenMs: row.last_seen_ms,
      });
    }
  }

  private setMetaKey(key: string, value: string): void {
    this.ctx.storage.sql.exec(
      "INSERT INTO room_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      key,
      value,
    );
  }

  private saveMeta(meta: RoomMeta): void {
    this.meta = meta;
    this.setMetaKey("initialized", meta.initialized ? "1" : "0");
    this.setMetaKey("roomCode", meta.roomCode);
    this.setMetaKey("mode", meta.mode);
    this.setMetaKey("createdAtMs", String(meta.createdAtMs));
    if (meta.expiresAtMs !== null) {
      this.setMetaKey("expiresAtMs", String(meta.expiresAtMs));
    }
  }

  private upsertPlayer(player: PlayerRecord): void {
    this.players.set(player.playerId, player);
    this.ctx.storage.sql.exec(
      `INSERT INTO players (player_id, name, token, is_host, connected, last_seen_ms)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(player_id) DO UPDATE SET
         name = excluded.name,
         token = excluded.token,
         is_host = excluded.is_host,
         connected = excluded.connected,
         last_seen_ms = excluded.last_seen_ms`,
      player.playerId,
      player.name,
      player.token,
      player.isHost ? 1 : 0,
      player.connected ? 1 : 0,
      player.lastSeenMs,
    );
  }

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "POST" && url.pathname === "/internal/init") {
      const body = (await request.json()) as {
        roomCode: string;
        mode?: RoomMode;
        expiresAtMs: number;
      };
      const now = Date.now();
      this.saveMeta({
        initialized: true,
        roomCode: body.roomCode,
        mode: body.mode ?? "match",
        createdAtMs: now,
        expiresAtMs: body.expiresAtMs,
      });
      await this.ctx.storage.setAlarm(body.expiresAtMs);
      return Response.json({ ok: true, roomCode: body.roomCode, expiresAtMs: body.expiresAtMs });
    }

    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Expected WebSocket upgrade", { status: 426 });
    }

    const roomCode = (request.headers.get("X-Room-Code") ?? "").toUpperCase();
    if (roomCode === ECHO_ROOM_CODE && !this.meta.initialized) {
      this.saveMeta({
        initialized: true,
        roomCode: ECHO_ROOM_CODE,
        mode: "echo",
        createdAtMs: Date.now(),
        expiresAtMs: null,
      });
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

    const isExpired = this.meta.expiresAtMs !== null && Date.now() > this.meta.expiresAtMs;
    if (!this.meta.initialized || isExpired) {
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

      if (!this.meta.initialized) {
        this.sendErrorAndClose(ws, "ROOM_NOT_FOUND", "Room not found");
        return;
      }

      const existing = this.players.get(msg.playerId);

      if (msg.token !== null) {
        if (!existing || existing.token !== msg.token) {
          this.sendErrorAndClose(ws, "BAD_MESSAGE", "Invalid resume token");
          return;
        }
        this.closePreviousSockets(msg.playerId, ws);
        const updated: PlayerRecord = {
          ...existing,
          name: msg.name,
          connected: true,
          lastSeenMs: now,
        };
        this.upsertPlayer(updated);
        this.attachAndSendJoinOk(ws, attachment, updated, now);
        return;
      }

      if (existing) {
        const allowRejoinWithoutToken = this.meta.mode === "echo" && !existing.connected;
        if (!allowRejoinWithoutToken) {
          this.sendErrorAndClose(ws, "BAD_MESSAGE", "Player already exists; resume token required");
          return;
        }
      } else if (this.players.size >= BALANCE.match.maxPlayersPerRoom) {
        this.sendErrorAndClose(ws, "ROOM_FULL", "Room is full");
        return;
      }

      const player: PlayerRecord = {
        playerId: msg.playerId,
        name: msg.name,
        token: crypto.randomUUID(),
        isHost: existing ? existing.isHost : this.players.size === 0,
        connected: true,
        lastSeenMs: now,
      };
      this.upsertPlayer(player);
      this.attachAndSendJoinOk(ws, attachment, player, now);
      return;
    }

    const player = attachment.playerId ? this.players.get(attachment.playerId) : undefined;
    if (player) {
      player.lastSeenMs = now;
      this.upsertPlayer(player);
    }

    switch (msg.t) {
      case "HELLO":
        this.sendMessage(ws, {
          t: "ERROR",
          code: "BAD_MESSAGE",
          msg: "Already joined this room",
        });
        return;
      case "PING":
        this.sendMessage(ws, {
          t: "PONG",
          id: msg.id,
          clientTs: msg.clientTs,
          serverTs: now,
        });
        return;
      case "ECHO":
        if (this.meta.mode !== "echo") {
          this.sendMessage(ws, {
            t: "ERROR",
            code: "BAD_MESSAGE",
            msg: "ECHO is only enabled in Week-0 echo rooms",
          });
          return;
        }
        this.sendMessage(ws, {
          t: "ECHO",
          data: msg.data,
          serverTs: now,
        });
        return;
      case "FIRE":
      case "SWAP_WEAPON":
      case "PASS_ITEM":
        this.sendMessage(ws, {
          t: "ERROR",
          code: "BAD_MESSAGE",
          msg: `${msg.t} is not active in Week-0 echo mode`,
        });
        return;
    }
  }

  override async webSocketClose(ws: WebSocket): Promise<void> {
    const attachment = this.getAttachment(ws);
    if (attachment.playerId) {
      const player = this.players.get(attachment.playerId);
      if (player) {
        this.upsertPlayer({
          ...player,
          connected: false,
          lastSeenMs: Date.now(),
        });
      }
    }
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    await this.webSocketClose(ws);
  }

  override async alarm(): Promise<void> {
    if (this.meta.mode === "echo") {
      return;
    }
    if (this.meta.expiresAtMs !== null && Date.now() >= this.meta.expiresAtMs) {
      for (const socket of this.ctx.getWebSockets()) {
        socket.close(1001, "Room expired");
      }
      this.ctx.storage.sql.exec("DELETE FROM players; DELETE FROM room_meta;");
      this.players.clear();
      this.meta = {
        initialized: false,
        roomCode: "",
        mode: "match",
        createdAtMs: 0,
        expiresAtMs: null,
      };
    }
  }

  private getAttachment(ws: WebSocket): SocketAttachment {
    const raw = ws.deserializeAttachment() as SocketAttachment | null;
    if (raw) {
      return raw;
    }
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
      if (socket === currentWs) {
        continue;
      }
      const other = socket.deserializeAttachment() as SocketAttachment | null;
      if (other?.playerId === playerId) {
        socket.close(1000, "Replaced by reconnect");
      }
    }
  }

  private attachAndSendJoinOk(
    ws: WebSocket,
    attachment: SocketAttachment,
    player: PlayerRecord,
    serverTs: number,
  ): void {
    const nextAttachment: SocketAttachment = {
      ...attachment,
      playerId: player.playerId,
      joined: true,
    };
    ws.serializeAttachment(nextAttachment);
    this.sendMessage(ws, {
      t: "JOIN_OK",
      pv: PROTOCOL_VERSION,
      roomCode: this.meta.roomCode || ECHO_ROOM_CODE,
      you: {
        id: player.playerId,
        name: player.name,
        isHost: player.isHost,
      },
      token: player.token,
      serverTs,
      mapHash: null,
      config: null,
    });
  }

  private rejectMessage(ws: WebSocket, joined: boolean, code: ErrorCode, msg: string): void {
    if (!joined) {
      this.sendErrorAndClose(ws, code, msg);
      return;
    }
    this.sendMessage(ws, { t: "ERROR", code, msg });
  }

  private sendMessage(ws: WebSocket, payload: ServerMessage): void {
    if (ws.readyState !== WebSocket.OPEN) {
      return;
    }
    ws.send(JSON.stringify(payload));
  }

  private sendErrorAndClose(ws: WebSocket, code: ErrorCode, msg: string): void {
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
