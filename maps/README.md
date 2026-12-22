# maps

| File | What |
|---|---|
| `pilot-v0.geojson` | Small test map (OpenStreetMap points, synthetic shapes). Safe to publish. |
| `campus-v1.geojson` | Full campus map, **draft-unverified**: traced from map screenshots. Keep the repo private while it is here. |
| `source/campus-traced.json` | Hand-traced planner data (local metres). Input of the design step. |
| `source/campus-v1-layers.json` | Output of the design step: all layers in local metres. |
| `tools/design_campus_v1.py` | Design step (shapely): drops or moves bad nodes, builds zones, walls, start, hide, loot, scopes. |
| `tools/export-geojson.mjs` | Local metres to WGS84 GeoJSON. |
| `validate/` | `@campus/validate-map`: validator, hash sealer, tests. |
| `PROPOSAL-campus-v1.md` | Numbered list of the proposed game points, for owner approval. |

Rebuild:

```
python3 -I maps/tools/design_campus_v1.py .      # needs shapely
npx prettier --write maps/source
node maps/tools/export-geojson.mjs
pnpm --filter @campus/validate-map seal          # writes meta.hash
pnpm validate-map && pnpm --filter @campus/validate-map test
```
