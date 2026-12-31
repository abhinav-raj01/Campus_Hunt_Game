import { describe, expect, it } from "vitest";
import { STUB_MAP, flattenCampusMap } from "@campus/shared";
import { MapGraphWalker } from "../src/graphWalker.js";
import { loadBotMap, parseBotCliArgs } from "../src/index.js";

describe("@campus/bots", () => {
  it("parses --players, --map, --fire, and options with safe defaults", () => {
    const opts = parseBotCliArgs([
      "--players",
      "12",
      "--mode",
      "team_battle",
      "--map",
      "pilot-v0",
      "--fire",
    ]);
    expect(opts.players).toBe(12);
    expect(opts.mode).toBe("team_battle");
    expect(opts.mapId).toBe("pilot-v0");
    expect(opts.fire).toBe(true);
    expect(opts.baseUrl).toBe("http://127.0.0.1:8787");
  });

  it("walks STUB_MAP and pilot-v0 graph edges and produces valid WGS84 coordinates", () => {
    const flat = flattenCampusMap(STUB_MAP);
    const walker = new MapGraphWalker(flat, 0, 1.6, () => 0.5);

    const p1 = walker.step(1.0, 4);
    const p2 = walker.step(1.0, 4);

    expect(p1.lat).toBeGreaterThan(26.27);
    expect(p1.lng).toBeGreaterThan(73.0);
    expect(p1.acc).toBeGreaterThanOrEqual(3);
    expect(p2.heading).toBeGreaterThanOrEqual(0);
    expect(p2.heading).toBeLessThan(360);

    const pilotFlat = flattenCampusMap(loadBotMap("pilot-v0"));
    const pilotWalker = new MapGraphWalker(pilotFlat, 0, 1.6, () => 0.5);
    const sample = pilotWalker.step(1.0, 2);
    expect(sample.lat).toBeGreaterThan(26.14);
    expect(sample.lng).toBeGreaterThan(73.04);
  });
});
