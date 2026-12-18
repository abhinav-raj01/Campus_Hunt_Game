#!/usr/bin/env bash
# Creates labels and issues from issues-week0-1.md. Run once from the repo root with gh logged in: bash docs/planning/create-issues.sh
set -e
REPO="abhinav-raj01/Campus_Hunt_Game"
gh label create "A" --repo $REPO --force >/dev/null 2>&1 || true
gh label create "B" --repo $REPO --force >/dev/null 2>&1 || true
gh label create "C" --repo $REPO --force >/dev/null 2>&1 || true
gh label create "D" --repo $REPO --force >/dev/null 2>&1 || true
gh label create "all" --repo $REPO --force >/dev/null 2>&1 || true
gh label create "owner" --repo $REPO --force >/dev/null 2>&1 || true
gh label create "week-0" --repo $REPO --force >/dev/null 2>&1 || true
gh label create "week-1" --repo $REPO --force >/dev/null 2>&1 || true
gh label create "v0.2" --repo $REPO --force >/dev/null 2>&1 || true
gh label create "CONTRACT-CHANGE" --repo $REPO --force >/dev/null 2>&1 || true
gh label create "blocked" --repo $REPO --force >/dev/null 2>&1 || true
gh label create "P0" --repo $REPO --force >/dev/null 2>&1 || true
gh label create "P1" --repo $REPO --force >/dev/null 2>&1 || true
gh label create "P2" --repo $REPO --force >/dev/null 2>&1 || true
gh label create "P3" --repo $REPO --force >/dev/null 2>&1 || true
gh issue create --repo $REPO --title "#1 Commit AGENTS.md, 00-brief.md, 01-game-rules.md v0.1, balance.json" --body "Acceptance test: Files on main; all agents confirm they read them" --label "A,week-0"
gh issue create --repo $REPO --title "#2 Create GitHub Project board and labels" --body "Acceptance test: Board exists with 5 columns and all labels" --label "A,week-0"
gh issue create --repo $REPO --title "#3 Move stray roadmap files into docs/roadmap/" --body "Acceptance test: Repo root contains only config, README, AGENTS.md and folders" --label "A,week-0"
gh issue create --repo $REPO --title "#4 Root monorepo setup: package.json, pnpm-workspace.yaml, tsconfig.base.json, ESLint/Prettier, CI skeleton" --body "Acceptance test: pnpm install and pnpm lint pass on a clean clone" --label "C,week-0"
gh issue create --repo $REPO --title "#5 packages/shared skeleton with Zod stubs: HELLO, JOIN_OK, ERROR, PING, PONG, ECHO and balance.json loader" --body "Acceptance test: Types import from @campus/shared in client and worker" --label "C,week-0"
gh issue create --repo $REPO --title "#6 Cloudflare Worker + MatchRoom Durable Object (SQLite, Hibernation) with echo room ECHO00" --body "Acceptance test: wscat/browser connects, HELLO -> JOIN_OK, PING -> PONG, ECHO round-trips" --label "C,week-0"
gh issue create --repo $REPO --title "#7 Write 03-protocol.md v0.1 (handshake, close codes, reconnect)" --body "Acceptance test: Matches the handshake agreed in the Account D message" --label "C,week-0"
gh issue create --repo $REPO --title "#8 Supabase project + first migration (profiles, maps, matches, match_players, match_events) + RLS" --body "Acceptance test: supabase db push succeeds; RLS on" --label "C,week-0"
gh issue create --repo $REPO --title "#9 Daily cron ping to Supabase" --body "Acceptance test: Cron runs; project stays active" --label "C,week-0"
gh issue create --repo $REPO --title "#10 Survey plan, survey sheet, tools (QGIS, geojson.io, GPX logger)" --body "Acceptance test: Sheet and plan committed to maps/survey/" --label "B,week-0"
gh issue create --repo $REPO --title "#11 Client skeleton: Vite + Preact PWA, manifest, service worker, permission wizard stub, WS echo page" --body "Acceptance test: Installable on a phone; echo works over mobile data" --label "D,week-0"
gh issue create --repo $REPO --title "#12 Cloudflare Pages project connected to repo" --body "Acceptance test: PWA reachable by HTTPS URL" --label "C,D,week-0"
gh issue create --repo $REPO --title "#13 Write 04-client-spec.md v0.1 (screens, sensors, detector claim v1)" --body "Acceptance test: Claim payload matches 01-game-rules.md section 4.2" --label "D,week-0"
gh issue create --repo $REPO --title "#14 Week-0 exit test" --body "Acceptance test: Phone on mobile data opens the PWA and echo round-trips" --label "all,week-0"
gh issue create --repo $REPO --title "#15 02-map-schema.json + 02-map-spec.md v1" --body "Acceptance test: Schema validates sample map; meta.origin, mapHash defined" --label "B,week-1"
gh issue create --repo $REPO --title "#16 Pilot map: 2 zones, 5 nodes, 3 walls" --body "Acceptance test: Passes validator; served at a fixed URL" --label "B,week-1"
gh issue create --repo $REPO --title "#17 validate-map CLI v0" --body "Acceptance test: Catches open polygons, duplicate ids, missing props" --label "B,week-1"
gh issue create --repo $REPO --title "#18 UI/UX design pack v1 (wireframes, colours, fonts, components)" --body "Acceptance test: Files in docs/design/; reviewed against rules card and safety lock" --label "A,week-1"
gh issue create --repo $REPO --title "#19 Rooms: create code, lobby, host settings, ready-up" --body "Acceptance test: 4 clients can create/join, host changes mode in LOBBY" --label "C,week-1"
gh issue create --repo $REPO --title "#20 POS relay, adaptive rate, phase machine, reveal alarms" --body "Acceptance test: Reveal circle arrives on Finders' phones at the scheduled time" --label "C,week-1"
gh issue create --repo $REPO --title "#21 Reconnect with token, AWAY/OUT handling" --body "Acceptance test: Airplane-mode test resumes the same player" --label "C,week-1"
gh issue create --repo $REPO --title "#22 Bots v0: 8 simulated players walking the node graph" --body "Acceptance test: pnpm bots --players 8 fills a room" --label "C,week-1"
gh issue create --repo $REPO --title "#23 Map view: MapLibre, live dots, heading, reveal circles" --body "Acceptance test: FT1: dots within GPS error on 4 phones" --label "D,week-1"
gh issue create --repo $REPO --title "#24 Lobby UI + rules card + safety acknowledgement" --body "Acceptance test: Player cannot ready-up without acknowledging the card" --label "D,week-1"
gh issue create --repo $REPO --title "#25 FT1 field test and report" --body "Acceptance test: Report in docs/playtests/ft1.md with issues filed" --label "A,week-1"
gh issue create --repo $REPO --title "#26 Implement CHANGE-001 in @campus/shared and 03-protocol.md v0.2: SWAP_WEAPON, STATE weapon fields, HIT_RESULT.mode, FIRE claim.ai, balance schema v0.2" --body "Acceptance test: Zod schemas + Vitest pass; Account D can import the types" --label "C,v0.2"
gh issue create --repo $REPO --title "#27 Server: FIRE always accepted, hit needs a valid claim, AI-offline fallback (rules R-46, R-47)" --body "Acceptance test: Bot test: no-claim shot is a miss and spends ammo; offline claim resolves as manual" --label "C,v0.2"
gh issue create --repo $REPO --title "#28 Client contract alignment: shared messages, balance.json import, Web Worker detector, reconnect backoff" --body "Acceptance test: Client talks to the ECHO00 room using @campus/shared types" --label "D,v0.2"
gh issue create --repo $REPO --title "#29 Apply HUD reskin from docs/design/ (tokens, theme CSS, components, gun, reticle states, muzzle flash)" --body "Acceptance test: Matches the design canvas; smooth on a mid-range phone; reduce-motion respected" --label "D,v0.2"
gh issue create --repo $REPO --title "#30 Map: pilot-v0.geojson + schema draft; export script from the JIET planner data" --body "Acceptance test: C can load pilot map and compute mapHash" --label "B,v0.2"
gh issue create --repo $REPO --title "#31 Remaining screens: lobby, briefing + rules-card ack, full map, warnings, pause, death, results, sidearm view" --body "Acceptance test: Boards in the design canvas + spec in docs/design/" --label "A,v0.2"
gh issue create --repo $REPO --title "#32 Decide repo visibility and map data source (traced screenshots vs OpenStreetMap + survey)" --body "Acceptance test: Decision logged in docs/status/A.md" --label "owner,v0.2"
