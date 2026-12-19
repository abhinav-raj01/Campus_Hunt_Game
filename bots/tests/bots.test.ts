import { describe, expect, it } from "vitest";
import { STUB_MAP, flattenCampusMap } from "@campus/shared";
import { MapGraphWalker } from "../src/graphWalker.js";
import { parseBotCliArgs } from "../src/index.js";

describe("@campus/bots", () => {
  it("parses --players and options with safe defaults", () => {
    const opts = parseBotCliArgs(["--players", "8", "--mode", "team_battle"]);
    expect(opts.players).toBe(8);
    expect(opts.mode).toBe("team_battle");
    expect(opts.baseUrl).toBe("http://127.0.0.1:8787");
  });

  it("walks STUB_MAP graph edges and produces valid WGS84 coordinates", () => {
    const flat = flattenCampusMap(STUB_MAP);
    const walker = new MapGraphWalker(flat, 0, 1.6, () => 0.5);

    const p1 = walker.step(1.0, 4);
    const p2 = walker.step(1.0, 4);

    expect(p1.lat).toBeGreaterThan(26.27);
    expect(p1.lng).toBeGreaterThan(73.0);
    expect(p1.acc).toBeGreaterThanOrEqual(3);
    expect(p2.heading).toBeGreaterThanOrEqual(0);
    expect(p2.heading).toBeLessThan(360);
  });
});
