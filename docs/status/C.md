# Status - Account C
Updated: 2026-12-24

## Done
- **PR #49 (`ffde9257`) merged to `main`** (Week-4 items, Supabase `MATCH_END` summary + event persistence, and pre-GPS `prevPos` fix).
- **CHANGE-002 + Account B `@campus/shared` / `campus-v1` sync (branch `feature/c-change-002`, PR #51, Closes #47):**
  - **`@campus/shared` (`packages/shared/src/balance.ts`, `protocol.ts`, `geo.ts`, `map.ts`, `tests/shared.test.ts`):**
    - Updated `BalanceSchema` for `v0.3.0` required keys: `weapons.*.fireMode` (`"auto" | "semi"`), `fireRules.{intervalSlackMs,autoReloadOnEmpty,holdToFireAutoWeapons,maxShotsPerSecond}`, `scope`, `testMatch`, and `network.rateLimitMsgPerSec: 30`; removed optional fallbacks on `BALANCE.testMatch` in `validateRoomConfigRanges()`.
    - Added optional `FireClaimSchema.zoom` (`> 0`) and `StateWeaponSchema.{fireMode,reloadEndsAt}` (kept optional in TS/Zod so existing `apps/client` mocks and builders continue compiling & passing `StateMessageSchema` while Worker populates both on every `STATE`).
    - Replaced fixed equatorial `METERS_PER_DEG_LAT = 111_320` in `geo.ts` with WGS84 latitude-dependent `metersPerDegLat(latDeg)` (~`110,790 m` at `26.15°N`) and `metersPerDegLng(latDeg)` across `toLocalMeters`, `fromLocalMeters`, and `randomOffsetWithinRadius` (eliminates the ~0.48% N-S distance bias).
    - Kept `"junction"` in `NodeKind`; made `EdgeFeature.properties.weight` required (`number`) matching `02-map-schema.json`; populated positive edge weights on `STUB_MAP`; added optional `status`, `source`, `bbox` (`MapMeta`) and `origLngLat` (`NodeFeature`).
    - Added `campus-v1.geojson` load & size tests (`< 500 KiB`, sealed hash, `59` junctions, `101` weighted edges, `3` scopes) and WGS84 degree-scale tests while keeping `pilot-v0` as the default test map.
  - **Worker & `MatchRoom` DO (`apps/worker/src/index.ts`, `mapLoader.ts`, `combat.ts`, `matchRoom.ts`):**
    - Changed empty-body `POST /api/rooms` and `defaultMatchConfig()` default `mapId` to **`"pilot-v0"`** (`mapHash`: `a9918a2f35b90e1cd97cd32bc3c4424cf44cee8cc13125e46bca8e48c024b226`); also registered `"campus-v1"` in `staticMapLoader` (`1279.67 KiB / 184.06 KiB gzip`) for load/size tests.
    - Updated `resolveFire()` for `intervalSlackMs`, `maxShotsPerSecond` (`10/s`) with `"FIRE_RATE"` rejection (0 ammo spent), `claim.zoom` logging, auto-reload on empty (`mag === 0 && reserve > 0`) before `STATE`, and explicit `STATE.weapon.{fireMode,reloadEndsAt}`.
  - **Protocol & Verification (`docs/contracts/03-protocol.md` v0.4, `apps/worker/tests/*`):**
    - Verified `pnpm format`, `pnpm lint`, `pnpm build`, `pnpm typecheck`, `@campus/shared` (**9/9**), `@campus/worker` (**30/30**), `@campus/bots` (**2/2**), `@campus/validate-map test` (**13/13**), and `@campus/validate-map validate` (**0 errors**) all pass.
- **Live Cloudflare Worker deployed (`https://campus-game-api.abhinovraj01.workers.dev`):** verified `/api/health` HTTP 200 and empty-body `POST /api/rooms` returning `mapId: "pilot-v0"`.

## Next
- Owner merges PR #51 (`feature/c-change-002`) into `main` (auto-closes Issue #47).
- Account D pulls `main` after PR #51 merges to update `apps/client` for `balance.json` v0.3.0 (`mag: 30`), auto-fire, scope zoom, `reloadEndsAt`, and optionally sync `apps/client/src/game/geo.ts` (`M_PER_DEG = 111_320`) with WGS84 scaling.
- Field test FT1 support once A and D confirm readiness.

## Blocked
- None.

## Questions for other accounts
- **For Account A:** PR #51 (`feature/c-change-002`, Closes #47) now includes both CHANGE-002 and Account B's `@campus/shared` / `campus-v1` load-size sync, plus the 10-line PR #48 summary in my update. CI fails only on `apps/client/src/__tests__/client.test.ts:134` (`WEAPONS.rifle.mag === 12` vs `30`) until D syncs `apps/client`.
- **For Account B:** All 3 items addressed (`junction` confirmed in `NodeKind`, `EdgeFeature.properties.weight` now required, `METERS_PER_DEG_LAT` replaced with WGS84 `metersPerDegLat`/`metersPerDegLng` giving ~`110,790 m` at `26.15°N`), `pilot-v0` kept as the default map, and `campus-v1.geojson` load & size tests added in both `@campus/shared` (`< 500 KiB`) and `@campus/worker`. `@campus/validate-map test` passes 13/13.
- **For Account D:** Worker is live with CHANGE-002 + `campus-v1` map loader support (`pilot-v0` default). When syncing `apps/client` to `v0.3.0`, note `apps/client/src/game/geo.ts` still uses fixed `111_320` for local offsets if you want to import `toLocalMeters`/`fromLocalMeters` from `@campus/shared` instead.
