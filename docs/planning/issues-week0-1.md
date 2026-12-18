# Issues for Week 0 and Week 1

Create these on GitHub (Issues tab). Labels: `A`, `B`, `C`, `D`, `week-0`, `week-1`, `CONTRACT-CHANGE`, `blocked`, `P0`-`P3`. Add each to the Project board (columns: Backlog, This week, In progress, Review, Done).

## Week 0 - Foundations
| # | Title | Label | Acceptance test |
|---|---|---|---|
| 1 | Commit AGENTS.md, 00-brief.md, 01-game-rules.md v0.1, balance.json | A | Files on `main`; all agents confirm they read them |
| 2 | Create GitHub Project board and labels | A | Board exists with 5 columns and all labels |
| 3 | Move stray roadmap files into `docs/roadmap/` | A | Repo root contains only config, README, AGENTS.md and folders |
| 4 | Root monorepo setup: package.json, pnpm-workspace.yaml, tsconfig.base.json, ESLint/Prettier, CI skeleton | C | `pnpm install` and `pnpm lint` pass on a clean clone |
| 5 | `packages/shared` skeleton with Zod stubs: HELLO, JOIN_OK, ERROR, PING, PONG, ECHO and balance.json loader | C | Types import from `@campus/shared` in client and worker |
| 6 | Cloudflare Worker + MatchRoom Durable Object (SQLite, Hibernation) with echo room `ECHO00` | C | wscat/browser connects, HELLO -> JOIN_OK, PING -> PONG, ECHO round-trips |
| 7 | Write `03-protocol.md` v0.1 (handshake, close codes, reconnect) | C | Matches the handshake agreed in the Account D message |
| 8 | Supabase project + first migration (profiles, maps, matches, match_players, match_events) + RLS | C | `supabase db push` succeeds; RLS on |
| 9 | Daily cron ping to Supabase | C | Cron runs; project stays active |
| 10 | Survey plan, survey sheet, tools (QGIS, geojson.io, GPX logger) | B | Sheet and plan committed to `maps/survey/` |
| 11 | Client skeleton: Vite + Preact PWA, manifest, service worker, permission wizard stub, WS echo page | D | Installable on a phone; echo works over mobile data |
| 12 | Cloudflare Pages project connected to repo | C/D | PWA reachable by HTTPS URL |
| 13 | Write `04-client-spec.md` v0.1 (screens, sensors, detector claim v1) | D | Claim payload matches `01-game-rules.md` section 4.2 |
| 14 | Week-0 exit test | all | Phone on mobile data opens the PWA and echo round-trips |

## Week 1 - Live map and lobby
| # | Title | Label | Acceptance test |
|---|---|---|---|
| 15 | `02-map-schema.json` + `02-map-spec.md` v1 | B | Schema validates sample map; `meta.origin`, `mapHash` defined |
| 16 | Pilot map: 2 zones, 5 nodes, 3 walls | B | Passes validator; served at a fixed URL |
| 17 | `validate-map` CLI v0 | B | Catches open polygons, duplicate ids, missing props |
| 18 | UI/UX design pack v1 (wireframes, colours, fonts, components) | A | Files in `docs/design/`; reviewed against rules card and safety lock |
| 19 | Rooms: create code, lobby, host settings, ready-up | C | 4 clients can create/join, host changes mode in LOBBY |
| 20 | POS relay, adaptive rate, phase machine, reveal alarms | C | Reveal circle arrives on Finders' phones at the scheduled time |
| 21 | Reconnect with token, AWAY/OUT handling | C | Airplane-mode test resumes the same player |
| 22 | Bots v0: 8 simulated players walking the node graph | C | `pnpm bots --players 8` fills a room |
| 23 | Map view: MapLibre, live dots, heading, reveal circles | D | FT1: dots within GPS error on 4 phones |
| 24 | Lobby UI + rules card + safety acknowledgement | D | Player cannot ready-up without acknowledging the card |
| 25 | FT1 field test and report | A | Report in `docs/playtests/ft1.md` with issues filed |

## Decisions needed before Week 3
Lock `balance.json`; approve restricted-zone and start-zone penalties; choose scoring/MVP formula; confirm Hider radar default.

## Added after Week-0 review (v0.2)
| # | Title | Label | Acceptance test |
|---|---|---|---|
| 26 | Implement CHANGE-001 in `@campus/shared` and `03-protocol.md` v0.2: SWAP_WEAPON, STATE weapon fields, HIT_RESULT.mode, FIRE claim.ai, balance schema v0.2 | C | Zod schemas + Vitest pass; Account D can import the types |
| 27 | Server: FIRE always accepted, hit needs a valid claim, AI-offline fallback (rules R-46, R-47) | C | Bot test: no-claim shot is a miss and spends ammo; offline claim resolves as manual |
| 28 | Client contract alignment: shared messages, balance.json import, Web Worker detector, reconnect backoff | D | Client talks to the ECHO00 room using `@campus/shared` types |
| 29 | Apply HUD reskin from `docs/design/` (tokens, theme CSS, components, gun, reticle states, muzzle flash) | D | Matches the design canvas; smooth on a mid-range phone; reduce-motion respected |
| 30 | Map: pilot-v0.geojson + schema draft; export script from the JIET planner data | B | C can load pilot map and compute `mapHash` |
| 31 | Remaining screens: lobby, briefing + rules-card ack, full map, warnings, pause, death, results, sidearm view | A | Boards in the design canvas + spec in `docs/design/` |
| 32 | Decide repo visibility and map data source (traced screenshots vs OpenStreetMap + survey) | owner | Decision logged in `docs/status/A.md` |
