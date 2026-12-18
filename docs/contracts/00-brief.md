# 00 - Project brief (v0.2)

**Working title:** Campus Hunt
**One line:** A phone-based AR-style hide-and-seek gunfight played on a real campus, running on free tiers.

## What players do
Run around campus. A live map shows zones and keypoints. Every 3 minutes the server reveals Hiders to Finders as fuzzy circles. Aim the phone camera at another player, tap FIRE; their phone shows the damage.

## Flagship mode
Hide and Seek: 4 Finders vs 8 Hiders (12 players), 3 min hide phase + 20 min hunt.
Other modes: Team Battle, Solo. Scopes: Classic (full campus) and Small Area (shrinking circle).

## Architecture in five lines
1. Client: Vite + Preact PWA (installable, no app store). Camera AI runs on the phone (MediaPipe).
2. Live game: Cloudflare Worker + one Durable Object per match, WebSocket.
3. Database: Supabase (match history, leaderboard).
4. Map: custom GeoJSON (zones, walls, nodes, edges) served as a static file.
5. Repo: one GitHub monorepo; contracts in `docs/contracts/` are the source of truth.

## Locked decisions
D1 Vite + TypeScript + Preact PWA. D2 MapLibre with own GeoJSON. D3 Durable Object per match with WebSocket Hibernation. D4 Supabase Postgres, anonymous join first. D5 MediaPipe person detector in a Web Worker. D6 JSON over WebSocket validated by Zod in `packages/shared`. D7 Server authoritative. D8 pnpm monorepo. D9 Cloudflare Pages for static hosting.

## Roles
A Designer and Producer (rules, balance, UX, issues). B Cartographer (map). C Backend (Worker, DO, Supabase, bots). D Client and AI (PWA, camera, detector).

## Decisions added in v0.2
- In-game HUD is landscape. Everyone carries a rifle and a sidearm with a one-button swap. Aiming is manual; the on-device AI only confirms a person is under the crosshair; FIRE always works; AI-offline fallback exists (rules R-46, R-47).
- Weapon art may look realistic; shot sounds must be synthetic (rules R-S4).
- Map: JIET campus, local-metre draft exists; Account B converts it to the schema GeoJSON.

## Current phase
Week 0 - Foundations. Goal: a phone on mobile data opens the PWA and an echo message round-trips to the Durable Object.

## Non-goals for v1
Face recognition, indoor play, app stores, voice chat, more than ~50 concurrent players, realistic gun skins.

## Success criteria for v1.0
Three full 12-player matches in a row without a crash; tap-to-damage under 400 ms median; detection 10+ fps on a mid-range Android; under 10% of legitimate shots rejected; $0 monthly cost.

## Glossary
PWA, Durable Object (one per match room), Reveal (fuzzy Hider circle), Cone (allowed aiming angle), LOS (line of sight), Context pack (files pasted at start of every agent session), Contract (versioned shared file).
