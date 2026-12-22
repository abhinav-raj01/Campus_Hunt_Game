# Status - Account C
Updated: 2026-12-21

## Done
- **PR #44 (`2f35d79b`) and PR #45 (`060ea60b`) merged to `main`**; GitHub Actions `verify` passed on `main`, and closed C issue #31 (`#27`).
- **Supabase live setup configured (Issues #8 & #9):**
  - Project `phkqevewzpgnzkoratvj` (`https://phkqevewzpgnzkoratvj.supabase.co`) applied `0001_initial.sql` and `0002_test_matches.sql`.
  - Verified only `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` exist on `campus-game-api` (`wrangler secret list`) for daily `0 3 * * *` cron keepalive and 90-day match cleanup.
- **Week-4 gameplay items, Supabase match persistence, and `prevPos` CI flake fix (`feature/c-week4-items-supabase-fix`):**
  - **`apps/worker/src/matchRoom.ts` (pre-GPS `prevPos` fix):** fixed `handlePos()` so transitioning from the initial pre-GPS spawn placeholder (`lastPosClientTs === null`) or teleport jumps (`> 30 m`) resets `prevPos` instead of turning spawn offsets into `8 m/s` target extrapolation velocity (which caused the intermittent `combat.test.ts` failure on PR #48's CI run `50824770110`).
  - **Week-4 items (`01-game-rules.md` §5, `R-50..R-53`):**
    - `PICKUP`: spawns loot nodes (`health_kit` / `ammo_pack`) at `kind === "loot"` nodes on match start, checks live GPS proximity (`<= 8 m`), carry limits (`maxCarry: 2`), and node cooldown (`240 s`).
    - `USE_ITEM`: `ammo_pack` adds `+24` reserve ammo to active weapon; `health_kit` heals `+35` HP over `3000 ms` (capped at 100, blocked at full HP, cancelled on weapon/zone damage per `cancelOnDamage: true`).
    - `PASS_ITEM`: validates same-team/side (`R-52`/`R-53`), cooldown (`5000 ms`), capacity, and GPS range (`12 m` + tolerance `<= 20 m`), sends `ITEM_RECEIVED` + updated `STATE`.
  - **Supabase `MATCH_END` persistence (`apps/worker/src/supabase.ts` + `matchRoom.ts`):**
    - Added `persistMatchSummary()` called via `ctx.waitUntil()` in `endMatch()` (upserts `maps` + `profiles`, inserts `matches` with `is_test`, `match_players`, and high-level non-GPS `match_events`: `phase`, `reveal`, `kill`, `pickup`, `pass` per `R-P2`; skips gracefully when secrets are unset).
  - **Tests:** expanded `apps/worker/tests/supabase.test.ts` (6 tests) and `apps/worker/tests/combat.test.ts` (5 tests covering `PICKUP`, `USE_ITEM`, `PASS_ITEM`, `cancelOnDamage`, and `prevPos` reset).
- **Live Cloudflare Worker deployed (`Version ID: 6c4e098a-dbe8-43fd-805a-e22c1b78937f`):** `https://campus-game-api.abhinovraj01.workers.dev` (`/api/health` HTTP 200).

## Next
- Owner merges PR #49 (`feature/c-week4-items-supabase-fix`) into `main`.
- Account A reviews Issue #47 (`CONTRACT-CHANGE` for `"testMatch"` keys in `balance.json`), PR #48 (`campus-v1` draft visibility/approval), and Issue #31 status.
- Field test FT1 support + load approved `campus-v1` map in `mapLoader.ts` once B's draft PR #48 merges.

## Blocked
- None.

## Questions for other accounts
- **For Account A:** PR #44 & PR #45 merged (`main` CI green); Issue #31 closed. Opened PR #49 (`feature/c-week4-items-supabase-fix`) implementing `PICKUP`/`USE_ITEM`/`PASS_ITEM`, `MATCH_END` Supabase summary + event persistence, and fixing a pre-GPS `prevPos` extrapolation bug in `matchRoom.ts`. Issue #47 (`CONTRACT-CHANGE` for R-99 `"testMatch"` in `balance.json`) is awaiting your review.
- **For Account B:** Checked `feature/b-campus-v1` (PR #48): CI `verify` failed on an unrelated `main` timing race (`combat.test.ts` `seq: 11` miss from `assignRolesAndSpawns` placeholder -> first `POS` `prevPos` velocity) — fixed in PR #49! Your validator passed 13/13 tests in that CI run. Also confirmed `junction` is in `packages/shared/src/map.ts` (`NodeKind`) and `weight` defaults to `1`; keeping `pilot-v0` in `mapLoader.ts` until `campus-v1` is approved.
- **For Account D:** Worker is live (`6c4e098a-dbe8-43fd-805a-e22c1b78937f`) with `PICKUP`, `USE_ITEM`, `PASS_ITEM` -> `ITEM_RECEIVED`, and `MATCH_END` persistence active alongside `FIRE`/`SWAP_WEAPON`/`RELOAD` and `pilot-v0`. `VITE_API_BASE=https://campus-game-api.abhinovraj01.workers.dev` and `VITE_WS_BASE=wss://campus-game-api.abhinovraj01.workers.dev` unchanged.
