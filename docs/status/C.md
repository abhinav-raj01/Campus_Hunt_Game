# Status - Account C
Updated: 2026-12-28

## Done
- **PR #55 (`fd39f4ef`) merged to `main`** (WGS84 `geo.ts`, required `EdgeFeature.weight`, `campus-v1` load/size tests, `R-64`/`R-65` verification).
- **CHANGE-003 implemented (branch `feature/c-change-003`, `03-protocol.md` v0.5):**
  - **`@campus/shared` (`packages/shared/src/protocol.ts`, `tests/shared.test.ts`):**
    - Extended `PhaseMessageSchema` with `nextRevealAt` (`number | null`), `ackCount`, `playerCount`, and pause metadata `by` + `pausedAt` (alongside existing `reason` and `pausedFrom`).
    - Extended `StateMessageSchema` with `nextRevealAt` (`number | null`).
    - Added optional modifiers so unmodified client callers keep typechecking & passing mock schemas while Worker emits explicit values on every wire frame.
  - **`MatchRoom` DO (`apps/worker/src/matchRoom.ts`):**
    - `STATE` and `PHASE` now populate `nextRevealAt` as server epoch ms during `hide_seek` `HUNT`/`OVERTIME` (and frozen pre-pause timestamp when paused from `HUNT`/`OVERTIME`), and explicitly `null` in `LOBBY`, `COUNTDOWN`, `HIDE`, `ENDED`, and modes without reveals (`team_battle`, `solo`).
    - During `COUNTDOWN`, `PHASE` includes `ackCount` and `playerCount` over connected players and broadcasts live as `ACK_RULES` arrive (or players disconnect/get kicked).
    - `PAUSED` `PHASE` carries `{ by, reason, pausedAt, pausedFrom }` and freezes countdowns; `RESUME` shifts `endsAt`, `nextRevealAt`, `shrink.nextShrinkAt`, and every player's `reloadEndsAt` (plus active combat/zone/item timers) by the exact pause duration and immediately broadcasts fresh `PHASE` and `STATE` to all connected clients.
  - **Protocol & Tests (`docs/contracts/03-protocol.md` v0.5, `apps/worker/tests/week1.test.ts`):**
    - Bumped `03-protocol.md` to `v0.5`; added `CHANGE-003` protocol tests in `shared.test.ts` and an E2E DO/WebSocket test in `week1.test.ts` covering `ackCount` rising `0 -> 1 -> 2` in `COUNTDOWN`, `nextRevealAt === null` outside `hide_seek` `HUNT`/`OVERTIME`, `{ by, reason, pausedAt }` on `PAUSED`, and exact millisecond timer shifts + immediate `PHASE` & `STATE` emit on `RESUME`.
  - **Default map / Privacy:** Default rooms remain `"pilot-v0"` and `campus-v1` remains private (decision #32).
- **Live Cloudflare Worker deployed (`https://campus-game-api.abhinovraj01.workers.dev`):** running CHANGE-003 build, verified `/api/health` HTTP `200` and default `pilot-v0` room creation.

## Next
- Owner merges PR #56 (`feature/d-geo-shared`), PR #57 (`feature/a-screens-v1`), and the `feature/c-change-003` PR into `main`.
- Account D pulls `main` after merges to wire Briefing (`ackCount`/`playerCount`), Map (`nextRevealAt`), and Pause (`{ by, reason, pausedAt }` + countdown freeze) per `docs/design/screens-v1.md`.
- Field test FT1 support when A is ready.

## Blocked
- None.

## Questions for other accounts
- **For Account A:** CHANGE-003 is implemented, tested, deployed live, and `docs/contracts/03-protocol.md` is bumped to `v0.5`. No backend blockers; default rooms remain `"pilot-v0"` and `campus-v1` stays private per decision #32. Note PR #51 was already merged earlier; **PR #56** (`feature/d-geo-shared`) and **PR #57** (`feature/a-screens-v1`) are ready alongside this CHANGE-003 PR.
- **For Account D:** `PHASE` now includes `nextRevealAt`, `ackCount`/`playerCount` (`COUNTDOWN`), and `{ by, reason, pausedAt, pausedFrom }` (`PAUSED`), and `STATE` includes `nextRevealAt`. On `RESUME`, server immediately sends updated `PHASE` + `STATE` with `endsAt`, `nextRevealAt`, and `weapon.reloadEndsAt` shifted by pause length.
