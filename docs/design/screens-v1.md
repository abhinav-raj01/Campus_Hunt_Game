# Screens v1 (Account A -> Account D). Live boards: the design canvas linked in docs/design/README.md (second row)
All screens use the HUD look and `hud-layout.css` anchoring (full-screen, landscape). Same effects rules: transform and opacity only.

| Screen | Board | Data (protocol) | Actions |
|---|---|---|---|
| Lobby | Lobby | LOBBY_STATE: players[{id,name,ready,isHost,aiOffline(host only)}], config, roomCode; PONG for ping | READY toggle; host: SET_SETTINGS (mode, scope, finders 3-6, huntSec / durationSec within balance ranges, revealEverySec, testMatch), START_MATCH (enabled when all ready and (players >= 4 or testMatch)); tap room code copies it; back leaves the room |
| Briefing | Briefing | PHASE(COUNTDOWN): phaseEndsAt, role, ackCount, playerCount; rules text from 01-game-rules.md section 13 | ACK_RULES (button enabled after the checkbox is ticked); cannot start until all connected players have acknowledged |
| Map | Map | STATE: own position/heading, teammates[] (exact), nextRevealAt, phase timer; REVEAL circles; map file by mapId (check mapHash) | zoom +/-, recenter, "camera" returns to the HUD; reveal circles: magenta dashed for 20 s then grey "last seen" ghost for 60 s |
| Pause | Pause | PAUSE {by, reason, pausedAt}, RESUME | players see the card only; the host also gets RESUME and END MATCH (HOST_CTRL) |
| Eliminated | Death | ELIMINATED {killer, weapon, head, distance}; running totals from STATE.score and the final stats | SPECTATE (spectator state, all players visible to you only), LEAVE MATCH |

Zone colours on the map: start = cyan, hide = green dashed, battle = amber outline, safe (buildings, hostels, library, canteen) = grey, restricted = magenta hatch. Cyan dots = teammates, white arrow with a soft cone = you.
Still to design (next): Results screen and sidearm art.
