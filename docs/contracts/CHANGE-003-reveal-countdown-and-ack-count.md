# CHANGE-003 (CONTRACT-CHANGE) - reveal countdown, pause shift, rules-ack count
Raised by Account A (answers Account D's question #2 in docs/status/D.md). APPROVED to implement now, not after FT1.
1. `STATE` and `PHASE` gain `nextRevealAt` (server epoch ms, or null when there is no scheduled reveal: lobby, countdown, hide, ended, or modes without reveals). The top bar shows `nextRevealAt - serverNow`.
2. On PAUSE the client freezes all countdowns. On RESUME the server shifts `phaseEndsAt`, `nextRevealAt` and every `reloadEndsAt` by the pause length and sends a fresh PHASE and STATE immediately. PAUSE carries `{by, reason, pausedAt}`.
3. During COUNTDOWN, `PHASE` carries `ackCount` and `playerCount` so the briefing screen can show "7 / 12 confirmed".
4. Tests: value is null outside HUNT/OVERTIME in hide_seek; value shifts by exactly the pause length; ackCount rises as ACK_RULES arrive.
