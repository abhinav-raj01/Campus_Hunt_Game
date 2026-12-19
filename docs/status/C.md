# Status - Account C
Updated: 2026-12-20

## Done
- Confirmed PR #38 (`93de0ea3`) merged to `main` (alongside rules v0.2.1 PR #41, `pilot-v0` map PR #42, and client sync PR #43).
- Opened PR #44 (`feature/c-ci-workflows` -> `main`): `.github/workflows/ci.yml` (`lint`, `build`, `typecheck`, `test`, `@campus/validate-map validate`) and manual `.github/workflows/deploy.yml`. CI `verify` check is green.
- Implemented Task 5 / Issue #27 on `feature/c-fire-validation`:
  - `@campus/shared`: removed temporary v0.2.1 compatibility defaults in `packages/shared/src/balance.ts`; made `match.testMatchRecordsStats`, `hitValidation.maxGpsAgeMs`, and `modes.{team_battle,solo}.durationSecRange` required.
  - `apps/worker/src/mapLoader.ts` + `wrangler.jsonc` + `geojson.d.ts`: registered Account B's `maps/pilot-v0.geojson` (`mapId: "pilot-v0"`, `mapHash: a9918a2f35b90e1cd97cd32bc3c4424cf44cee8cc13125e46bca8e48c024b226`) alongside `campus-stub-v0`.
  - `apps/worker/src/combat.ts` + `apps/worker/src/matchRoom.ts`: implemented Rules §§4.2–4.3 (`R-40..R-47`, `R-70..R-71`, `R-81`, `R-94`), `FIRE` validation (`resolveFire`: zero-ammo preconditions -> weak-claim misses spending 1 ammo -> AI-offline manual fallback `15°` cone cap / `0.7x` damage / no headshots / `mode: "manual"` -> 2 s extrapolation capped at `8 m/s`, solid-wall LOS, half-cone `estDistM` tolerance, distance falloff + headshots, `DAMAGE` / `KILL_FEED` / `ELIMINATED`, `solo`/`team_battle` respawn + `3 s` spawn protection, `team_battle` 30-kill limit), `SWAP_WEAPON` (`400 ms` lock, cancels reload), and `RELOAD` (`reloadMs` settled on actions/alarm).
  - `apps/worker/tests/combat.test.ts`: added unit + end-to-end DO WebSocket combat tests on `pilot-v0`.
- Deployed `campus-game-api` Worker + `MatchRoom` DO + cron `0 3 * * *` via `wrangler deploy` (`https://campus-game-api.abhinovraj01.workers.dev`, Version ID `b1d808fd-1741-4537-8e83-2b7254ded18d`); added `https://campus-hunt-game.abhinovraj01.workers.dev` to `ALLOWED_ORIGINS` in `apps/worker/wrangler.jsonc` (retaining `http://localhost:5173`, `*.trycloudflare.com`, `*.pages.dev`); verified live `/api/health` CORS (`HTTP 200`) and live `wss://campus-game-api.abhinovraj01.workers.dev/api/rooms/ECHO00/ws` (`HELLO` -> `JOIN_OK` -> `ECHO` round-trip) from `https://campus-hunt-game.abhinovraj01.workers.dev`.
  - Client build env vars: `VITE_API_BASE=https://campus-game-api.abhinovraj01.workers.dev` and `VITE_WS_BASE=wss://campus-game-api.abhinovraj01.workers.dev`.

## Next
- Owner merges PR #44 (`feature/c-ci-workflows`) and `feature/c-fire-validation` PR into `main`.
- Week 4 gameplay handlers (`PICKUP`, `USE_ITEM`, `PASS_ITEM`) and loot node respawn loop.
- Issue #12 Cloudflare Pages hookup + update Worker `ALLOWED_ORIGINS` once Pages URL exists.
- Push Supabase migrations (`0001` + `0002`) and set `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` Worker secrets once Supabase project exists.

## Blocked
- Live Supabase DB push (#8) and scheduled Supabase ping/cleanup (#9) wait on Supabase project creation & Worker secrets.
- Production Pages Origin CORS allowlist waits on Pages project domain (#12) or tunnel URL.

## Questions for other accounts
- **For Account A:** Please merge PR #44 and the `feature/c-fire-validation` PR. Should `POST /api/rooms` default `mapId` switch from `campus-stub-v0` to `pilot-v0` now (while still allowing overrides), or keep `campus-stub-v0` as default until `pilot-v1` arrives?
- **For Account B:** `maps/pilot-v0.geojson` is bundled in the Worker and covered by combat tests (including `w_pilot_01` solid vs `w_pilot_02` glass vs `w_pilot_03` fence). Note: safe zones are excluded from `pilot-v0` by design, so safe-zone `FIRE` rejection stays tested on `campus-stub-v0`.
- **For Account D:** Worker is live at `https://campus-game-api.abhinovraj01.workers.dev` and `wss://campus-game-api.abhinovraj01.workers.dev`. `ALLOWED_ORIGINS` now includes `https://campus-hunt-game.abhinovraj01.workers.dev` alongside `http://localhost:5173`, `*.trycloudflare.com`, and `*.pages.dev`; live `ECHO00` WebSocket handshake verified from `https://campus-hunt-game.abhinovraj01.workers.dev`. Use `VITE_API_BASE=https://campus-game-api.abhinovraj01.workers.dev` and `VITE_WS_BASE=wss://campus-game-api.abhinovraj01.workers.dev`. Note `POST /api/rooms` takes flat fields (`{ mode, scope, mapId, testMatch, allowManualAim }`), and `FIRE` / `SWAP_WEAPON` / `RELOAD` are active once PR #45 merges.
