import { Hono } from "hono";
import {
  BALANCE,
  ECHO_ROOM_CODE,
  PROTOCOL_VERSION,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
} from "@campus/shared";
import { buildCorsHeaders, isOriginAllowed } from "./cors.js";
import type { Env } from "./env.js";
import { runDailySupabaseMaintenance } from "./supabase.js";

export { MatchRoom } from "./matchRoom.js";

const ROOM_CODE_REGEX = /^[A-Z0-9]{6}$/;

function generateRoomCode(): string {
  const bytes = new Uint8Array(ROOM_CODE_LENGTH);
  for (;;) {
    crypto.getRandomValues(bytes);
    let code = "";
    for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
      const byte = bytes[i] ?? 0;
      code += ROOM_CODE_ALPHABET[byte % ROOM_CODE_ALPHABET.length];
    }
    if (code !== ECHO_ROOM_CODE) {
      return code;
    }
  }
}

const app = new Hono<{ Bindings: Env }>();

app.use("/api/*", async (c, next) => {
  const origin = c.req.header("Origin");

  if (c.req.method === "OPTIONS") {
    if (!origin || !isOriginAllowed(origin, c.env.ALLOWED_ORIGINS)) {
      return c.text("Origin not allowed", 403);
    }
    return new Response(null, { status: 204, headers: buildCorsHeaders(origin) });
  }

  if (origin) {
    if (!isOriginAllowed(origin, c.env.ALLOWED_ORIGINS)) {
      return c.text("Origin not allowed", 403);
    }
  }

  await next();

  if (origin && c.res.status !== 101) {
    const cors = buildCorsHeaders(origin);
    for (const [key, value] of Object.entries(cors)) {
      c.res.headers.set(key, value);
    }
  }
});

app.get("/api/health", (c) => {
  return c.json({
    ok: true,
    service: "campus-game-api",
    protocolVersion: PROTOCOL_VERSION,
    serverTs: Date.now(),
  });
});

app.post("/api/rooms", async (c) => {
  const roomCode = generateRoomCode();
  const expiresAtMs = Date.now() + BALANCE.match.roomTtlHours * 3600 * 1000;
  const id = c.env.MATCH_ROOM.idFromName(roomCode);
  const stub = c.env.MATCH_ROOM.get(id);

  await stub.fetch("https://room/internal/init", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ roomCode, mode: "match", expiresAtMs }),
  });

  return c.json({ roomCode, expiresAt: expiresAtMs }, 201);
});

app.get("/api/rooms/:code/ws", async (c) => {
  if (c.req.header("Upgrade")?.toLowerCase() !== "websocket") {
    return c.text("Expected WebSocket upgrade", 426);
  }

  const roomCode = c.req.param("code").toUpperCase();
  if (!ROOM_CODE_REGEX.test(roomCode)) {
    return c.json({ error: "Invalid room code" }, 400);
  }

  const id = c.env.MATCH_ROOM.idFromName(roomCode);
  const stub = c.env.MATCH_ROOM.get(id);

  const headers = new Headers(c.req.raw.headers);
  headers.set("X-Room-Code", roomCode);

  return stub.fetch(
    new Request(c.req.raw.url, {
      method: c.req.raw.method,
      headers,
    }),
  );
});

export default {
  fetch: app.fetch,
  async scheduled(
    controller: ScheduledController,
    env: Env,
    _ctx: ExecutionContext,
  ): Promise<void> {
    await runDailySupabaseMaintenance(env, controller.scheduledTime);
  },
};
