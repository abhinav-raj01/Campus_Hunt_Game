import { describe, expect, it, vi } from "vitest";
import worker from "../src/index.js";
import { runDailySupabaseMaintenance } from "../src/supabase.js";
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
