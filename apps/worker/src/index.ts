import { Hono } from "hono";
import {
  BALANCE,
  ECHO_ROOM_CODE,
  PROTOCOL_VERSION,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  parseCreateRoomBody,
  validateRoomConfigRanges,
  type CreateRoomBody,
  type RoomConfig,
} from "@campus/shared";
import { buildCorsHeaders, isLeaderboardOriginAllowed, isOriginAllowed } from "./cors.js";
import type { Env } from "./env.js";
import { staticMapLoader } from "./mapLoader.js";
import {
  fetchLeaderboard,
  runDailySupabaseMaintenance,
  type LeaderboardEntry,
} from "./supabase.js";

export { MatchRoom } from "./matchRoom.js";

const ROOM_CODE_REGEX = /^[A-Z0-9]{6}$/;
const LEADERBOARD_CACHE_TTL_MS = 60_000;
const LEADERBOARD_RATE_WINDOW_MS = 60_000;
const LEADERBOARD_RATE_LIMIT = 20;
const MAX_RATE_ENTRIES = 1000;

interface LeaderboardCacheEntry {
  cacheKey: string;
  entries: LeaderboardEntry[];
  cachedAt: number;
  expiresAt: number;
}

interface HttpRateBucket {
  windowStartMs: number;
  count: number;
}

let leaderboardCache: LeaderboardCacheEntry | null = null;
const leaderboardRateBuckets = new Map<string, HttpRateBucket>();

/** Test hook to isolate leaderboard cache and rate-limit state across unit tests. */
export function _resetLeaderboardStateForTests(): void {
  leaderboardCache = null;
  leaderboardRateBuckets.clear();
}

function checkHttpRateLimit(
  buckets: Map<string, HttpRateBucket>,
  key: string,
  limit: number,
  windowMs: number,
  now: number,
): { allowed: boolean; retryAfterSec: number } {
  if (buckets.size >= MAX_RATE_ENTRIES) {
    for (const [k, v] of buckets) {
      if (now - v.windowStartMs >= windowMs) {
        buckets.delete(k);
      }
    }
    if (buckets.size >= MAX_RATE_ENTRIES) {
      const oldestKey = buckets.keys().next().value;
      if (oldestKey !== undefined) {
        buckets.delete(oldestKey);
      }
    }
  }

  const existing = buckets.get(key);
  if (!existing || now - existing.windowStartMs >= windowMs) {
    buckets.set(key, { windowStartMs: now, count: 1 });
    return { allowed: true, retryAfterSec: 0 };
  }

  if (existing.count >= limit) {
    const retryAfterSec = Math.max(1, Math.ceil((existing.windowStartMs + windowMs - now) / 1000));
    return { allowed: false, retryAfterSec };
  }

  existing.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}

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

function buildInitialConfig(body: CreateRoomBody): RoomConfig {
  const mode = body?.mode ?? "hide_seek";
  const defaultDuration =
    mode === "team_battle"
      ? BALANCE.modes.team_battle.durationSec
      : mode === "solo"
        ? BALANCE.modes.solo.durationSec
        : BALANCE.match.huntSec;
  const effectiveHuntSec =
    mode === "hide_seek"
      ? (body?.huntSec ?? body?.durationSec ?? defaultDuration)
      : (body?.durationSec ?? body?.huntSec ?? defaultDuration);

  return {
    mode,
    scope: body?.scope ?? "classic",
    mapId: body?.mapId ?? "pilot-v0",
    findersCount: mode === "hide_seek" ? BALANCE.match.hideSeekDefaultFinders : undefined,
    durationSec: effectiveHuntSec,
    hideSec: mode === "hide_seek" ? (body?.hideSec ?? BALANCE.match.hideSec) : 0,
    huntSec: effectiveHuntSec,
    revealEverySec: body?.revealEverySec ?? BALANCE.reveal.everySec,
    hiderSeesFinders: BALANCE.reveal.hiderRadar,
    allowManualAim: body?.allowManualAim ?? BALANCE.fallback.enabled,
    testMatch: body?.testMatch ?? false,
  };
}

const app = new Hono<{ Bindings: Env }>();

app.use("/api/*", async (c, next) => {
  const origin = c.req.header("Origin");
  const isLeaderboard = c.req.path === "/api/leaderboard";
  const originOk = origin
    ? isLeaderboard
      ? isLeaderboardOriginAllowed(origin, c.env.ALLOWED_ORIGINS, c.env.LEADERBOARD_ALLOWED_ORIGINS)
      : isOriginAllowed(origin, c.env.ALLOWED_ORIGINS)
    : false;

  if (c.req.method === "OPTIONS") {
    if (!origin || !originOk) {
      return c.text("Origin not allowed", 403);
    }
    return new Response(null, { status: 204, headers: buildCorsHeaders(origin) });
  }

  if (origin && !originOk) {
    return c.text("Origin not allowed", 403);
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

app.get("/api/maps/:id", async (c) => {
  const mapId = c.req.param("id");
  // Security & privacy (decision #32): only pilot-v0 is public; campus-v1 is room-only and never exposed by HTTP
  if (mapId !== "pilot-v0") {
    return c.json({ error: "Map not found" }, 404);
  }
  const loaded = await staticMapLoader.getMap("pilot-v0");
  if (!loaded) {
    return c.json({ error: "Map not found" }, 404);
  }

  const etag = `"${loaded.mapHash}"`;
  const ifNoneMatch = c.req.header("If-None-Match");
  if (
    ifNoneMatch &&
    ifNoneMatch
      .split(",")
      .some((tag) => tag.trim().replace(/^W\//, "").replace(/^"|"$/g, "") === loaded.mapHash)
  ) {
    c.header("ETag", etag);
    c.header("Cache-Control", "public, max-age=300");
    return c.body(null, 304);
  }

  c.header("ETag", etag);
  c.header("Cache-Control", "public, max-age=300");
  return c.json(loaded.raw, 200);
});

app.get("/api/leaderboard", async (c) => {
  const now = Date.now();
  const clientIp =
    c.req.header("CF-Connecting-IP") ??
    c.req.header("X-Forwarded-For")?.split(",")[0]?.trim() ??
    "unknown";

  const rate = checkHttpRateLimit(
    leaderboardRateBuckets,
    clientIp,
    LEADERBOARD_RATE_LIMIT,
    LEADERBOARD_RATE_WINDOW_MS,
    now,
  );
  if (!rate.allowed) {
    c.header("Retry-After", String(rate.retryAfterSec));
    return c.json({ error: "Rate limit exceeded" }, 429);
  }

  const cacheKey = c.env.SUPABASE_URL?.trim().replace(/\/+$/, "") ?? "";
  if (
    cacheKey &&
    leaderboardCache &&
    leaderboardCache.cacheKey === cacheKey &&
    now < leaderboardCache.expiresAt
  ) {
    c.header("Cache-Control", "public, max-age=60");
    return c.json({ entries: leaderboardCache.entries, cachedAt: leaderboardCache.cachedAt }, 200);
  }

  try {
    const result = await fetchLeaderboard(c.env);
    if (!result.configured) {
      return c.json({ error: "Leaderboard unavailable" }, 503);
    }
    leaderboardCache = {
      cacheKey,
      entries: result.entries,
      cachedAt: now,
      expiresAt: now + LEADERBOARD_CACHE_TTL_MS,
    };
    c.header("Cache-Control", "public, max-age=60");
    return c.json({ entries: result.entries, cachedAt: now }, 200);
  } catch (err) {
    console.error("Failed to fetch Supabase leaderboard:", err);
    return c.json({ error: "Leaderboard unavailable" }, 503);
  }
});

app.post("/api/rooms", async (c) => {
  let rawBody: unknown = undefined;
  const contentLength = c.req.header("Content-Length");
  if (contentLength && Number(contentLength) > 0) {
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON body" }, 400);
    }
  } else {
    const text = await c.req.text();
    if (text.trim().length > 0) {
      try {
        rawBody = JSON.parse(text);
      } catch {
        return c.json({ error: "Invalid JSON body" }, 400);
      }
    }
  }

  const parsedBody = parseCreateRoomBody(rawBody);
  if (!parsedBody.success) {
    return c.json({ error: "Invalid room configuration" }, 400);
  }

  const config = buildInitialConfig(parsedBody.data);
  const rangeError = validateRoomConfigRanges(config);
  if (rangeError) {
    return c.json({ error: rangeError }, 400);
  }

  const map = await staticMapLoader.getMap(config.mapId);
  if (!map) {
    return c.json({ error: `Unknown mapId: ${config.mapId}` }, 400);
  }

  const roomCode = generateRoomCode();
  const expiresAtMs = Date.now() + BALANCE.match.roomTtlHours * 3600 * 1000;
  const id = c.env.MATCH_ROOM.idFromName(roomCode);
  const stub = c.env.MATCH_ROOM.get(id);

  await stub.fetch("https://room/internal/init", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ roomCode, mode: "match", expiresAtMs, config }),
  });

  return c.json({ roomCode, expiresAt: expiresAtMs, mapHash: map.mapHash, config }, 201);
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
