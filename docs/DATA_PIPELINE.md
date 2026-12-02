# DATA_PIPELINE — from OpenStreetMap to a playable district

One command builds one arrondissement: `npm run district -- 08` (any of `01`–`20`; the bonus Concorde route is `08b`). Everything after the download is a pure function of
the cached OSM responses, so `npm run district -- 08 --offline` reproduces **byte-identical** files (the command prints a
SHA-256 of the output; the test suite checks this on a synthetic district).

## 1. The recipe (the only hand-written input)

`tools/recipes/<NN>.json`: a route plus the landmark list. Waypoints can be **named street crossings** (robust, accent- and
case-insensitive) or plain coordinates:

```jsonc
{
  "id": "01-louvre-palais-royal",
  "arrondissement": 1,
  "names": { "en": "Louvre & Palais-Royal", "fr": "Louvre et Palais-Royal" },
  "bbox": { "south": 48.853, "west": 2.3225, "north": 48.872, "east": 2.3505 },   // street data area; origin defaults to its centre
  "mode": "loop",
  "waypoints": [
    { "street": "Quai François Mitterrand", "near": { "lat": 48.8602, "lon": 2.3330 } },   // node on a named street nearest to `near`
    { "streets": ["Rue Saint-Honoré", "Rue du Louvre"] },                                  // where two named streets cross
    { "lat": 48.87261, "lon": 2.29871 }                                                    // or the nearest road node within 80 m
  ],
  "landmarks": [ { "id": "louvre_pyramid", "model": "landmarks/louvre_pyramid.glb", "lat": 48.86094, "lon": 2.33583,
                   "size": [36, 36, 22], "rotY": -1.26, "keepBuilding": true } ],
  "gameplay": { "halfWidth": [6.5, 10.5], "minRadiusM": 9, "sigmaM": 8 }   // optional tuning
}
```

Landmark options: `keepBuilding` (an add-on in open ground such as a pyramid in a courtyard, a column on a square or a tower:
no OSM building is swallowed by the slot), `fit: "footprint"` (the model's long axis is its depth: centre and axis come from the
OSM building outline and `rotY` only picks the front), `onRoute` (the model carries a bridge deck: it stands at the road's height).

**Choosing a route.** Two ways:

```bash
npx tsx tools/osm/fetch-areas.ts 9        # download (once) the street network around an area listed in tools/recipes/areas.json
npx tsx tools/osm/suggest.ts 9 8000       # search real loops: 1.3–2.3 km, named streets, few sharp corners, passing the area's anchor
                                          # (deterministic; prints the three best and writes tools/recipes/drafts/09-*.json)
npx tsx tools/osm/explore.ts route tools/recipes/NN.json    # route a recipe and print the streets it uses
npx tsx tools/osm/explore.ts streets <south,west,north,east> "<name regex>"   # list named streets with positions
```

The 18 routes added in Phase 4 were chosen by `suggest.ts` (score = share of primary/secondary/tertiary roads, few corners over 55°,
no hairpins, no tunnels, near the anchor landmark) and then picked by hand. The first waypoint becomes the start/finish line
(`s = 0`); the suggester puts it mid-way along the longest straight so the 8-car grid fits.

## 2. Stages

| # | Stage | Module | What happens |
|---|---|---|---|
| 1 | Fetch streets | `overpass.ts` | One Overpass query for every drivable/pedestrian way around the waypoints. Cached in `data/raw/<id>/` with a manifest (query hash, SHA-256, **OSM data timestamp**, server). Retries with backoff across three public mirrors (the main one is often "at capacity"). |
| 2 | Route | `graph.ts`, `route.ts` | Undirected graph of drivable ways (one-way tags ignored), A\* between waypoints, back-tracking removed. |
| 3 | Smooth | `smooth.ts`, `route.ts` | 1 m resampling, Gaussian smoothing along arc length until the tightest corner is drivable, widths from OSM `width`/`lanes` (clamped to a **gameplay** 6.5–10.5 m half-width), cobbles from `surface=*`. The planner then **measures the real spline** and narrows the corridor wherever it bends tighter than the polyline suggested, so the planner and the validator agree. |
| 4 | Fetch corridor | `overpass.ts` | Buildings, parks/water, street furniture in the route's bounding box + 360 m (rounded outwards to a 0.001° grid so the cache survives tiny route edits). |
| 5 | Buildings | `rings.ts`, `buildings.ts` | Each building stands on the lowest ground under its footprint (walls reach 0.8 m lower, so a slope never shows a gap). Closed ways and multipolygon relations (courtyards become holes). Height from `height`, else `building:levels`, else 5–7 floors (seeded). Footprints are **clipped against the playable corridor** (road + barriers + 0.8 m), so nothing intrudes into the race. Walls (UVs for the facade tile), mansard roofs for Haussmann-like masses (levels ≥ 5, 60–1800 m², no courtyard) or flat roofs. Landmark footprints are left to their slot. |
| 6 | Ground | `ground.ts`, `world.ts` | Other streets as strips that follow the terrain (width from tags), parks and plazas cut along the terrain lattice so they drape over hills, clipped to a box around the route. **Water** is one flat sheet per polygon (a low percentile of the ground under it) in its own chunk mesh kind (`water`), drawn by the client as one animated mesh. |
| 7 | Props | `props.ts` | Trees, lamps, Morris columns, Métro entrances, fountains from OSM nodes, kept only outside the barriers and near the route, nearest first. |
| 7b | Elevation | `elevation.ts`, `terrain.ts` | IGN RGE ALTI heights at every route control point and on a 20 m lattice around the route (GET batches of ≤ 300 points, cached in `data/raw/<id>/elevation_*.json`, Copernicus GLO-90 via Open-Meteo as fallback). **Road profile:** bridge stretches (`bridge=*`) are straightened between their ends (the DEM there is the river), noise is smoothed along arc length (σ = 12 m), the grade is capped at 18 %. **Terrain:** the lattice is pulled to the road's own height beside the road (flat across the road + 1.5 m, easing out over 26 m) so the road sits on solid ground; bridges are left alone. Heights are metres above the district base (`track.origin.elevM` = sea level of y = 0). |
| 8 | Gameplay | `district.ts` | Barriers at half-width + 1.2 m (both sides, 3 m polyline spacing), checkpoints, 6 nitro pickups, 8-slot grid, landmarks. |
| 9 | Validate | `district.ts` | **Errors:** length outside 900–2600 m; corner radius too tight for the local corridor width; route within overlapping distance of itself; world data > 6 MB; `track.json` > 400 KB. **Warnings:** length outside 1100–2200 m; radius < 9 m; start grid not straight; few buildings; landmark not found in OSM. |
| 10 | Emit | `world.ts`, `build-district.ts` | `data/derived/<id>/`: `track.json`, `world.manifest.json`, `terrain.bin` (Int16 heights in 1/16 m, `packages/shared/src/world/terrain.ts`), `chunks/*.bin` (160 m chunks, 3 cm-quantised, see `packages/shared/src/world/chunk.ts`), `report.json`, `preview.svg`. |

`npm run assets:sync` copies the derived districts into the game and writes `districts/index.json` (the track list). The game
loads a district on demand (one at a time), merges its chunks per 160 m, culls by distance, and draws street furniture as two
static meshes.

## 3. Reviewing a district without launching the game

```bash
npx tsx tools/osm/preview-png.ts 08-etoile-george-v out.png   # top-down map: streets, buildings, route, barriers, landmarks
npx tsx tools/diag-district.ts 08-etoile-george-v 2            # headless 2-lap races at each difficulty on the real track
```

## 4. Adding or changing a route

1. `fetch-areas.ts` + `suggest.ts` (or write waypoints by hand), put the result in `tools/recipes/NN.json`.
2. `npm run district -- NN`. Read the printed street list, the elevation line (road range and steepest grade) and the warnings; open `preview-png`.
3. Fix the recipe (move a waypoint, add landmarks) and re-run (`--offline` is instant once the data is cached; `--flat` skips elevation).
4. `npm run assets:sync`, play it, run `npm test` (it races an autopilot field on every baked district, dry and wet).

## 5. Licensing and data

- Source: © OpenStreetMap contributors, **ODbL**. `data/derived/` contains a *derived database* (route, footprints, heights,
  baked geometry) and must be published under ODbL when the game ships (see `data/derived/README.md`). The game shows the
  attribution on the setup screen and in-race, and `CREDITS.md` links to it.
- **Elevation:** IGN RGE ALTI® (Licence Ouverte 2.0), served by the Géoplateforme altimetry service; attribution in the game's
  credits, `CREDITS.md` and the manifest. Fallback Copernicus DEM GLO-90 via Open-Meteo (contains modified Copernicus data).
- Raw downloads live in `data/raw/` (git-ignored, reproducible from the manifests).
- Overpass servers are shared infrastructure: one request per dataset, results cached, no scheduled refresh.

## 6. Known limits (honest list)

- **Hills are real but coarse:** a 20 m terrain lattice, 1 m DEM under the route. Stairs, retaining walls and quay walls are smoothed into slopes; the road's own height is exact, the terrain beside it is an embankment.
- **Bridges** are the road ribbon floating over the water (with the Pont Alexandre III model adding pylons, lamps and balustrades); there is no arch below.
- Tunnels are avoided by the route search (the terrain would hide the road).
- Facades are a **procedural tile** (cream limestone, windows, balcony rail), not the real buildings. Shopfronts, dormers and chimneys are not modelled.
- Roads other than the race route are flat colour strips; no lane markings, crossings or traffic.
- OSM buildings lacking height or floor data get a seeded 5–7 floor default (35% of 8e buildings, 31% of Montmartre's).
- Trees, lamps and furniture exist only where OSM has them (capped at 520 trees and 240 lamps per district).
- Corridor clipping cuts building fronts flat along the race corridor; very narrow streets lose a few metres of frontage.
