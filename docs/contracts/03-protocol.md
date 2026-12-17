# 03 - WebSocket & HTTP Protocol (v0.2)

Owner: Account C. Consumers: A, D.
All JSON payloads are validated with Zod in `packages/shared` (`@campus/shared`).
All timestamps (`serverTs`, `clientTs`, `ts`) are epoch milliseconds.

---

## 1. Endpoints & CORS / Origin Policy

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/health` | Health check (`{ ok, service, protocolVersion, serverTs }`) |
| `POST` | `/api/rooms` | Create a match room; returns `{ roomCode, expiresAt }` (6 chars, alphabet `23456789ABCDEFGHJKLMNPQRSTUVWXYZ`, TTL `balance.match.roomTtlHours` = 3 h) |
| `GET` | `/api/rooms/:code/ws` | Upgrade to WebSocket routed to `MatchRoom` Durable Object (`:code` uppercased; Week 0 uses `ECHO00`) |

### Allowed Origins
When an `Origin` header is present on HTTP `/api/*` or WebSocket upgrade requests, the Worker enforces:
- `http://localhost:5173` and `http://127.0.0.1:5173` (local Vite dev)
- `https://*.trycloudflare.com` (`cloudflared` tunnel)
- `https://*.pages.dev` (Cloudflare Pages prod & preview deployments)
- Any explicit origin listed in `ALLOWED_ORIGINS` (comma-separated Wrangler variable)

Disallowed origins receive `403`. Non-browser clients without an `Origin` header (e.g., `wscat`) are allowed in v0.2.

---

## 2. Handshake (`pv = 1`)

Week 0 uses room code `ECHO00`, which auto-initializes in echo mode (`mapHash: null`, `config: null`).

1. Client opens `wss://<host>/api/rooms/:code/ws`.
   - If the room does not exist or has expired (except `ECHO00`), the server sends `ERROR` (`ROOM_NOT_FOUND`) and closes with **`4002`**.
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
   - Non-`HELLO` first message, invalid JSON, or invalid schema -> `ERROR` (`BAD_MESSAGE`) + close **`4004`**.
   - Room at `balance.match.maxPlayersPerRoom` (16) -> `ERROR` (`ROOM_FULL`) + close **`4003`**.
4. Server responds with `JOIN_OK`:
   ```json
   {
     "t": "JOIN_OK",
     "pv": 1,
     "roomCode": "ECHO00",
     "you": { "id": "<uuid>", "name": "Arjun", "isHost": true },
     "token": "<resume-token>",
     "serverTs": 1766000123050,
     "mapHash": null,
     "config": null
   }
   ```

---

## 3. Keepalive & Week-0 Echo

### `PING` / `PONG` (every 10 s per `balance.network.pingIntervalMs`)
- **C -> S:** `{"t":"PING","id":1,"clientTs":1766000123000}`
- **S -> C:** `{"t":"PONG","id":1,"clientTs":1766000123000,"serverTs":1766000123042}`

### `ECHO` (Week 0 `ECHO00` mode only)
- **C -> S:** `{"t":"ECHO","data":"hi"}`
- **S -> C:** `{"t":"ECHO","data":"hi","serverTs":1766000123042}`

---

## 4. Combat & Item Messages (Synced with `01-game-rules.md` v0.2)

Active in match gameplay (Weeks 2–8); Zod schemas & types are exported in `@campus/shared`.

### `FIRE` (C -> S)
Sent whenever the player taps FIRE (`R-46a`: accepted with or without an AI lock; always spends 1 ammo if preconditions pass).

- **AI online (`claim.ai = "online"`, default):**
  ```json
  {
    "t": "FIRE",
    "seq": 412,
    "ts": 1766000123456,
    "pos": { "lat": 26.2735, "lng": 73.009, "acc": 6.5, "spd": 1.1 },
    "heading": 142.3,
    "claim": {
      "v": 1,
      "ai": "online",
      "hasTarget": true,
      "head": false,
      "estDistM": 14.2,
      "conf": 0.81,
      "bboxH": 0.27,
      "ageMs": 90
    }
  }
  ```
- **AI offline fallback (`claim.ai = "offline"`, `R-47`):**
  ```json
  {
    "t": "FIRE",
    "seq": 413,
    "ts": 1766000124456,
    "pos": { "lat": 26.2735, "lng": 73.009, "acc": 6.5, "spd": 0.4 },
    "heading": 142.3,
    "claim": {
      "v": 1,
      "ai": "offline",
      "hasTarget": false
    }
  }
  ```
  When `fallback.enabled` (and not disabled by host via `RoomConfig.allowAiFallback`), the server resolves geometry-only with cone capped at `fallback.coneMaxDeg`, damage `* fallback.damageMultiplier`, no headshots, and returns `mode: "manual"` in `HIT_RESULT`.

### `SWAP_WEAPON` (C -> S, `R-40a`)
One-button weapon swap cycling slot 1 (`rifle`) <-> slot 2 (`sidearm`). Takes `balance.weaponSwap.swapMs` (400 ms) and cancels an unfinished reload. `to` may be omitted to toggle or specified explicitly (`"rifle" | "sidearm"`).
```json
{ "t": "SWAP_WEAPON", "seq": 414 }
```

### `HIT_RESULT` (S -> Shooter, `R-43`, `R-47`)
```json
{
  "t": "HIT_RESULT",
  "seq": 413,
  "outcome": "hit",
  "mode": "manual",
  "dmg": 14,
  "head": false,
  "kill": false,
  "targetId": "<uuid>"
}
```
- `outcome`: `"hit" | "miss" | "rejected"` (`reason` included when `"rejected"`).
- `mode`: `"ai"` (normal claim-gated shot) or `"manual"` (`claim.ai = "offline"` geometry fallback).

### `PASS_ITEM` (C -> S)
```json
{
  "t": "PASS_ITEM",
  "seq": 5,
  "item": "health_kit",
  "toPlayerId": "<uuid>",
  "hint": { "score": 0.74, "method": "bearing+color" }
}
```
(`hint.method` is `"bearing+color"` or `"manual"`.)

---

## 5. Planned Week 1–4 Messages (To Be Added in Week 1 PR)
- **C -> S:** `READY`, `SET_SETTINGS`, `START_MATCH`, `HOST_CTRL`, `POS`, `RELOAD`, `PICKUP`, `USE_ITEM`.
- **S -> C:** `LOBBY_STATE`, `PHASE`, `STATE`, `REVEAL`, `DAMAGE`, `KILL_FEED`, `ELIMINATED`, `ITEM_RECEIVED`, `ZONE_WARN`, `MATCH_END`.

---

## 6. Errors, Close Codes, Rate Limit & Reconnect

### `ERROR` Message (S -> C)
```json
{
  "t": "ERROR",
  "code": "BAD_VERSION | ROOM_NOT_FOUND | ROOM_FULL | BAD_MESSAGE | KICKED | RATE_LIMIT",
  "msg": "Human-readable reason"
}
```

### WebSocket Close Codes
| Code | Error `code` | When sent |
|---|---|---|
| `4001` | `BAD_VERSION` | `HELLO.pv !== 1` |
| `4002` | `ROOM_NOT_FOUND` | Unknown or expired room code |
| `4003` | `ROOM_FULL` | Room already has `maxPlayersPerRoom` (16) players |
| `4004` | `BAD_MESSAGE` | Malformed JSON, non-`HELLO` first frame, schema failure before join, or invalid resume `token` |
| `4005` | `KICKED` | Player kicked by host |
| `4006` | `RATE_LIMIT` | Exceeded `balance.network.rateLimitMsgPerSec` (20 msg/s) |

### Reconnect Flow
- Client persists `{ playerId, token }` for the active room and retries WebSocket connect with exponential backoff (**1 s, 2 s, 4 s, 8 s**).
- On reconnect, client sends `HELLO` with the saved `token`.
- Server verifies `(playerId, token)`, closes any stale socket for that player, and sends `JOIN_OK` with the preserved `isHost` and `token`.
- Disconnect thresholds (`balance.network`): marked `AWAY` after `45 s`, `OUT` after `180 s`.

---

## Changelog
- **v0.2 (Dec 2026, CONTRACT-CHANGE):** Synced with `01-game-rules.md` v0.2 and `balance.json` v0.2.0 (`roles.loadout` + `rifle`/`sidearm`); added `SWAP_WEAPON` (C -> S), `claim.ai: "online" | "offline"` + optional fields on `FIRE`, `HIT_RESULT` (S -> C) with `mode: "ai" | "manual"`, and `RoomConfig.allowAiFallback`.
- **v0.1 (Dec 2026):** Initial Week-0 protocol: HTTP room routes, Origin/CORS rules, `pv = 1` handshake (`HELLO` / `JOIN_OK` / `ERROR` / `PING` / `PONG` / `ECHO`), close codes `4001..4006`, reconnect contract, and `FIRE` / `PASS_ITEM` stubs.
