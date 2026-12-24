# 04 - Client spec (v0.7, DRAFT) - owner: Account D

Status: draft for issue #13. Visual design (colours, fonts, HUD style) belongs to Account A; this file covers behaviour only.
If anything conflicts with `01-game-rules.md` or `03-protocol.md`, those win.

## 1. Platform
- Installable PWA (Vite + Preact + TypeScript strict) in `apps/client`. Landscape only while playing (see open question Q4).
- Needs HTTPS for camera and GPS. Env: `VITE_API_BASE`, `VITE_WS_BASE`. All numbers come from `packages/shared/balance.json`.
- Demo mode (`?demo`) runs with no camera and no server. `?ws=<url>` forces a WebSocket URL for testing.

## 2. Screens
Permission wizard, Home, Lobby (+ rules card and safety acknowledgement, issue #24), Briefing, Map view (issue #23), Scope/HUD view, Death/Spectate, Results.

### 2.1 HUD layout (Account A's design pack v1.0: `docs/design/`)
Edge-anchored: every part sticks to a real screen edge (left, right, centre; top or bottom) and is scaled by `--k = screen height / 390`, never by width, so 20:9, 16:9 and notch phones fill the screen. Safe-area insets are added to the offsets; the camera is full-bleed behind it and the screen centre is the camera centre. Design offsets come from `design-tokens.json` (844 x 390):
squad hexes (top-left), top bar = phase timer + reveal countdown + kills (top-centre), radar 118 px with a one-line kill feed under it (top-right), weapon swap (left-middle), Scope 86 and Medic 54 (bottom-left), health bar (bottom-centre), Reload 46 and FIRE 104 (bottom-right), reticle (centre) and the held rifle (bottom-centre, behind the controls). No distance-travelled stat. Fonts Orbitron + Rajdhani; cyan = us, magenta = enemy/lock/FIRE, red = damage. Effects: transform/opacity only; ambient animations limited to radar sweep, FIRE ring, FIRE pulse (only while locked); all off under reduced motion.
Reticle states (R-H3): idle / spotted (person in view) / locked (BODY LOCK or HEAD LOCK + distance) / teammate (cyan, name; item pass enabled). Sidearm art is TODO on A's side: the rifle is shown smaller.

### 2.2 Controls (rules v0.2 from Account A)
- **Fire**: ALWAYS enabled, never greyed out. With a fresh lock it sends `hasTarget:true`; with no lock, or a lock older than `hitValidation.claimMaxAgeMs`, it sends `hasTarget:false` and the server counts a miss. Still blocked locally only by: dead, reloading, swapping, empty mag, cooldown (`fireIntervalMs`), no GPS fix, or moving faster than `safety.fireDisabledAboveMps` (toast, button not greyed). Hold repeats at the weapon's interval.
- **Weapon swap**: Rifle (slot 1) and Sidearm (slot 2), loadout from `balance.roles.loadout`. ONE button shows the weapon, slot dashes and mag/reserve; a tap sends `SWAP_WEAPON {seq, to}`. FIRE is ignored during `weaponSwap.swapMs`; a swap cancels an unfinished reload (R-40a, `weaponSwap.cancelsReload`). Each weapon keeps its own mag and reserve; starting reserve depends on the role.
- **Reload**: takes `reloadMs`; a weapon swap cancels it (R-40a).
- **Scope**: 2.2x digital zoom; disabled above `safety.scopeDisabledAboveMps`.
- **Medic**: tap = use health kit (cancelled by damage); swipe up on a locked teammate = `PASS_ITEM`; if unsure, a manual list opens. Pass cooldown from `passing.cooldownMs`.
- **AI offline**: if the detector cannot load, FIRE stays on, a chip shows "AI OFFLINE - manual aim", and the claim carries `ai:"offline"`. The server decides the fallback; the client invents no numbers.
- **Effects**: transform and opacity only, no blur, no large shadows; fire flash 150 ms.

## 3. Sensors
GPS `watchPosition` (drop fixes worse than 40 m; speed from the API or from fix deltas). Compass: `webkitCompassHeading` on iPhone (permission needs a tap), otherwise the device-orientation formula for the BACK camera, circular low-pass, `headingOffset` for landmark calibration (screen not built yet). Wake Lock during a match. Vibration where supported; sound and flash everywhere.

## 4. Detector and claim v1
- Pipeline: rear camera (1280x720 requested) -> 320 px wide copy -> MediaPipe Object Detector (EfficientDet-Lite0), `person` only, score >= `hitValidation.claimMinConf` -> boxes.
- Runs in a **Web Worker** (classic worker in production because MediaPipe needs `importScripts`); falls back to the main thread; if both fail Fire stays disabled and the HUD says so. One frame in flight; drops from 12 to 8 fps if inference averages over 90 ms.
- Lock: crosshair inside the box shrunk 10%, box height >= `minBboxHeightFraction` of the frame; 3 frames to lock, 4 to unlock. Head = crosshair in the top `damage.headZoneTopFraction` of the box.
- No lock: `{ v:1, hasTarget:false, head:false, conf:0, bboxH:0, ageMs:0 }` (plus `ai:"offline"` if the AI failed). Claim with a lock, sent inside FIRE (matches `01-game-rules.md` 4.2):
```json
{ "hasTarget": true, "head": false, "conf": 0.81, "bboxH": 0.34, "ageMs": 60, "estDistM": 14.2 }
```
`bboxH` = box height / frame height; `ageMs` = time since the frame was captured; `estDistM` = focal(0.8 x frame width) x 1.7 m / box height in pixels (+-30%). FIRE also carries `pos {lat,lng,acc,spd}` and `heading`.
- Privacy: frames never leave the phone.

## 5. Network (against 03-protocol.md v0.3)
- Endpoint `VITE_WS_BASE/api/rooms/<CODE>/ws` (default `ws://127.0.0.1:8787`; phones need a second tunnel for the Worker). `VITE_API_BASE` for HTTP.
- Handshake: `HELLO {pv:1, playerId (uuid kept in localStorage), name, token|null, clientTs}` -> `JOIN_OK`; the resume token is kept in sessionStorage per room.
- Keepalive: `PING` every `network.pingIntervalMs` (10 s); RTT and clock offset (`serverTs - (clientTs + rtt/2)`) come from `PONG`.
- Every incoming frame goes through `parseServerMessage`; every outgoing frame through `ClientMessageSchema` (invalid messages are not sent).
- Close codes: 4001/4002/4003/4005 are final (no retry); 4004 with a saved token drops the token and retries; 4006 and network drops retry after 1, 2, 4, 8 s.
- `FIRE` and `PASS_ITEM` are built by `src/game/fire.ts` and unit-tested against the shared schemas. FIRE needs a GPS fix (`pos` is required); demo mode substitutes the origin.
- Gameplay messages (`POS` adaptive at `STATE.posRateMs`, `RELOAD`, `USE_ITEM`, `SWAP_WEAPON`, `CLIENT_STATUS`) and server events (`LOBBY_STATE`, `PHASE`, `STATE`, `REVEAL`, `HIT_RESULT`, `DAMAGE`, `KILL_FEED`, `ELIMINATED`, `ITEM_RECEIVED`, `ZONE_WARN`, `MATCH_END`) all use the schemas from `@campus/shared` v0.3.
- FIRE requires a GPS fix (C): accuracy <= 40 m and not older than `hitValidation.maxGpsAgeMs` (10 s). Without one the button stays on but shows "Waiting for GPS fix" (or "GPS stale") and nothing is sent. Position is lightly smoothed (accuracy-weighted). Mock GPS exists only when `import.meta.env.DEV`.
- Kills and team score update authoritatively from `STATE.score` in live matches, falling back to `KILL_FEED` derivation in offline demo mode.
- Dev page `?echo` (issue #11): connects to `ECHO00`, shows state, RTT, offset and a raw frame log, sends `ECHO`.

## 6. Open questions
See `docs/status/D.md`.

## Changelog
- v0.1 draft.
- v0.7: Aligned client network/state/balance with `03-protocol.md` v0.3 and `balance.json` v0.2.1 (`maxGpsAgeMs`, adaptive `POS`, `CLIENT_STATUS`, `STATE.score`, all `@campus/shared` message schemas).
- v0.6: CHANGE-001 messages: real `STATE` (both weapons, items, teammates, swap window; validated), `SWAP_WEAPON {seq, ts, to}`; GPS reuse limit 10 s (C's recommendation); "GPS stale" label.
- v0.5: protocol v0.2 (`claim.ai`, `SWAP_WEAPON {seq,to}`, `HIT_RESULT.mode`), balance v0.2 keys, and Account A's HUD design pack applied.
- v0.4: server events and pending client messages now mirror Account C's planned shapes; GPS rule (fix <= 40 m and <= 15 s old, mock GPS dev-only); scores derived from KILL_FEED.
- v0.3: rules v0.2 (two weapons + swap button, FIRE always enabled, AI-offline chip and claim).
- v0.2: network section rewritten against protocol v0.1 (handshake, validation, close codes, echo page); claim now includes `v: 1`.
