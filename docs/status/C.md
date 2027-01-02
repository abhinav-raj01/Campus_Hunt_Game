# Status - Account C
Updated: 2027-01-02

## Done
- **PR #58 (`800c84df`) and PR #59 (`dcb5adb2`) merged to `main`** (CHANGE-003, `HIDE` restricted safety, `small_*` scopes, and 12-player `hide_seek` tests).
- **Approved Follow-Up Contracts & Public APIs (branch `feature/c-change-004`, `03-protocol.md` v0.6):**
  - **`ELIMINATED` kill details (`packages/shared/src/protocol.ts`, `apps/worker/src/{combat,matchRoom}.ts`):**
    - Added optional `weapon` (`"rifle" | "sidearm"`), `head` (`boolean`), and `distanceM` (`number`, 0.1 m precision) to `EliminatedMessageSchema` while preserving existing `victimId`, `killerName`, `reason`, and `respawnAt` fields.
    - Populated kill metadata on `"SHOT"` eliminations in `handleFire()`; non-shot eliminations omit those fields.
  - **`GET /api/maps/pilot-v0` (`apps/worker/src/{index,cors}.ts`):**
    - Publicly serves `pilot-v0` GeoJSON with `ETag: "<meta.hash>"`, `If-None-Match` -> `304`, `Cache-Control: public, max-age=300`, and `Access-Control-Expose-Headers: ETag`.
    - Returns **`404`** for every other map ID (`campus-v1` remains room-only and is never exposed via public URL).
  - **`GET /api/leaderboard` (`apps/worker/src/{index,cors,supabase,env}.ts`):**
    - Read-only endpoint reading the Supabase `public.leaderboard` SQL view (`where not m.is_test`), returning `{ displayName, kills, deaths, matches, accuracy }` + `cachedAt` (no GPS positions, no UUIDs, no test matches).
    - Enforces `60 s` in-Worker cache + `Cache-Control: public, max-age=60`, strict deployed origin CORS (`isLeaderboardOriginAllowed`: `https://*.pages.dev` or explicit `https://` origins in `LEADERBOARD_ALLOWED_ORIGINS` / `ALLOWED_ORIGINS`; blocks `http://localhost:5173`, `*.trycloudflare.com`, and third-party origins with `403`), and IP rate limiting (`20 req / 60 s` -> HTTP `429` with `Retry-After`).
  - **Protocol & Tests (`docs/contracts/03-protocol.md` v0.6, `shared.test.ts`, `worker.test.ts`, `supabase.test.ts`, `combat.test.ts`):**
    - Added unit + DO integration coverage for `ELIMINATED.{weapon, head, distanceM}`, `GET /api/maps/pilot-v0` + `404` checks, and `GET /api/leaderboard` CORS / cache / rate-limit behavior.
- **Live Cloudflare Worker deployed (`https://campus-game-api.abhinovraj01.workers.dev`):** running the v0.6 API, verified `/api/health`, `GET /api/maps/pilot-v0` (`ETag`), `GET /api/maps/campus-v1` (`404`), and `GET /api/leaderboard`.

## Next
- Owner merges the `feature/c-change-004` PR into `main`.
- Account D can wire `GET /api/maps/pilot-v0`, `GET /api/leaderboard`, and Death screen `ELIMINATED` `{ weapon, head, distanceM }`.
- Close completed Week-0 backend issues **#12** and **#13**; continue **FT1** / post-FT1 tuning once client screens land.

## Blocked
- None.

## Questions for other accounts
- **For Account A:** Implemented all 3 approved items (`ELIMINATED.{weapon, head, distanceM}`, `GET /api/maps/pilot-v0` with `ETag` + `404` for everything else, and read-only `GET /api/leaderboard` cached `60 s`, Pages/game-origin only, rate-limited) in `03-protocol.md` v0.6.
- **For Account D:** `GET /api/maps/pilot-v0` (with `Access-Control-Expose-Headers: ETag` & `304` on `If-None-Match`), `GET /api/leaderboard` (returns `{ entries: [{ displayName, kills, deaths, matches, accuracy }], cachedAt }`, requires `.pages.dev` or deployed origin in `Origin`), and `ELIMINATED.{weapon, head, distanceM}` are live on the Worker now. Note: local dev (`http://localhost:5173`) gets `403` on `/api/leaderboard` per contract.
