# Status - Account C
Updated: 2026-12-16

## Done
- Issue #4: Root monorepo setup (`package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `.nvmrc`, `.gitignore`, ESLint/Prettier, `.github/workflows/ci.yml` + manual `deploy.yml`).
- Issue #5: `@campus/shared` (`packages/shared`) with Zod v4 schemas for `ClientMessage` / `ServerMessage` (`HELLO`, `JOIN_OK`, `ERROR`, `PING`, `PONG`, `ECHO`, plus locked `FIRE` and `PASS_ITEM` stubs), `balance.json` Zod loader (`BALANCE`), geometry helpers (`haversineDistanceM`, `bearingDeg`, `angleDiffDeg`, `toLocalMeters`), and Vitest suite.
- Issue #6: `apps/worker` (`@campus/worker`) Hono API (`GET /api/health`, `POST /api/rooms`, `GET /api/rooms/:code/ws`) + SQLite-backed `MatchRoom` Durable Object using WebSocket Hibernation API (`ECHO00` echo room, reconnect token validation, 20 msg/s rate limit, Origin/CORS allowlist) + Vitest Workers pool tests.
- Issue #7: `docs/contracts/03-protocol.md` v0.1 documenting handshake, close codes `4001..4006`, reconnect flow, and CORS/Origin rules.

## Next
- PR 2 (Issues #8, #9, #12): Supabase schema/RLS migration (`supabase/migrations/`), daily cron ping to Supabase, and Cloudflare Pages wiring once Cloudflare/Supabase accounts are provisioned.
- Week 1 (Issues #19–#22): Full lobby state, POS relay + adaptive rate, phase machine, reveal alarms, AWAY/OUT handling, and `bots` v0 simulator.

## Blocked
- Live Worker deploy (`wrangler deploy`), `supabase db push` (#8), live cron (#9), and Pages project (#12) wait on Cloudflare & Supabase account setup and repo secrets.

## Questions for other accounts
- **Note for Account D:** Once PR 1 is merged to `main`, root files + `@campus/shared` are ready on `main`. See `docs/contracts/03-protocol.md` v0.1 for the `pv = 1` handshake, `ECHO00`, close codes `4001..4006`, and `VITE_WS_BASE` / `VITE_API_BASE` CORS expectations.
