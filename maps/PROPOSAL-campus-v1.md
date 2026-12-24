# campus-v1 proposal (draft, for owner approval)

Local metres E/N from the map origin (lat 26.149342, lng 73.045585). Planner node numbers are the numbers shown on the planner map. Every position is traced and unverified (about 8 m).

## Start zone

1. `z_start_01` start, Cricket Ground start area, about 8247 m², centre E159 N-132

## Finder spawns

2. `n_spawn_01` spawn, Finder spawn 1, planner node 57, near Engineering Block
3. `n_spawn_02` spawn, Finder spawn 2, planner node 60, near Cricket Ground
4. `n_spawn_03` spawn, Finder spawn 3, planner node 61, near Stadium Parking
5. `n_spawn_04` spawn, Finder spawn 4, planner node 75

## Hide zones

6. `z_hide_setg_garden` hide, SETG Garden, about 3516 m², centre E-149 N190
7. `z_hide_umax_garden` hide, Umax Garden, about 2557 m², centre E-115 N-235
8. `z_hide_cover_01` hide, Hide area 1, about 2082 m², centre E87 N14
9. `z_hide_cover_02` hide, Hide area 2, about 3537 m², centre E-66 N47
10. `z_hide_cover_03` hide, Hide area 3, about 2500 m², centre E216 N-26
11. `z_hide_cover_04` hide, Hide area 4, about 2620 m², centre E87 N-135
12. `z_hide_cover_05` hide, Hide area 5, about 2783 m², centre E-159 N-149

## Hide spots

13. `n_hide_01` hide_spot, Hide spot 01, planner node 17
14. `n_hide_02` hide_spot, Hide spot 02, planner node 20, near Girls Hostel 3
15. `n_hide_03` hide_spot, Hide spot 03, planner node 29
16. `n_hide_04` hide_spot, Hide spot 04, planner node 35, near Central Library
17. `n_hide_05` hide_spot, Hide spot 05, planner node 41, near Central Library
18. `n_hide_06` hide_spot, Hide spot 06, planner node 56, near Study Library
19. `n_hide_07` hide_spot, Hide spot 07, planner node 63, near West Crossing
20. `n_hide_08` hide_spot, Hide spot 08, planner node 73, near JIET Mess

## Loot

21. `n_loot_01` loot, Loot 01, planner node 1
22. `n_loot_02` loot, Loot 02, planner node 10, near Management School (Girls)
23. `n_loot_03` loot, Loot 03, planner node 22, near Girls Hostel 3
24. `n_loot_04` loot, Loot 04, planner node 23
25. `n_loot_05` loot, Loot 05, planner node 32, near Boys Hostel
26. `n_loot_06` loot, Loot 06, planner node 44, near Stadium Parking
27. `n_loot_07` loot, Loot 07, planner node 47, near Jambeshawar Tea Stall
28. `n_loot_08` loot, Loot 08, planner node 62, near West Crossing
29. `n_loot_09` loot, Loot 09, planner node 69, near Volleyball Court
30. `n_loot_10` loot, Loot 10, planner node 86, near JIET Canteen
31. `n_loot_11` loot, Loot 11, planner node 88, near South-East Crossing
32. `n_loot_12` loot, Loot 12, planner node 96

## Landmarks

33. `n_landmark_central_library` landmark, Central Library, moved from node 40 to the outside edge
34. `n_landmark_engineering_block` landmark, Engineering Block, planner node 49
35. `n_landmark_cricket_ground` landmark, Cricket Ground, planner node 59
36. `n_landmark_west_crossing` landmark, West Crossing, moved from node 64 to the outside edge
37. `n_landmark_canteen` landmark, JIET Canteen, moved from node 83 to the outside edge

## Small-Area scopes

38. `small_core` scope, Academic core, radius 90 m, centre E137 N-90
39. `small_west` scope, West quad, radius 90 m, centre E-137 N106

## Added restricted zones

40. `z_restricted_bus_yard_n` restricted, Bus Yard north and SETG Parking, centre E-23 N216
41. `z_restricted_bus_yard_se` restricted, Bus Yard south-east and Bus Parking, centre E301 N-202
42. `z_restricted_parking_east` restricted, East Parking (approximate extent), centre E230 N25
43. `z_restricted_parking_stadium` restricted, Stadium Parking (approximate extent), centre E258 N-72
44. `z_restricted_gate_west` restricted, West Crossing gate buffer 15 m, centre E-116 N-156
45. `z_restricted_gate_se` restricted, South-East Crossing gate buffer 15 m, centre E237 N-240

## Needs your decision

- The 15 m gate buffers sit on through routes. West Crossing is the only link to the Tea Stall / Umax Garden area, so the graph keeps one bypass edge through the buffer (`e_055`; `e_096` also crosses the South-East buffer). Walking through it triggers the restricted warning and then damage.
- East Parking and Stadium Parking extents are guesses (30 m by 18 m boxes around the keypoints).
- No edge is marked `road` (the briefing maps road, link and open to `path`); vehicle roads and `choke` crossings need your input.
- Eight traced paths cut through building footprints (validator warnings); they need the GPS walk.
- The Cricket Ground is east of the campus middle; say if you want the start zone elsewhere.

## Revision 2026-12-24 (owner-marked restricted areas)

The owner marked three more restricted areas on the Plan tab (the NH-62 strip was already restricted). They are hand-fitted from a screenshot (about 3 m error) and will be replaced by surveyed outlines. This revision **supersedes items 1 to 39 above** where they differ; the lists below are the current state of `campus-v1.geojson`.

46. `z_restricted_owner_nw` restricted, north-west block (owner-marked), about 54,000 m2
47. `z_restricted_owner_north` restricted, north-east open ground (owner-marked), about 47,000 m2
48. `z_restricted_owner_south` restricted, south road loop covering the old L8 to L12 area (owner-marked), about 123,000 m2

Effects: old loot 08 to 12 and the West Crossing landmark were inside the south area and are gone; loot was re-picked (still 12, at least 45 m apart). Hide zones are now 6 (Umax Garden dropped). The graph shrank to 67 nodes and 70 edges and is still connected. Landmarks are 4: Central Library, Engineering Block, Cricket Ground, Canteen. Spawn 4, hide spots 8.

Current game points (local metres, E/N from campus origin):

- **spawn**: Finder spawn 1 (E141 N-126); Finder spawn 2 (E198 N-116); Finder spawn 3 (E224 N-113); Finder spawn 4 (E233 N-146)
- **hide_spot**: Hide spot 01 (E-35 N68); Hide spot 02 (E-63 N49); Hide spot 03 (E95 N10); Hide spot 04 (E212 N-26); Hide spot 05 (E222 N-52); Hide spot 06 (E96 N-133); Hide spot 07 (E-161 N-146); Hide spot 08 (E73 N-138)
- **loot**: Loot 01 (E-228 N232); Loot 02 (E-203 N132); Loot 03 (E-128 N117); Loot 04 (E-45 N109); Loot 05 (E-127 N30); Loot 06 (E168 N27); Loot 07 (E61 N-7); Loot 08 (E-32 N-45); Loot 09 (E-138 N-87); Loot 10 (E220 N-81); Loot 11 (E-12 N-131); Loot 12 (E246 N-214)
- **landmark**: Central Library (E202 N-34); Engineering Block (E139 N-111); Cricket Ground (E161 N-136); JIET Canteen (E197 N-198)
- **hide zones**: SETG Garden; Hide area 1; Hide area 2; Hide area 3; Hide area 4; Hide area 5

Still needs the owner: the 15 m gate buffers, the guessed parking extents, `road`/`choke` crossings, the eight paths that cut through buildings, and the start zone.
