# 03 - WebSocket & HTTP Protocol (v0.6)

Owner: Account C. Consumers: A, B, D.
All JSON payloads are validated with Zod in `packages/shared` (`@campus/shared`).
All timestamps (`serverTs`, `clientTs`, `ts`) are epoch milliseconds.

---

## 1. Endpoints & CORS / Origin Policy

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/health` | Health check (`{ ok, service, protocolVersion, serverTs }`) |
| `GET` | `/api/maps/pilot-v0` | Serve `pilot-v0` GeoJSON publicly (`ETag: "<meta.hash>"`, `If-None-Match` -> `304`, `Cache-Control: public, max-age=300`). Returns `404` for every other `mapId` (private/draft maps such as `campus-v1` load inside active rooms only). |
| `GET` | `/api/leaderboard` | Read-only public leaderboard from Supabase (`{ entries: [{ displayName, kills, deaths, matches, accuracy }], cachedAt }`, excludes test matches and positions, cached `60 s`, IP rate-limited `20 req / 60 s`). |
| `POST` | `/api/rooms` | Create a match room (optional `{ mode, scope, mapId, testMatch, allowManualAim, hideSec, huntSec, durationSec, revealEverySec }`; defaults `mode: "hide_seek"`, `scope: "classic"`, `mapId: "pilot-v0"`); returns `{ roomCode, expiresAt, mapHash, config }` (6 chars, alphabet `23456789ABCDEFGHJKLMNPQRSTUVWXYZ`, TTL `balance.match.roomTtlHours` = 3 h) |
| `GET` | `/api/rooms/:code/ws` | Upgrade to WebSocket routed to `MatchRoom` Durable Object (`:code` uppercased; Week 0 uses `ECHO00`) |

### Allowed Origins
When an `Origin` header is present on HTTP `/api/*` or WebSocket upgrade requests, the Worker enforces:
- `http://localhost:5173` and `http://127.0.0.1:5173` (local Vite dev)
- `https://*.trycloudflare.com` (`cloudflared` tunnel)
- `https://*.pages.dev` (Cloudflare Pages prod & preview deployments)
- Any explicit origin listed in `ALLOWED_ORIGINS` (comma-separated Wrangler variable)
- **`GET /api/leaderboard` exception:** allows **only** deployed hosted game origins (`https://*.pages.dev` or explicit `https://` origins in `LEADERBOARD_ALLOWED_ORIGINS` / `ALLOWED_ORIGINS`), rejecting localhost dev origins and tunnels with `403`.

Disallowed origins receive `403`. Non-browser clients without an `Origin` header (e.g., `wscat`, bots) are allowed.

---

## 2. Map Hash (`computeMapHash` in `@campus/shared`)

`meta.hash` and `JOIN_OK.mapHash` use the identical async helper `computeMapHash(geojson)` exported from `@campus/shared` (using Web Crypto `crypto.subtle.digest("SHA-256", ...)`):
1. Remove `meta.hash` (without mutating the input).
2. Canonicalize recursively by sorting all object keys alphabetically while preserving array order.
3. Serialize with `JSON.stringify` (no whitespace), encode as UTF-8, compute SHA-256, and format as 64 lowercase hex chars.

---

## 3. Handshake (`pv = 1`) & Reconnect

1. Client opens `wss://<host>/api/rooms/:code/ws`.
   - Unknown or expired rooms (other than `ECHO00`) send `ERROR` (`ROOM_NOT_FOUND`) and close **`4002`**.
2. Client sends `HELLO` as its **first** message:
   ```json
   {
     "t": "HELLO",
     "pv": 1,
     "playerId": "<uuid>",
     "name": "Arjun",
     "token": null,
     "clientTs": 1766000123000
   }
   ```
3. Server validates `HELLO`:
   - `pv !== 1` -> `ERROR` (`BAD_VERSION`) + close **`4001`**.
   - Non-`HELLO` first message, invalid JSON, schema failure, or invalid resume `token` -> `ERROR` (`BAD_MESSAGE`) + close **`4004`**.
   - Room at `balance.match.maxPlayersPerRoom` (16) -> `ERROR` (`ROOM_FULL`) + close **`4003`**.
4. Server responds with `JOIN_OK`, followed by `LOBBY_STATE` (or `PHASE` + `STATE` on mid-match reconnect):
   ```json
   {
     "t": "JOIN_OK",
     "pv": 1,
     "roomCode": "ABC234",
     "you": { "id": "<uuid>", "name": "Arjun", "isHost": true },
     "token": "<resume-token>",
     "serverTs": 1766000123050,
     "mapHash": "<64-char-sha256-or-null-in-echo>",
     "config": {
       "mode": "hide_seek",
       "scope": "classic",
       "mapId": "pilot-v0",
       "findersCount": 4,
       "durationSec": 1200,
       "hideSec": 180,
       "huntSec": 1200,
       "revealEverySec": 180,
       "hiderSeesFinders": true,
       "allowManualAim": true,
       "testMatch": false
     }
   }
   ```

### Reconnect Flow
- Client persists `{ playerId, token }` and retries with backoff (**1 s, 2 s, 4 s, 8 s**), sending `HELLO` with the saved `token`.
- Disconnected `> 45 s` (`disconnectAwaySec`) or hidden `> 20 s`: `AWAY`. Disconnected `> 180 s` (`disconnectOutSec`): `OUT` (`ELIMINATED` `DISCONNECT`).

---

## 4. Keepalive & Week-0 Echo

- **C -> S `PING`:** `{"t":"PING","id":1,"clientTs":1766000123000}`
- **S -> C `PONG`:** `{"t":"PONG","id":1,"clientTs":1766000123000,"serverTs":1766000123042}`
- **C -> S `ECHO`** (`ECHO00` only): `{"t":"ECHO","data":"hi"}`
- **S -> C `ECHO`** (`ECHO00` only): `{"t":"ECHO","data":"hi","serverTs":1766000123042}`

---

## 5. Lobby, Rules Ack, Host Controls & Phases (Week 1)

### `READY` / `ACK_RULES` / `CLIENT_STATUS` (C -> S)
- `{"t":"READY","ready":true}` (valid in `LOBBY`)
- `{"t":"ACK_RULES","clientTs":1766000123000}` (**R-98:** match cannot leave `COUNTDOWN` until every connected player has sent `ACK_RULES`)
- `{"t":"CLIENT_STATUS","ai":"offline","hidden":false}` (**R-97:** sent whenever detector online/offline state changes; `aiOffline` is visible to the host only)

### `SET_SETTINGS` / `START_MATCH` / `HOST_CTRL` (C -> S, Host Only)
- `SET_SETTINGS`: `{"t":"SET_SETTINGS","config":{...}}` — `LOBBY` only. Server validates against `balance.json` ranges (`hideSeekFinderRange`, `huntSecRange`, `everySecRange`, `modes.team_battle.durationSecRange` `[600, 1800]`, `modes.solo.durationSecRange` `[300, 900]`). `RoomConfig.testMatch` (boolean, default `false`) enables 2–3 player matches (`R-95`) and field-test shortened timer minimums (`R-99`: `hideSec` min `10`, `revealEverySec` min `20`, `huntSec` / `durationSec` min `120`).
- `START_MATCH`: `{"t":"START_MATCH"}` — rejects `< 4` connected players with `ERROR` `NOT_ENOUGH_PLAYERS` unless `config.testMatch === true` (minimum `2`).
- `HOST_CTRL`: `{"t":"HOST_CTRL","action":"pause|resume|kick|end","playerId":"<uuid?>","reason":"..."}` (`playerId` required for `"kick"`, closes kicked socket with `4005 KICKED`).

### `LOBBY_STATE` / `PHASE` (S -> C)
- `LOBBY_STATE`: `{ t: "LOBBY_STATE", roomCode, hostId, players: [{ id, name, isHost, ready, rulesAck, connected, status, aiOffline?, gpsLost? }], config, serverTs }`. Note: `aiOffline` and `gpsLost` are included **only** when sending to the host.
- `PHASE`: `{ t: "PHASE", phase: "LOBBY|COUNTDOWN|HIDE|HUNT|OVERTIME|PAUSED|ENDED", endsAt, nextRevealAt, serverTs, pausedFrom?, by?, reason?, pausedAt?, ackCount?, playerCount?, waitingForAck? }`.
  - `nextRevealAt`: server epoch ms of the next scheduled reveal in `hide_seek` `HUNT`/`OVERTIME` (or `null` in `LOBBY`/`COUNTDOWN`/`HIDE`/`ENDED` or modes without reveals).
  - During `COUNTDOWN`: includes `ackCount` and `playerCount` (rises as connected players send `ACK_RULES`).
  - When `phase === "PAUSED"`: carries `{ by, reason, pausedAt, pausedFrom }`, and clients freeze all countdowns. On `RESUME`, the server shifts `endsAt`, `nextRevealAt`, and every player's `reloadEndsAt` by the pause duration and broadcasts a fresh `PHASE` and `STATE` immediately.

---

## 6. Positions, State, Reveals & Zone Warnings (Week 1)

### `POS` (C -> S)
`{"t":"POS","lat":26.2735,"lng":73.009,"acc":6.5,"heading":142.3,"spd":1.2,"ts":1766000123456}`
- Adaptive `posRateMs` returned in `STATE`: `1000` when any live enemy is within `50 m`, else `3000`.
- **R-94:** If server receives no `POS` for `> 10000 ms` (`hitValidation.maxGpsAgeMs`), player is flagged `gpsLost` to host (cannot be hit).

### `STATE` (S -> C, ~1 Hz)
```json
{
  "t": "STATE",
  "hp": 100,
  "alive": true,
  "weapon": { "slot": 1, "id": "rifle", "fireMode": "auto", "mag": 30, "reserve": 90, "reloading": false, "reloadEndsAt": null, "swapUntil": 0 },
  "other": { "id": "sidearm", "mag": 12, "reserve": 36 },
  "score": { "kills": 2, "deaths": 0, "alive": { "finders": 4, "hiders": 6 } },
  "items": { "health_kit": 1, "ammo_pack": 0 },
  "posRateMs": 3000,
  "nextRevealAt": 1766000304000,
  "zoneFlags": { "currentZoneType": "battle", "inGrace": false, "graceEndsAt": null },
  "role": "finder",
  "team": "finder",
  "teammates": [],
  "serverTs": 1766000124000
}
```
- **R-33 / R-34 / CHANGE-003:** `nextRevealAt` matches `PHASE.nextRevealAt` (`number | null`; `null` outside `hide_seek` `HUNT`/`OVERTIME`). Exact enemy coordinates are NEVER included for active players (`teammates` has teammates only). `spectatePlayers` is included **only** when `alive === false`; `hostAlerts` is included **only** for the host.

### `REVEAL` / `ZONE_WARN` (S -> C)
- `REVEAL`: `{ t: "REVEAL", circles: [{ id, kind: "hider_ping|finder_radar", lat, lng, radiusM, expiresAt, ghostUntil }], serverTs }`. Live Hiders inside `safe` zones are omitted. Finders receive `hider_ping` (`radiusM: 25`); Hiders receive `finder_radar` (`radiusM: 60`) when `hiderSeesFinders` is true.
- `ZONE_WARN`: `{ t: "ZONE_WARN", zoneType: "restricted|start|shrink", graceMs, endsAt }`.

---

## 7. Combat, Item & Match End Messages

- **C -> S:**
  - `FIRE`: `{ t: "FIRE", seq, ts, pos: { lat, lng, acc, spd }, heading, claim: { v: 1, ai: "online"|"offline", hasTarget, head, estDistM?, conf, bboxH, ageMs, zoom? } }` (`claim.zoom` optional positive number, logged for tuning; `bboxH` is already un-zoomed by client; WebSocket per-socket limit is `30 msg/s` per `network.rateLimitMsgPerSec`)
  - `SWAP_WEAPON`: `{ t: "SWAP_WEAPON", seq, ts, to?: "rifle"|"sidearm" }` (cancels active reload when `weaponSwap.cancelsReload` is true)
  - `RELOAD`: `{ t: "RELOAD", seq, ts? }` (also auto-starts on server when firing empties `mag === 0` with `reserve > 0` per `fireRules.autoReloadOnEmpty`)
  - `PICKUP`: `{ t: "PICKUP", seq, nodeId }`
  - `USE_ITEM`: `{ t: "USE_ITEM", seq, item: "health_kit"|"ammo_pack" }`
  - `PASS_ITEM`: `{ t: "PASS_ITEM", seq, item: "health_kit"|"ammo_pack", toPlayerId, hint: { score, method: "bearing+color"|"manual" } }`
- **S -> C:**
  - `HIT_RESULT`: `{ t: "HIT_RESULT", seq, outcome: "hit"|"miss"|"rejected", mode: "ai"|"manual", reason?, dmg, head, kill, targetId? }` (`reason` required when `"rejected"`, e.g. `"DEAD"`, `"PAUSED"`, `"WRONG_PHASE"`, `"SAFE_ZONE"`, `"BAD_SEQ"`, `"SAFETY_LOCK"`, `"SWAPPING"`, `"RELOADING"`, `"NO_AMMO"`, `"FIRE_RATE"`, `"MANUAL_AIM_DISABLED"`)
  - `DAMAGE`: `{ t: "DAMAGE", dmg, hp, shooterBearing, shooterName }`
  - `KILL_FEED`: `{ t: "KILL_FEED", victimId, victimName, killerId, killerName, weapon, head, ts }`
  - `ELIMINATED`: `{ t: "ELIMINATED", victimId, killerName, reason: "SHOT"|"OUT_OF_BOUNDS"|"DISCONNECT"|"KICKED", respawnAt, weapon?, head?, distanceM? }` (`weapon`, `head`, `distanceM` optional; populated on `"SHOT"` kills)
  - `ITEM_RECEIVED`: `{ t: "ITEM_RECEIVED", item: "health_kit"|"ammo_pack", fromPlayerId, fromName }`
  - `MATCH_END`: `{ t: "MATCH_END", reason, winner, testMatch, stats: [{ id, name, role, team, kills, deaths, shots, hits, damage, survivedSeconds }], serverTs }`

---

## 8. Errors & Close Codes

- `ERROR` codes: `BAD_VERSION`, `ROOM_NOT_FOUND`, `ROOM_FULL`, `BAD_MESSAGE`, `KICKED`, `RATE_LIMIT` (fatal -> closes WebSocket) and `NOT_ENOUGH_PLAYERS`, `FORBIDDEN`, `INVALID_STATE` (non-fatal action errors; socket stays open).
- Close codes: `4001 BAD_VERSION`, `4002 ROOM_NOT_FOUND`, `4003 ROOM_FULL`, `4004 BAD_MESSAGE`, `4005 KICKED`, `4006 RATE_LIMIT`.

---

## Changelog
- **v0.6 (Jan 2027):** Added `GET /api/maps/pilot-v0` (`ETag = meta.hash`, `304`, `404` for all other map IDs including private `campus-v1`), `GET /api/leaderboard` (`displayName`, `kills`, `deaths`, `matches`, `accuracy`; `60 s` cache; deployed Pages/game origin only; IP rate-limited `20 / 60 s`), and optional `ELIMINATED.{weapon, head, distanceM}`.
- **v0.5 (Dec 2026, CHANGE-003):** Added `nextRevealAt` (`number | null`) to `PHASE` and `STATE`, `ackCount`/`playerCount` to `COUNTDOWN` `PHASE` (broadcast live as `ACK_RULES` arrive), `{ by, reason, pausedAt }` metadata on `PAUSED` `PHASE`, and immediate `PHASE` + `STATE` broadcast on `RESUME` with shifted timers (`endsAt`, `nextRevealAt`, `reloadEndsAt`).
- **v0.4 (Dec 2026, CHANGE-002):** Synced with `01-game-rules.md` / `balance.json` v0.3.0: `POST /api/rooms` defaults `mapId` to `"pilot-v0"`, added `STATE.weapon.fireMode` (`"auto"|"semi"`) and `reloadEndsAt`, optional `FIRE.claim.zoom`, server fire-rate validation with `intervalSlackMs` + `maxShotsPerSecond` (`"FIRE_RATE"` rejection), auto-reload on empty magazine (`fireRules.autoReloadOnEmpty`), and `network.rateLimitMsgPerSec: 30`.
- **v0.3 (Dec 2026):** Synced with Rules v0.2.1 (`R-94..R-98`): added async Web Crypto `computeMapHash()` spec, `ACK_RULES`, `CLIENT_STATUS`, `READY`, `SET_SETTINGS`, `START_MATCH`, `HOST_CTRL`, `POS`, `LOBBY_STATE`, `PHASE`, `STATE.score` + host-only `aiOffline`/`gpsLost`, `REVEAL`, `ZONE_WARN`, `RELOAD`, `DAMAGE`, `KILL_FEED`, `ELIMINATED`, `PICKUP`, `USE_ITEM`, `ITEM_RECEIVED`, `MATCH_END`, `RoomConfig.testMatch`/`durationSec`, and non-fatal `NOT_ENOUGH_PLAYERS`/`FORBIDDEN`/`INVALID_STATE` errors.
- **v0.2 (Dec 2026, CHANGE-001):** `balance.json` v0.2.0 schema, `SWAP_WEAPON`, `STATE` (`weapon` + `other`), `FIRE.claim.ai`, `HIT_RESULT.mode`, `RoomConfig.allowManualAim`.
- **v0.1 (Dec 2026):** Initial Week-0 protocol and `ECHO00` handshake.
