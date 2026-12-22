# 02 - Map specification (v1.0 DRAFT)

Owner: Account B. Consumers: A, C, D. Machine-readable schema: `02-map-schema.json`. Validator: `maps/validate` (`pnpm validate-map`). Server types: `packages/shared/src/map.ts`.

## 1. File
- One GeoJSON `FeatureCollection` per map, in `maps/<meta.id>.geojson`, UTF-8, under 500 KB. Served as a static file; `JOIN_OK.mapHash` equals `meta.hash`.
- Coordinates are WGS84 `[lng, lat]` (GeoJSON order), at most 6 decimals. Polygons: closed rings, exterior counter-clockwise, holes clockwise, no self-crossing.
- `meta` is a top-level member next to `features` (foreign member, as `STUB_MAP` does).
- Every feature has `properties.layer` in `zones | walls | nodes | edges | scopes`. Unknown properties are rejected.

## 2. meta
| Field | Rule |
|---|---|
| `id` | `a-z0-9_-`, e.g. `campus-v1`, `pilot-v0`. This is `RoomConfig.mapId`. |
| `version` | semver. Bump minor for added content, major if ids or meaning change. |
| `origin` | `{lat, lng}` reference point; all server local-metre maths use it (`toLocalMeters`). |
| `bbox` | `[minLng, minLat, maxLng, maxLat]` of every coordinate in the file (exact). |
| `status` | Optional. `draft-unverified`, `draft-partial` or `release`. The validator warns while it starts with `draft`. |
| `source` | Optional. Honest one-line description of where the geometry came from. |
| `attribution` | Required text. Must credit OpenStreetMap contributors (ODbL 1.0) when OSM data is used, and say what is survey/synthetic. |
| `hash` | 64 lowercase hex. `computeMapHash()` from `@campus/shared`: drop `meta.hash`, sort object keys recursively (arrays keep order), `JSON.stringify` without whitespace, UTF-8, SHA-256. Run `pnpm --filter @campus/validate-map seal` after every edit. |

## 3. Layers
| layer | geometry | required properties |
|---|---|---|
| zones | Polygon | `id` `z_*`, `type` (`start` `hide` `battle` `safe` `restricted`), `name`, `rules` (`{}` in v1.0; numbers live in `balance.json`) |
| walls | LineString | `id` `w_*`, `kind` (`solid` `glass` `fence`), `note` |
| nodes | Point | `id` `n_*`, `kind` (`spawn` `hide_spot` `loot` `landmark` `objective` `choke` `junction`), `name`, `tags[]`; optional `origLngLat` (original position of a node that was moved) |
| edges | LineString | `id` `e_*`, `from`, `to` (node ids), `kind` (`path` `stairs` `road`), `weight` (metres, > 0) |
| scopes | Polygon | `id`, `name`, `center` `[lng, lat]`, `startRadiusM` |

Ids are unique across the whole file.

## 4. Semantics (as implemented in `findZoneTypeAt` and `crossesSolidWall`)
- **Overlapping zones:** the highest priority type at a point wins: `restricted` > `safe` > `start` > `hide` > `battle`. A point in no zone is out of bounds (R-61).
- **Safe zones** are drawn inside `battle`. Every building footprint is a `safe` zone plus `solid` walls on its edges.
- **Restricted:** public roads, NH-62, bus yards, all parking, and a 15 m buffer around West Crossing and South-East Crossing. Internal roads stay playable; vehicle crossings are `choke` nodes.
- **Walls:** only `solid` blocks shots; `glass` and `fence` block walking only. The server tests the straight line shooter to target.
- **Nodes:** no node of any kind may lie inside a `safe` zone (building footprint) or a `restricted` zone; the validator fails with the node id. Move such nodes to the entrance or outside edge and keep the old position in `origLngLat`. `loot` at least `items.lootMinSpacingM` apart (warning). A `hide_spot` may not lie inside the `start` zone (error).
- **Edges:** the geometry starts and ends within 2 m of its nodes; `weight` is the walking length. Stairs are `stairs`; vehicle roads are `road`.
- **Scopes:** `classic` covers the play area; `small_*` ids are Small Area arenas with a shrinking circle of initial radius `startRadiusM` around `center`.

## 5. Validator checks
Errors (exit 1): schema; unique ids; closed, oriented, non-self-crossing rings; 6-decimal precision; exact bbox; edge endpoints exist and match geometry; nodes inside a building footprint or restricted zone; hide_spot inside the start zone; file size; hash.

Warnings: `meta.status` is a draft; loot spacing; start or hide zone overlapping a safe or restricted zone; walking graph not connected; walking edge crossing a restricted zone or a solid wall; for ids starting with `campus`, fewer than 4 spawns, 3 hide zones, 8 hide spots, 10 to 14 loot nodes or 3 to 5 landmarks, and spawn, hide_spot or loot outside the zone it belongs to.

## 6. Provenance rule
A released map (`meta.status` `release`) may use only OpenStreetMap data (ODbL 1.0), our own GPS survey, or clearly marked synthetic geometry. A draft map may use hand-traced data if `meta.status` starts with `draft` and `meta.source` says so honestly; the owner keeps the repo private while such data is in it. Drafts are replaced layer by layer during Weeks 2 to 8 and fully before any beta (Week 10).

## 7. Open points
- C: add `junction` to `NodeKind` in `map.ts`; `weight` is required here (C defaults to 1).
- C: `METERS_PER_DEG_LAT = 111_320` is the equatorial value. At 26.15 N one degree of latitude is 110,790 m, so local y is 0.48% too long. Harmless for LOS, but keep every tool on `toLocalMeters`.
- A: overlap priority is defined only in code; please confirm it in `01-game-rules.md` section 6.

## Changelog
- v1.0-draft (Dec 2026): first draft with `pilot-v0.geojson`.
- v1.0-draft.2 (Dec 2026): `meta.status`, `meta.source`, `origLngLat`; node-in-building and node-in-restricted errors; `campus-v1.geojson` draft.
