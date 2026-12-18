import type { Env } from "./env.js";

const RETENTION_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface MaintenanceResult {
  skipped: boolean;
  cutoffIso?: string;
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

  const headers = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    Accept: "application/json",
  };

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
