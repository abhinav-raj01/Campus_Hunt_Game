import { describe, expect, it, vi } from "vitest";
import worker, { _resetLeaderboardStateForTests } from "../src/index.js";
import {
  fetchLeaderboard,
  persistMatchSummary,
  runDailySupabaseMaintenance,
} from "../src/supabase.js";
import type { Env } from "../src/env.js";

function makeBaseEnv(overrides: Partial<Env> = {}): Env {
  return {
    MATCH_ROOM: {} as Env["MATCH_ROOM"],
    ...overrides,
  };
}

describe("Supabase daily maintenance cron (Issue #9)", () => {
  it("skips cleanly when SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is missing", async () => {
    const mockFetch = vi.fn<typeof fetch>();
    const res = await runDailySupabaseMaintenance(makeBaseEnv(), 1_766_000_000_000, mockFetch);
    expect(res).toEqual({ skipped: true });
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("pings Supabase and deletes matches older than 90 days", async () => {
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 200 }));
    const nowMs = Date.UTC(2026, 11, 18, 3, 0, 0);
    const expectedCutoff = new Date(nowMs - 90 * 24 * 60 * 60 * 1000).toISOString();

    const res = await runDailySupabaseMaintenance(
      makeBaseEnv({
        SUPABASE_URL: "https://abcxyz.supabase.co/",
        SUPABASE_SERVICE_ROLE_KEY: "test-service-secret",
      }),
      nowMs,
      mockFetch,
    );

    expect(res).toEqual({ skipped: false, cutoffIso: expectedCutoff });
    expect(mockFetch).toHaveBeenCalledTimes(2);

    const [pingUrl, pingInit] = mockFetch.mock.calls[0] ?? [];
    expect(pingUrl).toBe("https://abcxyz.supabase.co/rest/v1/matches?select=id&limit=1");
    expect(pingInit?.method).toBe("GET");
    expect(pingInit?.headers).toMatchObject({
      apikey: "test-service-secret",
      Authorization: "Bearer test-service-secret",
    });

    const [delUrl, delInit] = mockFetch.mock.calls[1] ?? [];
    expect(delUrl).toBe(
      `https://abcxyz.supabase.co/rest/v1/matches?ended_at=lt.${encodeURIComponent(expectedCutoff)}`,
    );
    expect(delInit?.method).toBe("DELETE");
  });

  it("throws without leaking service role secret on Supabase HTTP error", async () => {
    const secret = "super-secret-role-key-do-not-leak";
    const mockFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response("Unauthorized", { status: 401 }));

    await expect(
      runDailySupabaseMaintenance(
        makeBaseEnv({
          SUPABASE_URL: "https://abcxyz.supabase.co",
          SUPABASE_SERVICE_ROLE_KEY: secret,
        }),
        Date.now(),
        mockFetch,
      ),
    ).rejects.toThrow("HTTP 401");

    try {
      await runDailySupabaseMaintenance(
        makeBaseEnv({
          SUPABASE_URL: "https://abcxyz.supabase.co",
          SUPABASE_SERVICE_ROLE_KEY: secret,
        }),
        Date.now(),
        mockFetch,
      );
    } catch (err) {
      expect(String(err)).not.toContain(secret);
    }
  });

  it("executes Worker scheduled() handler cleanly when unconfigured and when configured", async () => {
    const controller = {
      cron: "0 3 * * *",
      scheduledTime: Date.UTC(2026, 11, 18, 3, 0, 0),
      noRetry: vi.fn(),
    } as unknown as ScheduledController;

    await expect(
      worker.scheduled(controller, makeBaseEnv(), {} as ExecutionContext),
    ).resolves.toBeUndefined();

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(null, { status: 204 }));
    try {
      await expect(
        worker.scheduled(
          controller,
          makeBaseEnv({
            SUPABASE_URL: "https://abcxyz.supabase.co",
            SUPABASE_SERVICE_ROLE_KEY: "test-service-secret",
          }),
          {} as ExecutionContext,
        ),
      ).resolves.toBeUndefined();
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    } finally {
      fetchSpy.mockRestore();
    }
  });
});

describe("Supabase match summary persistence (R-83, R-95, R-P2)", () => {
  const sampleSummary = {
    roomCode: "TST123",
    config: {
      mode: "hide_seek" as const,
      scope: "classic",
      mapId: "pilot-v0",
      findersCount: 1,
      durationSec: 120,
      hideSec: 10,
      huntSec: 120,
      revealEverySec: 20,
      hiderSeesFinders: true,
      allowManualAim: true,
      testMatch: true,
    },
    mapName: "pilot-v0",
    mapVersion: "0.1.0",
    mapGeoJson: { type: "FeatureCollection", features: [] },
    startedAtMs: Date.UTC(2026, 11, 21, 10, 0, 0),
    endedAtMs: Date.UTC(2026, 11, 21, 10, 5, 0),
    winner: "finders",
    players: [
      {
        id: "11111111-1111-4111-8111-111111111111",
        name: "Arjun",
        role: "finder",
        team: "finder",
        kills: 2,
        deaths: 0,
        shots: 5,
        hits: 3,
        damage: 80,
        survivedSeconds: 300,
      },
    ],
    events: [
      { tMs: 15000, type: "phase" as const, payload: { phase: "HUNT" } },
      { tMs: 30000, type: "reveal" as const, payload: { seq: 1, hiderPings: 1, finderPings: 1 } },
      {
        tMs: 45000,
        type: "kill" as const,
        payload: {
          victimId: "22222222-2222-4222-8222-222222222222",
          killerId: "11111111-1111-4111-8111-111111111111",
          weapon: "rifle",
          head: true,
        },
      },
    ],
  };

  it("skips match persistence cleanly when Supabase secrets are missing", async () => {
    const mockFetch = vi.fn<typeof fetch>();
    const res = await persistMatchSummary(makeBaseEnv(), sampleSummary, mockFetch);
    expect(res).toEqual({ skipped: true });
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("upserts maps/profiles and writes matches (with is_test), match_players, and non-GPS match_events", async () => {
    const insertedMatchId = "99999999-9999-4999-8999-999999999999";
    const calls: Array<{ url: string; body: unknown }> = [];
    const mockFetch = vi.fn<typeof fetch>(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ url, body });
      if (url.endsWith("/rest/v1/matches")) {
        return new Response(JSON.stringify([{ id: insertedMatchId }]), { status: 201 });
      }
      return new Response(null, { status: 201 });
    });

    const res = await persistMatchSummary(
      makeBaseEnv({
        SUPABASE_URL: "https://phkqevewzpgnzkoratvj.supabase.co/",
        SUPABASE_SERVICE_ROLE_KEY: "service-role-secret",
      }),
      sampleSummary,
      mockFetch,
    );

    expect(res).toEqual({ skipped: false, matchId: insertedMatchId });
    expect(calls.map((c) => new URL(c.url).pathname)).toEqual([
      "/rest/v1/maps",
      "/rest/v1/profiles",
      "/rest/v1/matches",
      "/rest/v1/match_players",
      "/rest/v1/match_events",
    ]);

    expect(calls[2]?.body).toMatchObject({
      code: "TST123",
      mode: "hide_seek",
      map_id: "pilot-v0",
      winner: "finders",
      is_test: true,
    });
    expect(calls[3]?.body).toMatchObject([
      {
        match_id: insertedMatchId,
        player_id: "11111111-1111-4111-8111-111111111111",
        kills: 2,
        damage: 80,
      },
    ]);
    // Privacy R-P2: match_events must never include raw lat/lng
    const eventsJson = JSON.stringify(calls[4]?.body);
    expect(eventsJson).not.toContain('"lat"');
    expect(eventsJson).not.toContain('"lng"');
  });
});

describe("Public read-only GET /api/leaderboard (CORS, 60 s cache, rate limit)", () => {
  it("maps public.leaderboard view fields without exposing positions or test matches", async () => {
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify([
          {
            display_name: "Arjun",
            total_kills: 14,
            total_deaths: 3,
            matches_played: 5,
            accuracy_pct: 61.5,
          },
        ]),
        { status: 200 },
      ),
    );

    const res = await fetchLeaderboard(
      makeBaseEnv({
        SUPABASE_URL: "https://phkqevewzpgnzkoratvj.supabase.co",
        SUPABASE_SERVICE_ROLE_KEY: "service-role-secret",
      }),
      mockFetch,
    );

    expect(res.configured).toBe(true);
    expect(res.entries).toEqual([
      { displayName: "Arjun", kills: 14, deaths: 3, matches: 5, accuracy: 61.5 },
    ]);
    const [url] = mockFetch.mock.calls[0] ?? [];
    expect(String(url)).toContain("/rest/v1/leaderboard?");
    expect(String(url)).not.toContain("lat");
  });

  it("enforces Pages-only origin allowlist, 60 s cache, and HTTP 429 rate limiting", async () => {
    _resetLeaderboardStateForTests();
    const testEnv = makeBaseEnv({
      ALLOWED_ORIGINS: "http://localhost:5173,https://campus-hunt-game.abhinovraj01.workers.dev",
      SUPABASE_URL: "https://phkqevewzpgnzkoratvj.supabase.co",
      SUPABASE_SERVICE_ROLE_KEY: "test-service-secret",
    });

    // Reject localhost and trycloudflare tunnels on /api/leaderboard
    const localRes = await worker.fetch(
      new Request("https://example.com/api/leaderboard", {
        headers: { Origin: "http://localhost:5173" },
      }),
      testEnv,
      {} as ExecutionContext,
    );
    expect(localRes.status).toBe(403);

    const tunnelRes = await worker.fetch(
      new Request("https://example.com/api/leaderboard", {
        headers: { Origin: "https://test.trycloudflare.com" },
      }),
      testEnv,
      {} as ExecutionContext,
    );
    expect(tunnelRes.status).toBe(403);

    // Allow Pages domain and cache Supabase fetch for 60 s
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      return new Response(
        JSON.stringify([
          {
            display_name: "Meera",
            total_kills: 9,
            total_deaths: 2,
            matches_played: 3,
            accuracy_pct: 54.2,
          },
        ]),
        { status: 200 },
      );
    });

    try {
      const ok1 = await worker.fetch(
        new Request("https://example.com/api/leaderboard", {
          headers: {
            Origin: "https://campus-hunt.pages.dev",
            "CF-Connecting-IP": "198.51.100.42",
          },
        }),
        testEnv,
        {} as ExecutionContext,
      );
      expect(ok1.status).toBe(200);
      expect(ok1.headers.get("Access-Control-Allow-Origin")).toBe("https://campus-hunt.pages.dev");
      expect(ok1.headers.get("Cache-Control")).toBe("public, max-age=60");
      const body1 = (await ok1.json()) as {
        entries: Array<{
          displayName: string;
          kills: number;
          deaths: number;
          matches: number;
          accuracy: number;
        }>;
      };
      expect(body1.entries).toEqual([
        { displayName: "Meera", kills: 9, deaths: 2, matches: 3, accuracy: 54.2 },
      ]);

      // 2nd call within 60 s hits in-Worker cache (Supabase fetch called once total)
      const ok2 = await worker.fetch(
        new Request("https://example.com/api/leaderboard", {
          headers: {
            Origin: "https://campus-hunt-game.abhinovraj01.workers.dev",
            "CF-Connecting-IP": "198.51.100.42",
          },
        }),
        testEnv,
        {} as ExecutionContext,
      );
      expect(ok2.status).toBe(200);
      expect(fetchSpy).toHaveBeenCalledTimes(1);

      // Burst past 20 req / 60 s -> 429 Too Many Requests with Retry-After
      let lastStatus = 200;
      let retryAfter: string | null = null;
      for (let i = 0; i < 20; i++) {
        const res = await worker.fetch(
          new Request("https://example.com/api/leaderboard", {
            headers: {
              Origin: "https://campus-hunt.pages.dev",
              "CF-Connecting-IP": "198.51.100.42",
            },
          }),
          testEnv,
          {} as ExecutionContext,
        );
        lastStatus = res.status;
        retryAfter = res.headers.get("Retry-After");
      }
      expect(lastStatus).toBe(429);
      expect(Number(retryAfter)).toBeGreaterThanOrEqual(1);
    } finally {
      fetchSpy.mockRestore();
      _resetLeaderboardStateForTests();
    }
  });
});
