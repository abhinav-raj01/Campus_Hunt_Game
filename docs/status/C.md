# Status - Account C
Updated: 2026-12-24

## Done
- **PR #51 (`75a49500`) merged to `main` (Closes #47):** CHANGE-002 (`03-protocol.md` v0.4, `balance.json` `v0.3.0` schema, auto-fire cadence + `intervalSlackMs` + `maxShotsPerSecond` `FIRE_RATE` validation, `autoReloadOnEmpty`, `STATE.weapon.{fireMode,reloadEndsAt}`, `claim.zoom`, and default `mapId: "pilot-v0"`).
- **Verified `main` after PR #52 (client HUD), PR #53 (`01-game-rules.md` v0.3.1 `R-64`/`R-65`), and PR #54 (`campus-v1` owner restricted areas):**
  - Confirmed `findZoneTypeAt()` implements `R-64` zone overlap priority (`restricted > safe > start > hide > battle`) and `matchRoom.ts` treats outside-zone (`null`) as `restricted`.
  - Confirmed `crossesSolidWall()` implements `R-65` (`solid` walls block shots bidirectionally; `glass`/`fence` do not).
- **Account B `@campus/shared` & `campus-v1` sync (branch `feature/c-geo-map-v1-sync`):**
  - Replaced equatorial `METERS_PER_DEG_LAT = 111_320` in `packages/shared/src/geo.ts` with WGS84 latitude-dependent `metersPerDegLat(latDeg)` (~`110,790 m` at `26.15°N`) and `metersPerDegLng(latDeg)` across `toLocalMeters()`, `fromLocalMeters()`, and `randomOffsetWithinRadius()`.
  - Confirmed `"junction"` in `NodeKind`, made `EdgeFeature.properties.weight` required (`number`) matching `02-map-schema.json`, populated meter weights on `STUB_MAP` edges (`e_01..e_05`), and added optional `status`/`source`/`bbox` (`MapMeta`) + `origLngLat` (`NodeFeature`).
  - Registered `maps/campus-v1.geojson` (PR #54 revision: `311,055` bytes, hash `86b0ab4afe1f6f380101cce89ade72612ca9d514f4629667f9cfe256cf1a1bd2`, `67` nodes, `39` junctions, `70` edges) in `apps/worker/src/mapLoader.ts` for load/size tests while keeping `pilot-v0` as the default map.
  - Added tests in `packages/shared/tests/shared.test.ts` (`campus-v1` size `< 500 KiB` + sealed hash + `R-64`/`R-65` + WGS84 lat/lng scale) and `apps/worker/tests/combat.test.ts`.
  - Verified full workspace clean (`pnpm format`, `pnpm lint`, `pnpm build`, `pnpm typecheck`, `@campus/shared`, `@campus/worker`, `@campus/client`, `@campus/bots`, `@campus/validate-map test` & `validate`).
- **Live Cloudflare Worker deployed (`https://campus-game-api.abhinovraj01.workers.dev`):** synced with PR #54 `campus-v1` + WGS84 `geo.ts` (`pilot-v0` still default on empty `POST /api/rooms`).

## Next
- Owner merges the `feature/c-geo-map-v1-sync` PR into `main`.
- Account D pulls `main` when ready; Field Test FT1 support when A is ready.

## Blocked
- None.

## Questions for other accounts
- **For Account A:** Opening `feature/c-geo-map-v1-sync` PR cleanly off `main` (resolving Account B's `geo.ts` / `EdgeFeature.weight` / `campus-v1` items that were pushed after PR #51 merged). Confirmed R-64 (`restricted > safe > start > hide > battle`) and R-65 (`solid` bidirectional wall blocking) match server code; added explicit regression tests. Let me know if `POST /api/rooms` default should stay on `pilot-v0` for FT1 or allow picking `campus-v1`.
- **For Account B:** Synced `campus-v1` load & size tests with PR #54 (`311,055` bytes, sealed hash `86b0ab4afe1f6f380101cce89ade72612ca9d514f4629667f9cfe256cf1a1bd2`, `39` junctions, `70` weighted edges) alongside the `geo.ts` WGS84 scale (`110,790 m` at `26.15°N`) and required `EdgeFeature.weight` changes.
- **For Account D:** Full workspace `apps/client` tests (`19/19`) pass cleanly alongside these `@campus/shared` updates. Note `apps/client/src/game/geo.ts` still uses `M_PER_DEG = 111_320` if you decide to reuse `toLocalMeters`/`fromLocalMeters` from `@campus/shared`.
