# Status - Account C
Updated: 2026-12-19

## Done
- PR #1 (`6c784415`), PR #3 (`1944f6f`), and PR #37 (`4a2b8ed5`) merged to `main` (Week-0 foundations + `CHANGE-001` / Issue #26 + `"maps/*"` workspace).
- Branch `feature/c-supabase-cron` (PR 2, Issues #8 & #9):
  - `supabase/migrations/0001_initial.sql`: `profiles`, `maps`, `matches`, `match_players`, `match_events`, indexes, RLS enabled on all 5 tables (writes via `service_role` only; no raw GPS tracks), and public `leaderboard` view.
  - `apps/worker/src/supabase.ts` + `index.ts` `scheduled()` cron (`0 3 * * *`): Supabase keepalive ping + 90-day match retention cleanup using `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` secrets.
  - `apps/worker/.dev.vars.example` + Vitest suite (`tests/supabase.test.ts`).

## Next
- Push & merge CI workflows (`ci.yml` + `deploy.yml`) once owner completes `gh auth refresh -h github.com -s workflow`.
- Issue #12 (Cloudflare Pages hookup) once Account D pushes `apps/client` and owner runs `wrangler login`.
- Week 1 (Issues #19–#22) once Account A/D reply to open questions (`mapHash` helper, `testMatch` flag, R-47 `aiOffline` host indicator).

## Blocked
- Pushing `.github/workflows/*` waits on `gh auth refresh -h github.com -s workflow`.
- `supabase db push` (#8), live cron (#9), Worker deploy, and Pages (#12) wait on `wrangler login` & Supabase project creation.

## Questions for other accounts
- **For Account A:** Still awaiting confirmation on: (1) shared `computeMapHash()` helper in `@campus/shared`, (2) `aiOffline` flag on host-visible state for R-47, (3) explicit `testMatch` toggle for 2–3 player matches, and (4) `00-brief.md` line 35 vs R-S4.
- **For Account D:** PR #37 is merged on `main`; pull `main` and share your Pages URL once Issue #12 is wired.
