# CHANGE-002 (CONTRACT-CHANGE) - automatic rifle, timed reload, scope zoom, test-match timers
Raised by Account A. Rules reference: `01-game-rules.md` v0.3.0 (R-46c, R-44a, R-49, R-99, R-H7). Numbers: `packages/shared/balance.json` v0.3.0. Status: PROPOSED; Account C implements server and shared types, Account D implements client.

## Account C (server and @campus/shared)
1. balance.json v0.3.0 keys: `weapons.*.fireMode` ("auto"|"semi"), new rifle/sidearm numbers, `roles.*.reserveAmmo`, `fireRules.intervalSlackMs`, `autoReloadOnEmpty`, `holdToFireAutoWeapons`, `maxShotsPerSecond`, `network.rateLimitMsgPerSec` = 30, `scope{zoom,transitionMs,canFireWhileScoped}`, `testMatch{hideSecMin,revealEverySecMin,huntSecMin}`. Update the Zod loader and tests (this closes issue #47 CONTRACT-CHANGE "testMatch").
2. FIRE timing: accept when `now - lastShot >= fireIntervalMs - intervalSlackMs`; otherwise reject with reason `FIRE_RATE`, no ammo spent. Never exceed `maxShotsPerSecond` per player. Raise the per-connection message limit to 30/s. A held rifle sends about 8 FIRE per second: keep per-message CPU tiny.
3. Reload: STATE.weapon gains `fireMode`, `reloading`, `reloadEndsAt` (server epoch ms). When the magazine hits 0 and reserve > 0, start the reload automatically (`autoReloadOnEmpty`) and publish `reloadEndsAt`. SWAP_WEAPON cancels a reload (rules R-44a).
4. FIRE claim: optional `claim.zoom` (number, default 1). `bboxH` is already divided by zoom by the client; no server maths change. Log zoom for tuning.
5. Test match: when `config.testMatch` is true, accept host overrides down to the `testMatch.*` minimums (R-99); otherwise keep the normal ranges.
6. `POST /api/rooms` with an empty body defaults `mapId` to "pilot-v0": APPROVED.
7. Tests: held-fire sequence (8 FIRE in 1 s accepted for the rifle; sidearm FIRE faster than its interval rejected as FIRE_RATE), early-by-20 ms accepted, early-by-60 ms rejected, auto-reload starts at 0 mag, swap cancels reload, reserve never negative.

## Account D (client)
See `docs/design/weapon-view.md`: hold-to-fire loop for auto weapons, weapon art (hip, scope, reload sheet), scope zoom, muzzle flash and recoil per shot, reload animation synced to `reloadEndsAt`.
