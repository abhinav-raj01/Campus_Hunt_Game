# AGENTS.md - Rules for every agent working on Campus Hunt

Read this file at the start of every session. If anything here conflicts with a contract in `docs/contracts/`, the contract wins; if a contract is unclear, stop and open an issue.

## 1. The game in one paragraph
Campus Hunt is a phone-based (PWA) hide-and-seek gunfight on a real campus. Players run around, a live map shows zones and keypoints, the server reveals Hiders to Finders every 3 minutes, and players aim their phone camera at each other and tap FIRE. On-device AI confirms a person is in the crosshair; the server decides every hit. Target cost: $0/month (free tiers only).

## 2. Roles and ownership (one owner per folder)
| Account | Role | Owns (may edit) | Never edits |
|---|---|---|---|
| **A** | Designer and Producer | `AGENTS.md`, `docs/**` (except contracts owned by others), `packages/shared/balance.json`, issue board, UI/UX design files in `docs/design/` | any code folder |
| **B** | Cartographer | `maps/**`, `apps/map-editor/**`, `docs/contracts/02-map-schema.json`, `docs/contracts/02-map-spec.md` | game rules, server, client |
| **C** | Backend engineer | `apps/worker/**`, `supabase/**`, `bots/**`, `packages/shared/**` (except `balance.json`), `docs/contracts/03-protocol.md`, **root files** (`package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `.github/**`) | UI, maps |
| **D** | Client and AI engineer | `apps/client/**`, `docs/contracts/04-client-spec.md` | server, maps, rules |

UI/UX designers deliver files to Account A, who places them in `docs/design/`. Account D implements designs in `apps/client`.

## 3. Golden rules
1. **Contract first, code second.** Needs from another account are written as a CONTRACT-CHANGE issue, not silent assumptions.
2. **Server is authoritative.** Clients send claims; the Durable Object decides HP, ammo, items, phases, hits.
3. **Never send exact enemy positions to a client.** Only reveal circles (see rules R-30 to R-34). Teammates are exact.
4. **Safety rules are non-negotiable** (rules section 11). Never remove or weaken the safety lock, restricted zones or host pause.
5. **Free tier limits:** Cloudflare Workers Free (10 ms CPU per request, 100k requests/day), Durable Objects with SQLite storage, Supabase Free (500 MB). Keep messages small and code light.
6. **Privacy:** camera frames never leave the phone; exact GPS tracks are never stored; only event summaries go to the database.
7. **TypeScript strict**, Zod validation for every message at the boundary, no `any` without a comment.
8. **No secrets in git.** Use Worker secrets and GitHub Actions secrets. The repo is public.
9. **Output complete files with paths.** No "..." placeholders. A TODO needs an issue number.
10. **Numbers live in `packages/shared/balance.json`.** Do not hard-code damage, timers or ranges.

## 4. Conventions
- Units: meters, seconds, degrees. Coordinates WGS84 (`lat`, `lng`), 6 decimals. Heading: 0-360, clockwise from true north.
- Time: server timestamps are epoch milliseconds (`serverTs`). Clients sync an offset with PING/PONG.
- JSON fields: camelCase. Message type field `t` in SCREAMING_SNAKE (`HELLO`, `FIRE`).
- IDs: players are UUID strings; zones, nodes, walls use readable ids (`z_hide_01`, `n_loot_03`, `w_lab_01`).
- Tools: Node 22 or 24 LTS (version pinned in .nvmrc by Account C), pnpm workspaces, Vite + Preact (client), Vitest, Prettier + ESLint defaults.
- Protocol version: `pv` in HELLO. Bump on breaking changes.

## 5. Contracts (the shared brain)
| File | Owner | Used by |
|---|---|---|
| `docs/contracts/00-brief.md` | A | everyone |
| `docs/contracts/01-game-rules.md` | A | B, C, D |
| `docs/contracts/02-map-schema.json` + `02-map-spec.md` | B | A, C, D |
| `docs/contracts/03-protocol.md` + `packages/shared` | C | A, D |
| `docs/contracts/04-client-spec.md` | D | A, C |

Change process: open an issue labelled `CONTRACT-CHANGE`; Account A approves; the owner edits the file and bumps its version and changelog; everyone re-reads it before their next task.

## 6. Git workflow
- Branches: `feature/<account>-<topic>` (example `feature/c-ws-handshake`).
- Commit format: `type(scope): message [A|B|C|D]` (types: feat, fix, docs, test, chore).
- Pull request into `main`; CI must be green; the project owner merges. Never force-push `main`.
- Only edit folders you own. If you need a change elsewhere, open an issue.

## 7. Session hygiene
- Start every session with the **context pack**: `00-brief.md`, the contracts you use, the issue text, and the file tree.
- End every session by updating `docs/status/<A|B|C|D>.md`: done, next, blocked, questions.
- One task per session; commit after each task.

## 8. Definition of done
Code compiles; tests pass; contract docs updated if behaviour changed; acceptance test in the issue demonstrated; no secrets; status file updated.

## 9. When blocked
Label the issue `blocked`, write the blocker in your status file, and move to the next unblocked task.
