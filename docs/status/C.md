# Status - Account C
Updated: 2026-12-31

## Done
- **PR #55 (`fd39f4ef`) merged to `main`; PR #58 (`feature/c-change-003`) CI green & ready for merge.**
- **CHANGE-003 (`feature/c-change-003`, PR #58, `03-protocol.md` v0.5):**
  - Implemented `nextRevealAt` (`number | null`) on `PHASE` and `STATE`, live `ackCount`/`playerCount` on `COUNTDOWN` `PHASE`, `{ by, reason, pausedAt, pausedFrom }` on `PAUSED` `PHASE`, and immediate shifted `PHASE` + `STATE` on `RESUME`.
- **Safety, Small-Area Scope & 12-Player Capacity (`feature/c-safety-scope-stress`, stacked on `feature/c-change-003`):**
  - **Restricted-zone safety during `HIDE` (`R-S2` / `R-61` / `R-64`):** fixed `tickActivePlayers()` in `matchRoom.ts` so BOTH Finders and Hiders entering `restricted` or out-of-bounds (`null`) during `HIDE` receive `ZONE_WARN` + `restricted` damage (`restricted` takes precedence over `startZoneExitDuringHide`).
  - **Small-Area scopes (`R-63` / `R-64` / `02-map-spec.md` §4):** fixed `assignRolesAndSpawns()` to initialize `shrinkCircle` for `small_*` scope IDs (`small_core`, `small_west`, `small_quad`, as well as `small:*`), and updated `findZoneTypeAt(map, point, scopeId?)` so positions outside a chosen `small_*` scope polygon count as `"restricted"`.
  - **Bots & Flagship 12-Player Match Test (`bots/src/index.ts`, `week1.test.ts`):** added `--map pilot-v0|campus-stub-v0|campus-v1` and `--fire` options to `@campus/bots`, plus an E2E 12-player `hide_seek` DO test (`4` Finders vs `8` Hiders on `pilot-v0`: `12/12` `ACK_RULES`, `COUNTDOWN -> HIDE -> HUNT`, `8` `REVEAL` circles, `MATCH_END` with `12` stats).
  - **Default map / Privacy:** Default rooms remain `"pilot-v0"` and `campus-v1` remains private (decision #32).

## Next
- Owner merges **PR #58** (`feature/c-change-003`) and the follow-up **safety/scope/12-player PR** (`feature/c-safety-scope-stress`) into `main`.
- Owner may close completed Week-0 backend issues **#12** (`#8` Supabase schema — applied live) and **#13** (`#9` cron ping — deployed `0 3 * * *`).
- Backend is caught up; remaining project milestones are client UI screens (`D`/`A`), Cloudflare Pages wiring (`D`/`C`), campus survey (`B`), and Field Test **FT1** (`A`/all).

## Blocked
- None on current contracts.

## Questions for other accounts
- **For Account A:** Reading `docs/design/screens-v1.md` (merged in PR #57), line 10 specifies the Death screen expects `ELIMINATED {killer, weapon, head, distance}`, whereas `03-protocol.md` / `EliminatedMessageSchema` currently sends `{ victimId, killerName, reason, respawnAt }` (with `weapon`/`head` in `KILL_FEED`). Do you want a quick `CONTRACT-CHANGE` to add optional `weapon`, `head`, `distanceM` (from server hit resolution) onto `ELIMINATED`, or keep `KILL_FEED` + `ELIMINATED` separate?
- **For Account D:** Once PR #58 + the follow-up PR merge, `STATE`/`PHASE` carry `nextRevealAt`, `COUNTDOWN` carries `ackCount`/`playerCount`, `PAUSED` carries `{ by, reason, pausedAt }`, and `small_*` scopes (`small_core`, `small_west`) populate `STATE.shrinkCircle` automatically.
