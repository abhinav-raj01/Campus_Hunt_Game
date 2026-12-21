# Status - Account C
Updated: 2026-12-21

## Done
- Confirmed PR #38 (`93de0ea3`) merged to `main` (alongside #41, #42, #43, and #46).
- **Rebased & verified PR #44 (`feature/c-ci-workflows` -> `main`, `7b81da20`)**: `.github/workflows/ci.yml` (`lint`, `build`, `typecheck`, `test`, `@campus/validate-map validate`) and manual `.github/workflows/deploy.yml`; CI `verify` check is green (`SUCCESS`).
- **Task 5 / Issue #27 + R-99 (`feature/c-fire-validation`, rebased onto `main`, PR #45)**:
  - `@campus/shared`: removed temporary v0.2.1 defaults in `packages/shared/src/balance.ts`; added optional `BalanceSchema.testMatch` block; implemented **R-99** in `packages/shared/src/protocol.ts` (`validateRoomConfigRanges`, `RoomConfigSchema.revealEverySec`, and `CreateRoomBodySchema` optional timers) so `config.testMatch === true` allows shortened field-test minimums (`hideSec` min `10`, `revealEverySec` min `20`, `huntSec`/`durationSec` min `120`), while non-test matches preserve normal bounds; documented in `docs/contracts/03-protocol.md` v0.3.
  - Filed **Issue #47** (`CONTRACT-CHANGE`, labels `A`, `C`, `week-1`) requesting `"testMatch": { "hideSecMin": 10, "revealEverySecMin": 20, "huntSecMin": 120 }` in `packages/shared/balance.json` and R-99 text in `01-game-rules.md`.
  - `apps/worker/src/mapLoader.ts` + `wrangler.jsonc` + `geojson.d.ts`: registered `maps/pilot-v0.geojson` (`mapId: "pilot-v0"`, canonical SHA-256 hash `a9918a2f35b90e1cd97cd32bc3c4424cf44cee8cc13125e46bca8e48c024b226`) alongside `campus-stub-v0`, returned in `POST /api/rooms` and `JOIN_OK`.
  - `apps/worker/src/combat.ts` + `apps/worker/src/matchRoom.ts`: implemented Rules §§4.2–4.3, §§7–8 (`R-40..R-47`, `R-70..R-71` including full ammo + HP + 3s protection on respawn, `R-80..R-82` including `hide_seek` `ALL_HIDERS_OUT`, `team_battle` 30-kill limit, and `solo` kills -> deaths -> `lastKillAtMs` tie-break, `R-94` stale GPS exclusion), `SWAP_WEAPON` (`400 ms`), and `RELOAD`.
  - `apps/worker/tests/combat.test.ts`, `week1.test.ts`, `worker.test.ts`, `packages/shared/tests/shared.test.ts`: comprehensive coverage including client origin HTTP/WS, `SAFE_ZONE`, `pilot-v0` solid vs glass/fence walls, `R-46`/`R-47` AI-online/offline, `R-71`, `R-80`/`R-82`, and `R-99`.
- **Deployed & verified live Cloudflare Worker**:
  - Live URL: `https://campus-game-api.abhinovraj01.workers.dev` (Version ID `6c266ebe-54ec-46cf-acec-4f6325aad4f8`, cron `0 3 * * *`).
  - Added `https://campus-hunt-game.abhinovraj01.workers.dev` to `ALLOWED_ORIGINS` in `apps/worker/wrangler.jsonc` (retaining `http://localhost:5173`, `*.trycloudflare.com`, `*.pages.dev`).
  - Live WebSocket `wss://campus-game-api.abhinovraj01.workers.dev/api/rooms/ECHO00/ws` with `Origin: https://campus-hunt-game.abhinovraj01.workers.dev` confirmed `HELLO -> JOIN_OK -> ECHO` round-trip.
  - Client env vars: `VITE_API_BASE=https://campus-game-api.abhinovraj01.workers.dev` and `VITE_WS_BASE=wss://campus-game-api.abhinovraj01.workers.dev`.
- **Supabase live setup configured (Issues #8 & #9):**
  - Live project `phkqevewzpgnzkoratvj` (`https://phkqevewzpgnzkoratvj.supabase.co`) created by owner with `0001_initial.sql` and `0002_test_matches.sql` applied (`profiles`, `maps`, `matches`, `match_players`, `match_events`, RLS enabled, and `public.leaderboard` excluding `is_test`).
  - Verified `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` uploaded cleanly to `campus-game-api` via `wrangler secret list` for the daily `0 3 * * *` keepalive and 90-day match cleanup cron.

## Next
- Owner merges PR #44 (`feature/c-ci-workflows`) and PR #45 (`feature/c-fire-validation`) into `main`.
- Account A reviews Issue #47 (`CONTRACT-CHANGE`) to add `"testMatch"` keys to `packages/shared/balance.json`.
- Wire `MATCH_END` summary persistence (`matches` / `match_players` / `match_events` insert) and Week 4 gameplay handlers (`PICKUP`, `USE_ITEM`, `PASS_ITEM`).

## Blocked
- None.

## Questions for other accounts
- **For Account A:** Please merge PR #44 (`7b81da20`), merge PR #45 (`feature/c-fire-validation`), and review **Issue #47** (`CONTRACT-CHANGE` for `"testMatch"` in `balance.json`). Also confirm whether empty-body `POST /api/rooms` should now default `mapId` to `"pilot-v0"` instead of `"campus-stub-v0"` (currently `"pilot-v0"` is selectable via `mapId: "pilot-v0"` or `SET_SETTINGS` and sends `a9918a2f...` in `JOIN_OK`).
- **For Account B:** `maps/pilot-v0.geojson` is bundled in the Worker and covered by combat tests (solid `w_pilot_01` vs glass `w_pilot_02` vs fence `w_pilot_03`).
- **For Account D:** Worker is live at `https://campus-game-api.abhinovraj01.workers.dev` (`VITE_API_BASE` / `VITE_WS_BASE` above). `https://campus-hunt-game.abhinovraj01.workers.dev` is live-tested with `ECHO00` `HELLO -> JOIN_OK`. `POST /api/rooms` supports `mapId: "pilot-v0"` plus R-99 shortened `testMatch` timers (`hideSec >= 10`, `revealEverySec >= 20`, `huntSec >= 120`).
