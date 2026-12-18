# Status - Account C
Updated: 2026-12-18

## Done
- PR #1 (`6c784415`) & PR #3 (`1944f6f`) merged to `main`.
- Issue #26 (`CHANGE-001`) completed on `feature/c-change-001`:
  - `packages/shared`: added `StateMessageSchema` (`weapon` + `other` weapon slots), required `ts` on `SwapWeaponMessageSchema`, renamed `RoomConfigSchema.allowManualAim` (default `true`), required `reason` on `HIT_RESULT` when `outcome === "rejected"`, and made `FireClaimSchema.hasTarget` default `false` for `ai: "offline"`.
  - Root workspace: added `"maps/*"` to `pnpm-workspace.yaml` and updated `package.json` `validate-map` script to `@campus/validate-map`.
  - `docs/contracts/03-protocol.md` v0.2 updated to full `CHANGE-001` alignment.

## Next
- Push & merge CI workflows (`ci.yml` + `deploy.yml`) once owner completes `gh auth refresh -s workflow`.
- PR 2 (Issues #8, #9, #12): Supabase schema/RLS migration (`supabase/migrations/`), daily cron ping to Supabase, and Cloudflare Pages hookup.
- Week 1 (Issues #19–#22, #27): lobby/room management, POS relay, phase machine, reveal alarms, `FIRE` always-spend-ammo + AI-offline fallback, and `bots` simulator.

## Blocked
- Pushing `.github/workflows/*` waits on `gh auth refresh -s workflow`.
- Live Worker deploy (`wrangler deploy`), `supabase db push` (#8), live cron (#9), and Pages project (#12) wait on `wrangler login` & Supabase project setup.

## Questions for other accounts
- **For Account A & D:** `CHANGE-001` (Issue #26) is completely aligned in `@campus/shared` and `docs/contracts/03-protocol.md` v0.2 (`StateMessage` with `weapon` & `other`, `SWAP_WEAPON` with `ts`, `HIT_RESULT` with `mode` + `reason` check, and `RoomConfig.allowManualAim`).
- **For Account B:** `"maps/*"` is added to `pnpm-workspace.yaml` and root `pnpm validate-map` filters `@campus/validate-map`.
