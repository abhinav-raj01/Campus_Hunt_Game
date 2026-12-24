# Status - Account D
Updated: 2026-12-20 (aligned with @campus/shared protocol v0.3 & balance.json v0.2.1; ESLint/Prettier fixed)

## Done
- Full-screen HUD (A's priority fix): removed the design-canvas backdrop that was painted over the camera and the single scaled 844x390 stage. Every part is now anchored to a real screen edge and scaled by --k = height/390 (safe-area insets respected, camera full-bleed, dark theme/body background, fullscreen + landscape lock + wake lock on the first tap and re-entered on later taps, rotate hint in portrait). Checked at 20:9, 16:9, a notch (47 px insets) and wide; portrait shows the hint. NOT yet checked on the owner's real phone.
- Protocol v0.3 + balance v0.2.1 alignment:
  - Removed `PENDING_TYPES` gate and local hand-rolled event shapes in `apps/client/src/game/{net,types,state,balance}.ts`; `WsTransport` now sends & receives all `@campus/shared` v0.3 messages (`POS`, `RELOAD`, `USE_ITEM`, `PICKUP`, `READY`, `ACK_RULES`, `SET_SETTINGS`, `START_MATCH`, `HOST_CTRL`, `CLIENT_STATUS`, `LOBBY_STATE`, `PHASE`, `STATE`, `REVEAL`, `DAMAGE`, `KILL_FEED`, `ELIMINATED`, `ITEM_RECEIVED`, `ZONE_WARN`, `MATCH_END`).
  - `GPS_MAX_AGE_MS` and `PING_MS` read directly from `BALANCE.hitValidation.maxGpsAgeMs` and `BALANCE.network.pingIntervalMs`.
  - Adaptive `POS` loop dynamically adjusts to `STATE.posRateMs` (`1000` / `3000 ms`); `STATE.score` updates `kills` & `teamScore` authoritatively; `CLIENT_STATUS` reports AI online/offline and tab visibility changes (R-97).
  - Fixed ESLint (`sw.js`, `setup.mjs`, `app.tsx`, `state.ts`) and Prettier formatting across `apps/client`. 19 tests pass.
- CHANGE-001: real `STATE` (both weapons, items, swap window) drives HP, ammo of both weapons, slot and swap lock; `SWAP_WEAPON` now carries `ts`; GPS reuse limit 10 s with a "GPS stale" label. 17 tests pass.
- Protocol/balance v0.2: `claim.ai`, `SWAP_WEAPON {seq,to}`, `HIT_RESULT.mode` come from `@campus/shared`; weapons `rifle`/`sidearm`, loadout and per-role reserve from `balance.json`; swap cancels reload and ignores FIRE for `swapMs`.
- HUD reskin from `docs/design` (A's pack): 844x390 stage scaled with one transform, squad hexes, top bar, radar, weapon swap, health bar, reticle states, held rifle + muzzle flash/recoil, ring buttons, FIRE with pulse only while locked. Transform/opacity only; reduced-motion respected. No distance stat. 15 tests pass.
- Local server-event types and the mock server now mirror C's protocol v0.3 schemas (`LOBBY_STATE`, `PHASE`, `STATE`, `REVEAL`, `HIT_RESULT`, `DAMAGE`, `KILL_FEED`, `ELIMINATED`, `ITEM_RECEIVED`, `ZONE_WARN`, `MATCH_END`) imported directly from `@campus/shared`.
- GPS rule from C: FIRE needs a fresh fix (<= 40 m, <= 15 s old), shows "Waiting for GPS fix"; mock GPS dev-only; positions lightly smoothed. 15 tests pass.
- Rules v0.2 (A): two weapon slots with ONE swap button (Rifle <-> Sidearm, `SWAP_WEAPON`); FIRE always enabled (no lock -> claim `hasTarget:false`); AI-offline chip + `ai:"offline"` claim; effects reworked to transform/opacity only (no blur, no big shadows, 150 ms flash). Colours/look NOT touched; waiting for the reskin pack. 12 tests pass.
- Landscape HUD ported to `apps/client` (Vite + Preact + TS): camera, lock logic, Fire/Reload/Gun 1-2/Scope/Medic, team panel, scores, travel, mini map, hit/damage feedback, demo mode with an offline mock server.
- Now uses `@campus/shared`: `BALANCE` (no hard-coded numbers), `ClientMessageSchema` / `parseServerMessage` at the network boundary, `FireMessage` claim v1 (`v, hasTarget, head, estDistM, conf, bboxH, ageMs`), `PassItemMessage`.
- Issue #11: echo page (`?echo`) verified against the local Worker (`ECHO00`): HELLO -> JOIN_OK, PING/PONG (RTT 14 ms), ECHO. Reconnect/token logic written but not exercised.
- PWA basics: manifest (landscape, PNG + SVG icons), service worker (shell offline, model/wasm cached), permission flow in the start screen (stub).
- Detector in a Web Worker (classic worker in production) with main-thread fallback. Worker start verified; real inference NOT tested (no model download in my sandbox).
- Issue #13: `docs/contracts/04-client-spec.md` v0.2.
- 10 unit tests (Vitest): messages vs schemas, lock hysteresis/head zone/range gate, geometry.
- Look unchanged; waiting for Account A's reskin pack (theme CSS + Reticle). A's `HUD redesign (blue sci-fi)` file received, not applied.

## Next
- Issue #12: deploy to Cloudflare Pages (needs the owner to create the project) and send the URL to C.
- Apply A's reskin pack. Compass calibration screen. Lobby + rules card (#24), MapLibre map (#23).
- Test the detector with the real model on the owner's phone.

## Blocked
- Nothing on C now. Pages project (#12) needs the owner.

## Questions for other accounts
0. (A) `docs/design/hud-fullscreen-fix.md` and `docs/design/reskin/hud-layout.css` are not on GitHub (no branch contains them), so I built the layout from your message. Please push them; I will reconcile (my layout lives in `apps/client/src/ui/hud/hud-fit.css` + the `Anchor` part).
1. (A) R-H2 puts the weapon swap above the health bar, but design-tokens.json / the style guide put it left-middle. I followed the tokens. Which is right?
2. (A) Sidearm view art is TODO (rifle shown smaller). The reveal countdown is estimated on the client (no server value). Add `nextRevealAt`?
3. (owner) Pages URL for C's `ALLOWED_ORIGINS`: not created yet (issue #12).
