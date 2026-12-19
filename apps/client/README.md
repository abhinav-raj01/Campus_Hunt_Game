# Campus Hunt: client (apps/client)

Landscape HUD for the camera game: team panel, kill/team score, travel, mini map, scope, Gun 1/Gun 2, Medic, Reload, Fire.

## Run
```bash
pnpm install
pnpm --filter @campus/shared build && pnpm --filter @campus/worker dev   # Worker on :8787
pnpm --filter @campus/client dev                                       # client on :5173
```
Server echo test: open `/?echo` (needs the Worker running). Copy `.env.example` to `.env.local` to point at another Worker. `?room=CODE` makes the game use the real server instead of the offline mock.

Older notes:
```bash
cd apps/client
npm install            # or: pnpm install
npm run dev            # runs setup (copies MediaPipe wasm, downloads the model), then Vite on :5173
cloudflared tunnel --url http://localhost:5173   # phones need HTTPS for camera + GPS
```
- Open the https link on your phone. **Start match** asks for motion, camera and location.
- **Try demo without camera** (or `?demo`) fakes a target, teammates, reveals and incoming hits so every button can be tested at your desk.
- Real server: add `?ws=wss://YOUR_WORKER/api/rooms/CODE/ws` (messages follow the roadmap protocol in `src/game/types.ts`).

## Controls
| Button | Action |
|---|---|
| Fire | Works only while the crosshair is LOCKED on a detected person. Hold to repeat at the gun's fire interval. |
| Reload | Ring shows progress. Switching guns cancels it. |
| Gun 1 / Gun 2 | Weapons from `packages/shared/balance.json` (Gun 2 is demo-only, see docs/status/D.md Q1). |
| Scope | Toggles 2.2x zoom; boxes and lock stay aligned. |
| Medic | Tap: heal yourself (+35 over 3 s, cancelled by damage). Swipe up while aiming at a teammate: send a medkit (fallback list if unsure). |
| Safety lock | Fire is disabled above 2.5 m/s (stop to aim). |

## Assumptions to confirm
- "Traveld" in the sketch is shown as **Travel** = distance walked this match.
- "MDIC" is **Medic** (health kit).
- Mini map is heading-up: teammates blue, orange circles = hider reveals (grey ghost for 60 s).

## Not done yet
Echo page + `@campus/shared` types (blocked on C), A's reskin pack, compass calibration screen (`headingOffset` is ready), real-model inference test on a phone, tuning.

Files: `src/game/*` rules + network, `src/vision/*` detection and lock, `src/ui/*` screens, `src/sensors.ts` GPS/compass.
