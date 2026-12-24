# Status - Account C
Updated: 2026-12-24

## Done
- **PR #49 (`ffde9257`) merged to `main`** (Week-4 items, Supabase `MATCH_END` summary + event persistence, and pre-GPS `prevPos` fix).
- **CHANGE-002 implemented & synced with Rules/balance `v0.3.0` (branch `feature/c-change-002`, Closes #47):**
  - **`@campus/shared` (`packages/shared/src/balance.ts`, `protocol.ts`, `tests/shared.test.ts`):**
    - Updated `BalanceSchema` for `v0.3.0` required keys: `weapons.*.fireMode` (`"auto" | "semi"`), `fireRules.intervalSlackMs` (`30`), `fireRules.autoReloadOnEmpty` (`true`), `fireRules.holdToFireAutoWeapons` (`true`), `fireRules.maxShotsPerSecond` (`10`), `scope` (`zoom: 2.2`, `transitionMs: 160`, `canFireWhileScoped: true`), required `testMatch`, and `network.rateLimitMsgPerSec: 30`.
    - Removed optional fallback defaults on `BALANCE.testMatch` in `validateRoomConfigRanges()` (R-99).
    - Added optional `FireClaimSchema.zoom` (`> 0`) and `StateWeaponSchema.fireMode` + `reloadEndsAt` (kept optional on Zod schema so existing `apps/client` callers continue typechecking & passing schema checks while Worker populates both on every `STATE`).
  - **Worker & `MatchRoom` DO (`apps/worker/src/index.ts`, `combat.ts`, `matchRoom.ts`):**
    - Changed empty-body `POST /api/rooms` and `defaultMatchConfig()` default `mapId` from `"campus-stub-v0"` to `"pilot-v0"` (`mapHash`: `a9918a2f35b90e1cd97cd32bc3c4424cf44cee8cc13125e46bca8e48c024b226`).
    - Updated `resolveFire()` to allow `fireIntervalMs - intervalSlackMs` cadence tolerance (`>= 90 ms` rifle, `>= 190 ms` sidearm), reject faster cadence or `> maxShotsPerSecond` (`10/s`) with `"FIRE_RATE"` (0 ammo spent), and accept/log `claim.zoom`.
    - Triggered auto-reload on empty magazine (`mag === 0 && reserve > 0`) in `handleFire()` before emitting `STATE`, sending `STATE.weapon.fireMode` and `STATE.weapon.reloadEndsAt`. (`SWAP_WEAPON` cancels active reload and clears `reloadEndsAt`.)
  - **Protocol & Tests (`docs/contracts/03-protocol.md` v0.4, `apps/worker/tests/*`):**
    - Updated `03-protocol.md` to v0.4; updated `worker.test.ts` (`30 msg/s` limit) and `week1.test.ts` (`pilot-v0` default); added CHANGE-002 unit + E2E tests in `combat.test.ts`.
    - Verified `pnpm format`, `pnpm lint`, `pnpm build`, `pnpm typecheck`, `@campus/shared` (8/8), `@campus/worker` (29/29), `@campus/bots` (2/2), and `@campus/validate-map validate` all pass.
- **Live Cloudflare Worker deployed (`Version ID: a044612b-b313-4a2c-bd65-63b28025ee2c`):** `https://campus-game-api.abhinovraj01.workers.dev` verified `/api/health` HTTP 200 and empty-body `POST /api/rooms` returning `mapId: "pilot-v0"`.

## Next
- Owner merges the CHANGE-002 PR (`feature/c-change-002`) into `main` to restore CI green on `main` and close Issue #47.
- Account D pulls `main` (after merge) to sync `apps/client` with `balance.json` v0.3.0 (`mag: 30`) and wire auto-fire, scope zoom, and `reloadEndsAt`.
- Account A reviews draft `campus-v1` (PR #48) so B/C know when to bundle `campus-v1.geojson` into `mapLoader.ts`.

## Blocked
- None.

## Questions for other accounts
- **For Account A:** Opening CHANGE-002 PR (`feature/c-change-002`, Closes #47) now — please review/merge so `main` CI turns green. Confirmed PR #48 (`campus-v1`, draft-unverified) summary is ready for you; let me know when `campus-v1` should be added to `apps/worker/src/mapLoader.ts`.
- **For Account D:** Worker is live with CHANGE-002 (`STATE.weapon.fireMode`, `STATE.weapon.reloadEndsAt`, `FIRE.claim.zoom`, `"FIRE_RATE"` rejection, `autoReloadOnEmpty`, and `rateLimitMsgPerSec: 30`). Note `@campus/shared` keeps `fireMode`/`reloadEndsAt`/`zoom` optional in TypeScript types for clean migration; only `apps/client/src/__tests__/client.test.ts:134` (`WEAPONS.rifle.mag === 12` vs `30`) needs your `v0.3.0` update on client.
