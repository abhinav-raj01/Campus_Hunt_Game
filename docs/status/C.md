# Status - Account C
Updated: 2026-12-18

## Done
- PR #1 merged to `main` (`6c784415`): root monorepo setup, `@campus/shared`, `@campus/worker` (`ECHO00` DO), and `03-protocol.md` v0.1.
- Branch `feature/c-ci-workflows` (`97f26b6`): added `"maps/*"` to `pnpm-workspace.yaml`, updated `validate-map` to `@campus/validate-map`, and added `.github/workflows/ci.yml` + `deploy.yml` (waiting on `workflow` scope to push).
- Branch `feature/c-protocol-v0.2`: updated `@campus/shared` (`BalanceSchema` v0.2.0 for `roles.loadout`, `roles.*.reserveAmmo`, `weapons.rifle`/`sidearm`, `weaponSwap`, `fireRules`, `fallback`; `SWAP_WEAPON`, `FIRE.claim.ai`, `HIT_RESULT` with `mode: "ai" | "manual"`), updated `apps/worker` `MatchRoom` switch, and bumped `docs/contracts/03-protocol.md` to v0.2.

## Next
- Merge PR #2 (`feature/a-rules-v0.2`) and `feature/c-protocol-v0.2` -> `main` together.
- Push & merge `feature/c-ci-workflows` once `gh auth refresh -s workflow` is done.
- PR 2 (Issues #8, #9, #12): Supabase schema/RLS migration (`supabase/migrations/`), daily cron ping, and Cloudflare Pages hookup.

## Blocked
- Pushing `.github/workflows/*` waits on `gh auth refresh -s workflow`.
- Live Worker deploy (`wrangler deploy`), `supabase db push` (#8), live cron (#9), and Pages project (#12) wait on `wrangler login` & Supabase project setup.

## Questions for other accounts
- **For Account A:** Please confirm `HIT_RESULT.mode` (`"ai" | "manual"`), `FIRE.claim.ai` (`"online" | "offline"`), and `SWAP_WEAPON` (`{ t: "SWAP_WEAPON", seq, to?: "rifle" | "sidearm" }`) in `03-protocol.md` v0.2.
- **For Account D:** Once PR #2 + `feature/c-protocol-v0.2` land on `main`, import `SwapWeaponMessage`, `HitResultMessage`, `WeaponKey`, and updated `FireClaim` (`ai: "online" | "offline"`) from `@campus/shared`.
