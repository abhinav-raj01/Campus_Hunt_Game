# 01 - Game rules (v0.3.1 DRAFT)

Owner: Account A. Consumers: B (map), C (server), D (client).
Keywords MUST / MUST NOT / SHOULD are used in the RFC sense. All numbers come from `packages/shared/balance.json` (key names in `code`). Rule ids (R-xx) are referenced by issues and tests.

## 1. Roles and modes
- **R-01** Modes: `hide_seek` (flagship), `team_battle`, `solo`. Scopes: `classic` (whole map) or `small:<scopeId>` (sub-zone with shrinking circle).
- **R-02** `hide_seek`: players are split into **Finders** (default 4, host may choose 3 to 6) and **Hiders** (everyone else). Roles are assigned randomly by the server at COUNTDOWN. `match.minPlayers` = 4 (a host "test match" may start with `testMatchMinPlayers` = 2).
- **R-03** Team assignment in `team_battle`: server balances teams; sizes differ by at most 1.
- **R-04** Friendly fire is OFF (`damage.friendlyFire`). Finders cannot damage Finders; Hiders cannot damage Hiders; same-team players cannot damage each other.

## 2. Match lifecycle (state machine)
`LOBBY -> COUNTDOWN -> HIDE -> HUNT -> OVERTIME -> ENDED`, with `PAUSED` possible during COUNTDOWN, HIDE, HUNT and OVERTIME.
| Phase | Duration key | Rules |
|---|---|---|
| LOBBY | none | Players join with a room code. Host sets mode, scope, timers within the allowed ranges. Rules card shown. |
| COUNTDOWN | `match.countdownSec` | Server assigns roles/teams and spawn nodes (far apart). All players must have acknowledged the rules card (`safety.rulesCardAckRequired`). |
| HIDE | `match.hideSec` | **Combat disabled for everyone.** Finders stay in the Start zone with a blacked-out screen. Hiders move into Hide zones. |
| HUNT | `match.huntSec` | Combat enabled. Reveals run on schedule (section 3). Items spawn. |
| OVERTIME | `match.overtimeSec` | Last part of HUNT (the final `overtimeSec` seconds). Reveal interval drops to `reveal.overtimeEverySec`. In Small Area scope the final shrink step may apply. |
| ENDED | none | Result computed, summary saved to the database, room closes after a short results period. |
- **R-10** `team_battle` and `solo` skip HIDE (COUNTDOWN goes straight to HUNT); they have no role split and no reveals.
- **R-11** All timers are server time. Clients show countdowns using a clock offset.
- **R-12** Host MAY change settings only in LOBBY.

## 3. Reveal (the 3-minute map drop) - `hide_seek` only
- **R-30** First reveal at HUNT start + `reveal.everySec`, then every `everySec`.
- **R-31** For each live Hider NOT inside a Safe zone, the server picks a random point within `reveal.jitterM` of the true position and sends a circle of radius `reveal.radiusM`, visible `reveal.visibleSec` seconds, then a grey "last seen" ghost for `reveal.ghostSec` seconds.
- **R-32** Circles go to Finders only. If `reveal.hiderRadar` is true, Hiders receive a blurred circle (radius `reveal.radarBlurM`) for each Finder at the same moment.
- **R-33** Servers MUST NOT send exact enemy coordinates at any other time. Teammates are always exact.
- **R-34** Spectators (eliminated players) see all players; this data MUST NOT reach active players.

## 4. Combat
### 4.1 Weapons and damage
- **R-40** **Loadout:** every player carries two weapons, `rifle` (slot 1) and `sidearm` (slot 2), in every mode. Stats in `weapons.*`; starting ammo per role in `roles.*.reserveAmmo` (Hiders get less rifle ammo). Starting HP 100 (`roles.*.hp`).
- **R-40a** **One-button swap:** a single control cycles slot 1 <-> slot 2. A swap takes `weaponSwap.swapMs`; FIRE is ignored during a swap; a swap cancels an unfinished reload. Each weapon keeps its own magazine and reserve.
- **R-41** Damage = `base * falloff(distance)`, where base is `bodyDmg` (or `headDmg` for a headshot), and `falloff(d) = 1` for `d <= damage.falloffStartM`, else linearly down to `damage.falloffMinMultiplier` at weapon range. Round to an integer.
- **R-42** Headshot: the client claim's `head` flag, set when the crosshair is in the top `damage.headZoneTopFraction` of the detected person box.
### 4.2 Aiming model and firing
- **R-46 Aiming model:** the player aims **manually** by pointing the phone camera at the target. The on-device AI does not aim for the player; it only reports whether a person is under the crosshair (the claim). The server then validates the hit.
- **R-46a FIRE is always available** (with or without a lock). A FIRE that passes the preconditions below always consumes ammo; whether it hits depends on R-46b.
- **Preconditions (server MUST check all):** shooter alive; phase HUNT or OVERTIME and not PAUSED; shooter not in a Safe zone; ammo in magazine > 0; not reloading; not swapping; time since last shot >= `fireIntervalMs`; `pos.spd <= safety.fireDisabledAboveMps`; sequence number greater than the last. Otherwise the FIRE is rejected with a reason and consumes nothing.
- **R-46b Hit needs a valid claim (AI online):** a shot can hit only if `claim.hasTarget = true`, `conf >= hitValidation.claimMinConf`, `bboxH >= hitValidation.minBboxHeightFraction` and `ageMs <= hitValidation.claimMaxAgeMs`. No valid claim = `miss` (ammo spent).
- **R-46c Fire modes:** `weapons.<id>.fireMode` is `auto` (rifle: hold the FIRE button to keep firing, one shot every `fireIntervalMs`) or `semi` (sidearm: one shot per tap). The client sends one FIRE per shot. The server enforces the interval itself and accepts a FIRE that arrives at most `fireRules.intervalSlackMs` early (network jitter); anything faster is rejected with reason `FIRE_RATE` and spends no ammo. No weapon may exceed `fireRules.maxShotsPerSecond`.
- **R-44a Reload and empty magazine:** reload takes the weapon's `reloadMs` (rifle 2600 ms, sidearm 1800 ms); the client plays the reload animation over exactly that time using the server's `reloadEndsAt`. If the magazine reaches 0 and reserve ammo exists, the server starts a reload automatically (`fireRules.autoReloadOnEmpty`). Swapping weapons cancels the reload.
- **R-49 Scope (aim down sights):** the Scope button toggles the scoped view. Zoom is `scope.zoom` (2.2x), the transition takes `scope.transitionMs`, and the player may fire while scoped. The client MUST report `claim.bboxH` normalised to the un-zoomed frame (box height divided by the zoom) and may send `claim.zoom`; the server rules do not change.
- **R-47 AI OFFLINE fallback:** if the camera AI cannot run, the client sends `claim.ai = "offline"` and shows an "AI OFFLINE - manual aim" chip. If the host allows it (`fallback.enabled`, host may disable in LOBBY), the server resolves the shot with geometry only (section 4.3, no `estDistM` check), with the aiming cone capped at `fallback.coneMaxDeg`, damage multiplied by `fallback.damageMultiplier`, no headshots, and marks the result `mode: "manual"`. Players using the fallback are shown to the host.
### 4.3 Hit resolution
1. For each enemy (not same team, alive, not in a Safe zone, not spawn-protected) take the last known position, extrapolated up to `maxExtrapolationMs` using recent velocity. Ignore any enemy whose last GPS fix is older than `hitValidation.maxGpsAgeMs` (stale targets cannot be hit; see R-94).
2. `gpsErr = clamp(max(accShooter, accTarget), gpsErrClampM[0], gpsErrClampM[1])`.
3. Within range if `distance <= weaponRange + gpsErr` (`rangeToleranceUsesGpsErr`).
4. Aiming cone: `cone = clamp(atan2(coneBaseM + gpsErr, distance), coneMinDeg, coneMaxDeg)`. Candidate if `|bearingToTarget - shooterHeading| <= cone`.
5. Line of sight: reject if the segment shooter-target crosses any **solid** wall. `glass` and `fence` walls do not block.
6. (AI online only) If the claim's `estDistM` is present and differs from GPS distance by more than `estDistTolerancePct` AND more than `estDistToleranceM`, accept only if the bearing difference is within half the cone.
7. Pick the candidate with the smallest bearing difference. Apply damage (R-41). Otherwise the result is `miss`.
- **R-43** Server replies HIT_RESULT to the shooter and DAMAGE (with `shooterBearing`) to the victim. KILL_FEED goes to everyone on a kill.
- **R-44** Reload: takes `reloadMs`; the magazine fills from reserve by `min(missing, reserve)`. Switching items does not cancel reload.
- **R-45** No HP regeneration. Healing comes only from health kits.

## 5. Items
| Item | Effect | Limits |
|---|---|---|
| `health_kit` | Heals `healAmount` over `healDurationMs`; cancelled if the player takes damage; cannot be used at full HP; HP never exceeds 100 | carry `maxCarry`; respawns `respawnSec` after pickup |
| `ammo_pack` | Adds `ammo` to reserve | carry `maxCarry`; respawns `respawnSec` |
- **R-50** Items spawn at map nodes of kind `loot`, all present at HUNT start. Loot nodes SHOULD be at least `items.lootMinSpacingM` apart.
- **R-51** An item is visible on a player's map only within `items.visibleRadiusM`. Pickup requires being within `items.pickupRadiusM` of the node (last server-known position).
- **R-52** **Passing:** same team only (`passing.sameTeamOnly`), recipient within `passing.rangeM` (+ GPS tolerance up to `passing.toleranceM`), both alive, sender has the item, sender cooldown `passing.cooldownMs`. Recipient capacity is respected; otherwise the pass is rejected with a reason.
- **R-53** In `hide_seek`, "same team" means the same role side: Hiders can pass items to Hiders and Finders to Finders.

## 6. Zones and walls
| Zone type | Rule |
|---|---|
| `start` | Finders' start area. During HIDE, Finders MUST stay inside (see R-62). |
| `hide` | Hiders may enter; combat allowed during HUNT. |
| `battle` | Normal play area. |
| `safe` | **No weapons.** FIRE rejected; players inside cannot be hit and are excluded from reveals. Hostels, labs, library, canteen, staff areas. |
| `restricted` | Danger areas (roads, construction, water, electrical). **R-60:** on entry send ZONE_WARN with `restricted.graceSec`; after the grace, the player loses `restricted.damagePerSec` HP per second; at 0 HP they are eliminated with reason `OUT_OF_BOUNDS`. |

- **R-61** Positions outside every zone of the chosen scope count as out of bounds and are treated as `restricted`.
- **R-62** Finder outside `start` during HIDE: ZONE_WARN, then after `zones.startZoneExitDuringHide.graceSec` lose `damagePerSec` HP per second down to `hpFloor` (cannot be eliminated by this rule).
- **R-63** Small Area shrink: the play circle shrinks by `radiusFactor` every `zones.shrink.intervalSec` (not below `minRadiusM`), announced `warnSec` ahead. Outside the circle: `outsideDamagePerSec` HP per second.

| Wall kind | Blocks shots | Blocks walking |
|---|---|---|
| `solid` | yes | yes |
| `glass` | no | yes |
| `fence` | no | yes |

- **R-64** **Zone priority:** when zones overlap at a point, the highest-priority zone decides the rules there: `restricted` > `safe` > `start` > `hide` > `battle`. Positions outside every zone of the chosen scope count as `restricted` (R-61). Example: a point inside a hostel (safe) that is also inside a gate buffer (restricted) is restricted, so safety penalties apply first. Reveal exclusion (R-31) applies only to `safe`.
- **R-65** **Wall semantics:** only `solid` walls block shots. `glass` and `fence` walls block walking only (they never block a shot or the camera view). Walls apply equally in both directions between shooter and target. Because every building is both a `safe` zone and a `solid` wall (v1 decision), nobody can be hit inside a building and no shot passes through one.

## 7. Elimination, spectating, respawn
- **R-70** At 0 HP a player is eliminated: server sends ELIMINATED; the player becomes a spectator.
- **R-71** Respawn: none in `hide_seek`; `respawn.teamBattleSec` at the team base in `team_battle`; `respawn.soloSec` in `solo`. Respawned players get full HP, full ammo and `spawnProtectionSec` of protection (team_battle and solo only).
- **R-72** Spectators cannot talk to or signal active players.

## 8. Win conditions
- **R-80** `hide_seek`: Finders win when every Hider is eliminated. Hiders win if at least one Hider is alive when OVERTIME ends.
- **R-81** `team_battle`: first team to `killLimit` kills, or the team with more kills at `durationSec`; equal kills = draw.
- **R-82** `solo`: most kills in `durationSec`; tie-break fewer deaths, then earlier last kill.
- **R-83** Stats recorded per player: kills, deaths, shots, hits, damage, survived seconds, role/team.

## 9. Disconnects and host controls
- **R-90** Reconnect with the resume token. No POS or app hidden for `antiCheat.awayAfterHiddenSec` seconds: status AWAY (shown to host).
- **R-91** Disconnected over `network.disconnectAwaySec`: AWAY; over `network.disconnectOutSec`: eliminated with reason `DISCONNECT` (host may override).
- **R-92** Host can PAUSE/RESUME, kick, and end the match. If the host leaves, the longest-connected player becomes host.
- **R-93** PAUSE freezes timers, reveals, damage and zone penalties for everyone immediately.

- **R-94** **Stale GPS:** a player whose last fix is older than `hitValidation.maxGpsAgeMs` (10 s) cannot be hit, is shown to the host as GPS LOST, and follows R-90/R-91 (AWAY, then OUT). Switching location off therefore never makes a player safe.
- **R-95** **Test match:** the host may set `config.testMatch = true` in LOBBY. Only then may a match start with fewer than `match.minPlayers` players (at least `match.testMatchMinPlayers`). Without the flag, START_MATCH is rejected with reason `NOT_ENOUGH_PLAYERS`. Test matches are labelled in the database and do not count toward leaderboards (`match.testMatchRecordsStats` = false).
- **R-96** **Mode timers:** `hide_seek` uses `match.huntSec` (range `match.huntSecRange`); `team_battle` and `solo` use `modes.<mode>.durationSec` (ranges in `modes.<mode>.durationSecRange`). The host may override the main duration in LOBBY within the range; the server validates it.
- **R-97** **AI status:** the client reports `CLIENT_STATUS {ai:"online"|"offline"}` whenever the detector state changes. The server keeps `aiOffline` per player and shows it only to the host (lobby and in-match player list).
- **R-99** **Test-match timers:** when `config.testMatch` is true the host may shorten timers for field tests down to `testMatch.hideSecMin`, `testMatch.revealEverySecMin` and `testMatch.huntSecMin`. Outside test matches the normal ranges apply.
- **R-98** **Rules acknowledgement:** each player sends `ACK_RULES`; the match cannot leave COUNTDOWN until every connected player has acknowledged (`safety.rulesCardAckRequired`).

## 10. Fair play
- **R-A1** Speed above `antiCheat.maxSpeedMps` or a jump over `teleportFlagM` between fixes: flag the player and notify the host; do not silently eliminate.
- **R-A2** Unknown message types and invalid JSON are dropped; more than `network.rateLimitMsgPerSec` messages per second: RATE_LIMIT error, then close.
- **R-A3** The server never trusts client HP, ammo, item counts or phase.

## 11. Safety rules (NON-NEGOTIABLE)
- **R-S1** **Safety lock:** FIRE and the Scope view are disabled while speed is above `safety.fireDisabledAboveMps` (2.5 m/s).
- **R-S2** Restricted zones always warn and penalise (R-60). Roads, stairs and construction MUST be mapped as `restricted` or `safe`.
- **R-S3** Host PAUSE must always work and reach every connected phone within 2 seconds.
- **R-S4** **Weapon presentation:** in-app weapon art MAY look realistic (like any shooter game), but: no real-world brand or model names or logos; shot and reload sounds MUST be synthetic/stylised, never real gunfire recordings, with a volume cap and a headphones recommendation on the rules card (sound is what can alarm people nearby); NO physical gun-shaped props - players use phones and armbands only.
- **R-S5** The rules card (below) must be shown and acknowledged before every match.
- **R-S6** Recommend daylight play, armbands, a non-playing marshal, and informing campus security.

## 12. Privacy rules
- **R-P1** Camera frames never leave the device.
- **R-P2** Exact positions exist only in server memory during a match; the database stores events and totals only.
- **R-P3** A consent screen explains location and camera use.

## 13. Player rules card (text for the UI)
1. This is a game. Stay safe. Do not run while looking at your phone. The game will block firing when you run.
2. Never enter red zones: roads, stairs, construction, water, electrical rooms.
3. Grey zones (hostels, labs, library, canteen) are no-weapon zones. Be quiet and respectful there.
4. Wear your armband. Do not play in the dark or in bad weather.
5. If anyone is hurt or lost, tell the host. The host can PAUSE everything.
6. No pushing, grabbing or physical contact. Aim with the camera only.
7. Do not point your phone at people who are not playing.
8. Your camera never uploads video. Your location is only used during the match.

## 14. Client HUD rules (design contract, landscape)
- **R-H1** In-game orientation is **landscape**.
- **R-H2** Required elements: squad strip (top-left), timer + reveal countdown + kills (top-centre), radar (top-right), reticle (centre), weapon swap button directly above the health bar (bottom-centre), Scope and Medic (bottom-left), Reload and FIRE (bottom-right). No distance-travelled stat.
- **R-H3** Reticle states: **idle** (thin white reticle, FIRE dim); **spotted** (enemy in view, faint magenta brackets); **locked** (crosshair on enemy: bright magenta brackets, BODY LOCK or HEAD LOCK with distance, FIRE glows); **teammate** (cyan brackets with name, FIRE stays dim, item pass enabled).
- **R-H4** On every FIRE: muzzle flash (about 150 ms), small recoil, shot sound; on a hit confirmation: white hit marker and damage number; on a kill: red marker.
- **R-H7** **Weapon view:** hip view by default (rifle art lower right, front sight near the centre), scope view when scoped (baked reticle at the exact screen centre, sight window see-through so the camera shows through), reload animation synced to the reload time. Art and placement: `docs/design/assets/weapon/` and `weapon-manifest.json`. Auto fire restarts the muzzle flash on every shot (60 to 70 ms) with a small recoil (about 70 ms).
- **R-H5** Visual effects MUST use only transform and opacity (no blur, no large shadows) and MUST be disabled when the OS reduce-motion setting is on.
- **R-H6** Colours: cyan = you and teammates; magenta = enemy, lock, FIRE; red = damage and low health.

## 15. Open items (to decide before Week 3)
Scoring and MVP formula; Hider radar default (currently ON); minimum players for non-test matches; revive and shield (v2); field-test tuning of penalties (adopted as proposed in v0.2); fallback numbers after FT3.

## Changelog
- v0.3.1: zone priority (R-64) and wall semantics (R-65), requested by Account B.
- v0.3.0: automatic rifle (hold to fire), semi-auto sidearm, new rifle/sidearm numbers, timed reload with auto-reload, scope rules, test-match timers, weapon view rules.
- v0.2.1: stale-GPS rule, explicit test-match flag, mode timer overrides, AI-offline host visibility, rules acknowledgement (answers to Account C's questions).
- v0.2 (Dec 2026): two-weapon loadout with one-button swap; manual aiming model, FIRE always available, hit needs a valid claim; AI-offline fallback; R-S4 relaxed for in-app art, strict on sound and props; landscape HUD rules; penalties adopted.
- v0.1 (Dec 2026): first draft from the Master Roadmap section 5.
