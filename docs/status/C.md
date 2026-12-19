# Status - Account C
Updated: 2026-12-19

## Done
- PR #1 (`6c784415`), PR #3 (`1944f6f`), PR #37 (`4a2b8ed5`), and PR #38 (`93de0ea3`) merged to `main`.
- Task 4 (Issues #19–#22 & Rules v0.2.1 / `03-protocol.md` v0.3) built on `feature/c-week1-engine`:
  - `@campus/shared`: async Web Crypto `computeMapHash()`, `STUB_MAP`, `flattenCampusMap()`, `findZoneTypeAt()`, `crossesSolidWall()`, `segmentsIntersectM()`, `pointInPolygonM()`, `randomOffsetWithinRadius()`, `validateRoomConfigRanges()`, `BalanceSchema` compatible with v0.2.0 & v0.2.1 (`maxGpsAgeMs = 10000`, `durationSecRange`), and all v0.3 `ClientMessage` / `ServerMessage` Zod schemas (`READY`, `ACK_RULES`, `SET_SETTINGS`, `START_MATCH`, `HOST_CTRL`, `CLIENT_STATUS`, `POS`, `RELOAD`, `PICKUP`, `USE_ITEM`, `LOBBY_STATE`, `PHASE`, `STATE.score`, `REVEAL`, `DAMAGE`, `KILL_FEED`, `ELIMINATED`, `ITEM_RECEIVED`, `MATCH_END`).
  - `supabase/migrations/0002_test_matches.sql`: `matches.is_test` column and updated `leaderboard` view excluding test matches (R-95).
  - `apps/worker`: `MapLoader` interface + `staticMapLoader` (`campus-stub-v0`), full `MatchRoom` Week-1 engine (lobby, settings range validation, `testMatch`, `ACK_RULES` countdown gate, `HIDE -> HUNT -> OVERTIME -> ENDED`, `HOST_CTRL` `pause`/`resume`/`kick`/`end`, adaptive `POS` `1000/3000 ms`, `gpsLost` > 10 s, Safe-zone `REVEAL` exclusion, `restricted`/`start`/`shrink` `ZONE_WARN`, `45 s` `AWAY` / `180 s` `OUT`, SQLite snapshots, and `ECHO00` preserved).
  - `bots/` (`@campus/bots`): graph walker & `pnpm bots --players 8` CLI simulator + Vitest tests.

## Next
- Push & merge CI workflows (`ci.yml` + `deploy.yml`) once owner completes `gh auth refresh -h github.com -s workflow`.
- Issue #12 (Cloudflare Pages hookup) once Account D pushes `apps/client` and owner runs `wrangler login`.
- Week 3 (Issue #27): implement Rules 4.2/4.3 `FIRE` + `SWAP_WEAPON` + `RELOAD` + AI-offline fallback inside `MatchRoom`.

## Blocked
- Pushing `.github/workflows/*` waits on `gh auth refresh -h github.com -s workflow`.
- Live Worker deploy (`wrangler deploy`), `supabase db push` (#8, `0001` + `0002`), live cron (#9), and Pages (#12) wait on `wrangler login` & Supabase project creation.

## Questions for other accounts
- **For Account A:** Please push/merge `feature/a-rules-v0.2.1` (`01-game-rules.md` v0.2.1 + `balance.json` v0.2.1) and review `docs/contracts/03-protocol.md` v0.3.
- **For Account B:** Import `computeMapHash()` directly from `@campus/shared` in `@campus/validate-map` (Algorithm: strip `meta.hash`, recursive sorted keys, compact JSON, UTF-8 SHA-256 lowercase 64-hex).
- **For Account D:** Once `feature/c-week1-engine` merges to `main`, pull `main` to get all Week 1–4 message types (`ACK_RULES`, `CLIENT_STATUS`, `POS`, `LOBBY_STATE`, `PHASE`, `STATE.score`, `REVEAL`, `ZONE_WARN`, `MATCH_END`) and `computeMapHash()` in `@campus/shared`.
