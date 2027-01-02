/**
 * Validate browser Origin headers for CORS and WebSocket upgrades.
 * General `/api/*` allows:
 * - explicit origins in ALLOWED_ORIGINS (comma-separated)
 * - http://localhost:5173 and http://127.0.0.1:5173 (local Vite dev)
 * - https://*.trycloudflare.com (cloudflared tunnel)
 * - https://*.pages.dev (Cloudflare Pages prod & preview deployments)
 */
export function isOriginAllowed(origin: string, allowedOriginsRaw?: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }

  const normalized = `${parsed.protocol}//${parsed.host}`;

  if (allowedOriginsRaw) {
    const explicit = allowedOriginsRaw
      .split(",")
      .map((entry) => entry.trim())
      .filter((entry) => entry.length > 0);
    if (explicit.includes(normalized)) {
      return true;
    }
  }

  if (
    parsed.protocol === "http:" &&
    (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1") &&
    parsed.port === "5173"
  ) {
    return true;
  }

  if (parsed.protocol === "https:" && parsed.port === "") {
    if (
      parsed.hostname.endsWith(".trycloudflare.com") &&
      parsed.hostname.length > ".trycloudflare.com".length
    ) {
      return true;
    }
    if (parsed.hostname.endsWith(".pages.dev") && parsed.hostname.length > ".pages.dev".length) {
      return true;
    }
  }

  return false;
}

/**
 * Strict CORS allowlist for `/api/leaderboard`:
 * Allows ONLY deployed game web origins (`https://*.pages.dev` or explicit `https://`
 * origins in LEADERBOARD_ALLOWED_ORIGINS / ALLOWED_ORIGINS), blocking localhost and dev tunnels.
 */
export function isLeaderboardOriginAllowed(
  origin: string,
  allowedOriginsRaw?: string,
  leaderboardOriginsRaw?: string,
): boolean {
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }

  if (parsed.protocol !== "https:" || parsed.port !== "") {
    return false;
  }

  const normalized = `${parsed.protocol}//${parsed.host}`;
  const explicitSource = leaderboardOriginsRaw?.trim() ? leaderboardOriginsRaw : allowedOriginsRaw;
  if (explicitSource) {
    const explicit = explicitSource
      .split(",")
      .map((entry) => entry.trim())
      .filter((entry) => entry.startsWith("https://"));
    if (explicit.includes(normalized)) {
      return true;
    }
  }

  if (leaderboardOriginsRaw?.trim()) {
    return false;
  }

  return parsed.hostname.endsWith(".pages.dev") && parsed.hostname.length > ".pages.dev".length;
}

export function buildCorsHeaders(origin: string): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, If-None-Match",
    "Access-Control-Expose-Headers": "ETag",
    Vary: "Origin",
  };
}
