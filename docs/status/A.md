# Status - Account A
Updated: 2026-12-18

## Done
- Roadmap PDF, AGENTS.md, 00-brief v0.2, 01-game-rules v0.2, balance.json v0.2, issue list.
- Design: HUD style guide, tokens, assets, reskin reference, canvas (HUD, start screen, firing moment).
- CHANGE-001 (SWAP_WEAPON, manual aim, AI-offline fallback) written for Account C.
- Briefing for Account B (map review + tasks).

## Next
- Remaining screens: lobby, briefing, map, warnings, pause, death, results, sidearm view.
- Review: 03-protocol.md vs rules, B's schema and pilot map, D's aligned client.
- FT1 field-test plan (issue 25).

## Blocked / waiting on owner
- Commit this pack; `gh auth refresh -s workflow` for Account C's CI PR; decide repo visibility (map data source); Cloudflare account for the Week-0 phone test.

## Decisions made (owner may override)
Penalties adopted; two weapons with one swap button; FIRE always works; AI-offline fallback with 15 deg cone and 70% damage; roads: public roads, bus yards, parking and gate buffers restricted, internal roads playable; all buildings safe + solid walls.
