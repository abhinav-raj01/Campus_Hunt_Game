# Status - Account B
Updated: 2026-12-21

## Done
- **Pilot (merged to main):** `maps/pilot-v0.geojson` (OpenStreetMap node positions, synthetic zones and walls), `02-map-schema.json`, `02-map-spec.md`, `maps/validate` (`@campus/validate-map`, uses `computeMapHash` from `@campus/shared`).
- **campus-v1 draft (branch `feature/b-campus-v1`, commit e7f5183, not yet on main):** `maps/campus-v1.geojson`, 325 KB, `meta.status` = `draft-unverified`, `meta.source` = "traced from map screenshots, unverified". Sealed with `computeMapHash`.
  - 79 `safe` zones + 79 `solid` walls (one per building footprint), 11 `restricted` zones (NH-62, hospital, 2 bus yards, 2 parking lots with guessed extents, 2 gate buffers of 15 m, 3 owner-marked areas added 2026-12-24: north-west block, north-east open ground, south road loop), 1 `battle` (play area), 1 `start` (Cricket Ground), 6 `hide` (after the 2026-12-24 restricted areas).
  - Nodes: 4 `spawn`, 8 `hide_spot`, 12 `loot` (at least 45 m apart, 3 near the start zone), 5 `landmark` (Engineering Block, Central Library, Cricket Ground, West Crossing, Canteen), 59 `junction`. 101 `path` edges, connected.
  - Scopes: `classic`, `small_core` (Academic core, 90 m), `small_west` (West quad, 90 m).
- **Nodes out of buildings (owner rule):** Central Library (40, moved 17 m), Canteen (83, 3.8 m), Near Bus Parking (89, 15.2 m) moved to the nearest walkable point outside buildings and restricted zones; original position kept in `properties.origLngLat`. West Crossing (64) also moved out of its gate buffer. Library and Canteen are `landmark` nodes, not loot or hide.
- **Dropped (inside restricted zones):** planner nodes 3 SETG Parking, 26 East Parking, 30, 45 Stadium Parking, 46, 52, 65 Near West Crossing, 90 Bus Parking, 93 South-East Crossing. One bypass edge (64 to 53, 45.8 m) keeps the graph connected. South-East Crossing therefore has no node.
- **Validator** (13 tests pass): errors for a node inside a building footprint or restricted zone (names the node id), a hide_spot inside the start zone, bad rings, duplicate ids, bad hash. Warnings: `meta.status` draft, zone overlaps, disconnected graph, edges crossing restricted zones or solid walls, missing game points for `campus*` maps.
- **Planner page** (Artifact) has a Plan tab and a map overlay of the proposal. List: `maps/PROPOSAL-campus-v1.md`.

## Waiting on the owner
1. **Approve or change the proposal** in `maps/PROPOSAL-campus-v1.md` (45 numbered items: start zone, spawns, hide zones and spots, loot, landmarks, scopes, added restricted zones).
2. Make the repo **private** before `campus-v1.geojson` and `maps/source/` are pushed (decision #32: option B).
3. Decisions listed at the end of the proposal file (gate buffers on through routes, guessed parking extents, `road` and `choke` edges, 8 edges crossing buildings, start zone location).

## Next (in order)
1. After approval: apply changes to `maps/tools/design_campus_v1.py`, rebuild (steps in `maps/README.md`), reseal, push branch, open PR.
2. Add `choke` nodes at vehicle crossings and `road` edges once the owner marks them.
3. Replace layer by layer with OpenStreetMap-anchored data plus the owner's GPS walk (Weeks 2 to 8); full replacement before beta (Week 10). Golden GPS walk plan.
4. Move the planner page to `maps/tools/jiet-planner.html` and extend its editor to zones, walls and node roles.
5. Full wall layer before Week 3 (draft layer exists; needs survey for accuracy).

## Handoff notes
- This session cannot push to GitHub (no linked account). Deliver patches; the owner applies them with `git am`. Patches: `feature-b-map-v0.patch` (merged) and `feature-b-campus-v1.patch`.
- Rebuild chain: `design_campus_v1.py` (needs shapely) then `export-geojson.mjs` then `pnpm --filter @campus/validate-map seal`.
- Accuracy is about 8 m; nothing is surveyed.

## Questions for other accounts
- C: add `junction` to `NodeKind` in `map.ts`; `METERS_PER_DEG_LAT` is 111,320 but 110,790 at this latitude (spec section 7). `campus-v1` is draft; load `pilot-v0` for tests.
- A: confirm the zone overlap priority (restricted, safe, start, hide, battle) in rules section 6.
