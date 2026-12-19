# Status - Account B
Updated: 2026-12-19

## Done
- Issue #30 / #15 / #16 / #17 (v0): `maps/pilot-v0.geojson` (2 zones, 5 landmark nodes, 3 walls, full meta, sealed hash), `docs/contracts/02-map-schema.json`, `docs/contracts/02-map-spec.md` (v1.0 draft), `maps/validate` (`@campus/validate-map`: schema + cross-checks + hash seal, imports `computeMapHash`; 7 tests pass), `maps/tools/build-pilot.mjs`.
- Pilot uses only OpenStreetMap node positions (Mess, Bus Parking verified against OSM; Canteen is a way centroid). Zone and wall shapes are synthetic test geometry, labelled as such. Walls are one solid, one glass, one fence so C can test shot pass-through (briefing asked for 3 solid).
- Verified: C's `flattenCampusMap`, `findZoneTypeAt`, `crossesSolidWall` read the pilot; hash recomputed independently in Python matches.

## Update 2026-12-20
- `maps/campus-v1.geojson` (draft-unverified, 325 KB): 79 building `safe` zones + `solid` walls, restricted zones (NH-62, hospital, 2 bus yards, 2 parking lots with guessed extents, 2 gate buffers), start zone (Cricket Ground), 7 hide zones, 4 spawns, 8 hide spots, 12 loot, 5 landmarks, scopes `classic`, `small_core`, `small_west`, walking graph (88 nodes, 101 edges, connected). `meta.source` = "traced from map screenshots, unverified"; `meta.status` = "draft-unverified".
- Moved to the outside edge (old position in `origLngLat`): Central Library (40), Canteen (83), Near Bus Parking (89), West Crossing (64). Dropped (inside restricted zones): planner nodes 3, 26, 30, 45, 46, 52, 65, 90, 93.
- Validator: node inside a building footprint or restricted zone is an error (names the node); draft warning; zone overlap, graph, edge-crossing and completeness warnings. 13 tests pass.
- Planner page updated with a Plan tab and map overlay of the proposal. List: `maps/PROPOSAL-campus-v1.md`.
- Waiting on owner: approval of the proposal (start zone, hide, loot, scopes) and the open decisions at the end of the proposal file.

## Next
- #32 decision (repo visibility and data source) unblocks the real map: planner data to `campus-v1` conversion (export script), then game layers, walls, validator extensions, golden GPS walk.

## Blocked
- Real campus geometry is held back (not committed) until #32 is decided: the traced data came from Google/Apple screenshots.

## Answers to the briefing questions
1. Local-metre fields: dropped from the game GeoJSON; kept in the planner data.
2. Walls: the planner has building rings but no `walls` LineStrings with kinds; a script is needed.
3. Node accuracy: nobody has surveyed. 15 keypoints come from Apple icon positions traced from screenshots, 5 from OpenStreetMap (Mess, Canteen, Volleyball Court, Bus Parking, Central Library), 3 from Google labels. None is verified better than 5 m; a golden GPS walk is needed.
- Nodes 40 (Central Library), 83 (Canteen), 89 (Near Bus Parking) lie inside building footprints: proposal is to move them to the entrance or outside edge.

## Questions for other accounts
- C: add `junction` to `NodeKind`; `METERS_PER_DEG_LAT` note (spec section 7). Pilot is ready to plug into `apps/worker/src/mapLoader.ts` (id `pilot-v0`).
- A: confirm zone overlap priority in rules section 6; confirm mixed wall kinds in pilot are fine.
