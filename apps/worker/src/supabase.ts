import type { RoomConfig } from "@campus/shared";
import type { Env } from "./env.js";

const RETENTION_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface MaintenanceResult {
  skipped: boolean;
  cutoffIso?: string;
}

export interface MatchEventRecord {
  tMs: number;
  type: "kill" | "pickup" | "pass" | "reveal" | "phase";
  payload: Record<string, unknown>;
}

export interface MatchPlayerSummary {
  id: string;
  name: string;
  role: string;
  team: string;
  kills: number;
  deaths: number;
  shots: number;
  hits: number;
  damage: number;
  survivedSeconds: number;
}

export interface MatchSummaryPayload {
  roomCode: string;
  config: RoomConfig;
  mapName: string;
  mapVersion: string;
  mapGeoJson: unknown;
  startedAtMs: number;
  endedAtMs: number;
  winner: string;
  players: MatchPlayerSummary[];
  events: MatchEventRecord[];
}

export interface PersistMatchResult {
  skipped: boolean;
  matchId?: string;
}

export interface LeaderboardEntry {
  displayName: string;
  kills: number;
  deaths: number;
  matches: number;
  accuracy: number;
}

export interface FetchLeaderboardResult {
  configured: boolean;
  entries: LeaderboardEntry[];
}

function supabaseHeaders(serviceKey: string): Record<string, string> {
  return {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    Accept: "application/json",
    "Content-Type": "application/json",
  };
}

/**
 * Daily cron task (0 3 * * *):
 * 1. Pings Supabase REST API so the free-tier project stays active (<7 idle days).
 * 2. Deletes matches older than 90 days (cascades to match_players and match_events).
 */
export async function runDailySupabaseMaintenance(
  env: Env,
  nowMs: number = Date.now(),
  fetcher: typeof fetch = fetch,
): Promise<MaintenanceResult> {
  const baseUrl = env.SUPABASE_URL?.trim().replace(/\/+$/, "");
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!baseUrl || !serviceKey) {
    return { skipped: true };
  }

  const headers = supabaseHeaders(serviceKey);

  const pingRes = await fetcher(`${baseUrl}/rest/v1/matches?select=id&limit=1`, {
    method: "GET",
    headers,
  });
  if (!pingRes.ok) {
    throw new Error(`Supabase keepalive ping failed with HTTP ${pingRes.status}`);
  }

  const cutoffIso = new Date(nowMs - RETENTION_DAYS * DAY_MS).toISOString();
  const deleteUrl = `${baseUrl}/rest/v1/matches?ended_at=lt.${encodeURIComponent(cutoffIso)}`;
  const deleteRes = await fetcher(deleteUrl, {
    method: "DELETE",
    headers: {
      ...headers,
      Prefer: "return=minimal",
    },
  });
  if (!deleteRes.ok) {
    throw new Error(`Supabase 90-day match cleanup failed with HTTP ${deleteRes.status}`);
  }

  return { skipped: false, cutoffIso };
}

/**
 * Persist match outcome, per-player totals, and high-level events to Supabase (R-83, R-95, R-P2).
 * Never stores raw GPS tracks. Skips cleanly when Supabase secrets are unset.
 */
export async function persistMatchSummary(
  env: Env,
  summary: MatchSummaryPayload,
  fetcher: typeof fetch = fetch,
): Promise<PersistMatchResult> {
  const baseUrl = env.SUPABASE_URL?.trim().replace(/\/+$/, "");
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!baseUrl || !serviceKey) {
    return { skipped: true };
  }

  const headers = supabaseHeaders(serviceKey);

  const mapRes = await fetcher(`${baseUrl}/rest/v1/maps?on_conflict=id`, {
    method: "POST",
    headers: { ...headers, Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({
      id: summary.config.mapId,
      name: summary.mapName,
      version: summary.mapVersion,
      geojson: summary.mapGeoJson,
    }),
  });
  if (!mapRes.ok) {
    throw new Error(`Supabase map upsert failed with HTTP ${mapRes.status}`);
  }

  if (summary.players.length > 0) {
    const profileRes = await fetcher(`${baseUrl}/rest/v1/profiles?on_conflict=id`, {
      method: "POST",
      headers: { ...headers, Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify(
        summary.players.map((p) => ({
          id: p.id,
          display_name: p.name.slice(0, 24),
        })),
      ),
    });
    if (!profileRes.ok) {
      throw new Error(`Supabase profile upsert failed with HTTP ${profileRes.status}`);
    }
  }

  const matchRes = await fetcher(`${baseUrl}/rest/v1/matches`, {
    method: "POST",
    headers: { ...headers, Prefer: "return=representation" },
    body: JSON.stringify({
      code: summary.roomCode,
      mode: summary.config.mode,
      scope: summary.config.scope,
      map_id: summary.config.mapId,
      config: summary.config,
      started_at: new Date(summary.startedAtMs).toISOString(),
      ended_at: new Date(summary.endedAtMs).toISOString(),
      winner: summary.winner,
      is_test: summary.config.testMatch,
    }),
  });
  if (!matchRes.ok) {
    throw new Error(`Supabase match insert failed with HTTP ${matchRes.status}`);
  }

  const inserted = (await matchRes.json()) as Array<{ id?: string }>;
  const matchId = inserted[0]?.id;
  if (!matchId) {
    throw new Error("Supabase match insert succeeded without returning match id");
  }

  if (summary.players.length > 0) {
    const playersRes = await fetcher(`${baseUrl}/rest/v1/match_players`, {
      method: "POST",
      headers: { ...headers, Prefer: "return=minimal" },
      body: JSON.stringify(
        summary.players.map((p) => ({
          match_id: matchId,
          player_id: p.id,
          display_name: p.name.slice(0, 24),
          role: p.role,
          team: p.team,
          kills: p.kills,
          deaths: p.deaths,
          shots: p.shots,
          hits: p.hits,
          damage: p.damage,
          survived_seconds: p.survivedSeconds,
        })),
      ),
    });
    if (!playersRes.ok) {
      throw new Error(`Supabase match_players insert failed with HTTP ${playersRes.status}`);
    }
  }

  if (summary.events.length > 0) {
    const eventsRes = await fetcher(`${baseUrl}/rest/v1/match_events`, {
      method: "POST",
      headers: { ...headers, Prefer: "return=minimal" },
      body: JSON.stringify(
        summary.events.map((e) => ({
          match_id: matchId,
          t_ms: Math.max(0, Math.round(e.tMs)),
          type: e.type,
          payload: e.payload,
        })),
      ),
    });
    if (!eventsRes.ok) {
      throw new Error(`Supabase match_events insert failed with HTTP ${eventsRes.status}`);
    }
  }

  return { skipped: false, matchId };
}

interface SupabaseLeaderboardRow {
  display_name?: unknown;
  total_kills?: unknown;
  total_deaths?: unknown;
  matches_played?: unknown;
  accuracy_pct?: unknown;
}

/**
 * Fetch read-only public leaderboard rows from the Supabase `leaderboard` SQL view.
 * View already excludes `matches.is_test = true` and omits raw GPS positions (R-95, R-P2).
 */
export async function fetchLeaderboard(
  env: Env,
  fetcher: typeof fetch = fetch,
  limit: number = 50,
): Promise<FetchLeaderboardResult> {
  const baseUrl = env.SUPABASE_URL?.trim().replace(/\/+$/, "");
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!baseUrl || !serviceKey) {
    return { configured: false, entries: [] };
  }

  const safeLimit = Math.max(1, Math.min(100, Math.round(limit)));
  const url =
    `${baseUrl}/rest/v1/leaderboard` +
    `?select=display_name,total_kills,total_deaths,matches_played,accuracy_pct` +
    `&order=total_kills.desc,accuracy_pct.desc,total_survived_seconds.desc` +
    `&limit=${safeLimit}`;

  const res = await fetcher(url, {
    method: "GET",
    headers: supabaseHeaders(serviceKey),
  });
  if (!res.ok) {
    throw new Error(`Supabase leaderboard query failed with HTTP ${res.status}`);
  }

  const rows = (await res.json()) as SupabaseLeaderboardRow[];
  const entries: LeaderboardEntry[] = rows.map((row) => ({
    displayName: typeof row.display_name === "string" ? row.display_name : "Unknown",
    kills: Number(row.total_kills ?? 0),
    deaths: Number(row.total_deaths ?? 0),
    matches: Number(row.matches_played ?? 0),
    accuracy: Number(row.accuracy_pct ?? 0),
  }));

  return { configured: true, entries };
}
