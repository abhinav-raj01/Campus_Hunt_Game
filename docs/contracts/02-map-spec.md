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
| `attribution` | Required text. Must credit OpenStreetMap contributors (ODbL 1.0) when OSM data is used, and say what is survey/synthetic. |
| `hash` | 64 lowercase hex. `computeMapHash()` from `@campus/shared`: drop `meta.hash`, sort object keys recursively (arrays keep order), `JSON.stringify` without whitespace, UTF-8, SHA-256. Run `pnpm --filter @campus/validate-map seal` after every edit. |

## 3. Layers
| layer | geometry | required properties |
|---|---|---|
| zones | Polygon | `id` `z_*`, `type` (`start` `hide` `battle` `safe` `restricted`), `name`, `rules` (`{}` in v1.0; numbers live in `balance.json`) |
| walls | LineString | `id` `w_*`, `kind` (`solid` `glass` `fence`), `note` |
| nodes | Point | `id` `n_*`, `kind` (`spawn` `hide_spot` `loot` `landmark` `objective` `choke` `junction`), `name`, `tags[]` |
| edges | LineString | `id` `e_*`, `from`, `to` (node ids), `kind` (`path` `stairs` `road`), `weight` (metres, > 0) |
| scopes | Polygon | `id`, `name`, `center` `[lng, lat]`, `startRadiusM` |

Ids are unique across the whole file.

## 4. Semantics (as implemented in `findZoneTypeAt` and `crossesSolidWall`)
- **Overlapping zones:** the highest priority type at a point wins: `restricted` > `safe` > `start` > `hide` > `battle`. A point in no zone is out of bounds (R-61).
- **Safe zones** are drawn inside `battle`. Every building footprint is a `safe` zone plus `solid` walls on its edges.
- **Restricted:** public roads, NH-62, bus yards, all parking, and a 15 m buffer around West Crossing and South-East Crossing. Internal roads stay playable; vehicle crossings are `choke` nodes.
- **Walls:** only `solid` blocks shots; `glass` and `fence` block walking only. The server tests the straight line shooter to target.
- **Nodes:** `loot` at least `items.lootMinSpacingM` apart (validator warning). Non-junction nodes should not sit inside restricted zones. Nodes must not sit inside a building footprint: put them at the entrance or outside edge.
- **Edges:** the geometry starts and ends within 2 m of its nodes; `weight` is the walking length. Stairs are `stairs`; vehicle roads are `road`.
- **Scopes:** `classic` covers the play area; `small_*` ids are Small Area arenas with a shrinking circle of initial radius `startRadiusM` around `center`.

## 5. Validator checks
Schema; unique ids; closed, oriented, non-self-crossing rings; 6-decimal precision; exact bbox; edge endpoints exist and match geometry; loot spacing; nodes inside a playable zone; file size; hash. Errors fail the CLI (exit 1); warnings do not.

## 6. Provenance rule
Committed maps may use only OpenStreetMap data (ODbL), our own GPS survey, or clearly marked synthetic geometry. Google or Apple imagery or data MUST NOT be a source of committed files (issue #32 decides repo visibility and data source).

## 7. Open points
- C: add `junction` to `NodeKind` in `map.ts`; `weight` is required here (C defaults to 1).
- C: `METERS_PER_DEG_LAT = 111_320` is the equatorial value. At 26.15 N one degree of latitude is 110,790 m, so local y is 0.48% too long. Harmless for LOS, but keep every tool on `toLocalMeters`.
- A: overlap priority is defined only in code; please confirm it in `01-game-rules.md` section 6.

## Changelog
- v1.0-draft (Dec 2026): first draft with `pilot-v0.geojson`.
