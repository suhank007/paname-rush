# Phase 3 report — OSM pipeline: real Paris (8e and 18e)

Status: **complete, awaiting your approval before Phase 4.**

## What exists

- **Two real arrondissement circuits**, chosen from live OpenStreetMap data and playable with the full Phase 2 race (8 cars, rivals, standings, FR/EN):
  - **8e, Étoile & Avenue George V**, 1,722 m: Avenue des Champs-Élysées, Avenue George V, Rue Quentin Bauchart, Rue Magellan, Rue Christophe Colomb, Rue de Bassano, Avenue d'Iéna, then around Place Charles de Gaulle (the Étoile) and back to the start. The Arc de Triomphe stands in the roundabout.
  - **18e, Montmartre**, 2,197 m: Boulevard de Clichy, up Rue Caulaincourt beside the Montmartre cemetery, Avenue Junot, Rue Girardon, down the hairpins of Rue Lepic, Rue Coustou, Rue Puget, Place Blanche (the windmill) and back.
- **The pipeline** (`npm run district -- 08`): downloads OSM through Overpass (cached, with retries and mirror fallback), routes the waypoints through the real street graph, smooths corners into a drivable curve with local corridor widths, extrudes **1,478 (8e) and 2,823 (18e) real building footprints** with their OSM heights (65–69% have real floor counts, the rest a seeded 5–7 floor default), clips them out of the race corridor, bakes parks, other streets and street furniture into 160 m binary chunks, validates everything, and writes a top-down preview. Docs: [DATA_PIPELINE.md](DATA_PIPELINE.md).
- **Reproducible**: re-running offline gives byte-identical output (verified for both districts and by a test), and every district records its OSM data timestamp.
- **Hero landmarks modelled in Blender** (headless script, your offer): Arc de Triomphe (416 triangles), Moulin Rouge windmill (222), Sacré-Cœur (3,010), all under the 30k budget and passing `npm run assets:check-landmarks`.
- **In the game**: a track chooser in the setup menu (08, 18, Test Circuit, bilingual names), OSM attribution on the setup screen and in-race, districts load on demand, the tracks default to 8e.

Screenshots: [8e route](screenshots/phase3-route-08.png), [18e route](screenshots/phase3-route-18.png), [8e racing](screenshots/phase3-8e-chase.png), [Arc de Triomphe](screenshots/phase3-arc.png), [18e racing](screenshots/phase3-18e-far.png), [windmill](screenshots/phase3-windmill.png), [top-down](screenshots/phase3-8e-topdown.png), models: [Arc](screenshots/phase3-model-arc.png), [windmill](screenshots/phase3-model-windmill.png), [Sacré-Cœur](screenshots/phase3-model-sacre-coeur.png).

## Quality gates (run on 2026-12-01)

| Gate | Result |
|---|---|
| `npm run typecheck`, `npm run lint` | clean |
| `npm test` | **46/46** pass (shared sim + race 26, translations 5, chunk codec 4, pipeline 11: projection, multipolygon assembly, smoothing, routing, wall winding and roof orientation, corridor clipping, landmark footprints, full synthetic-district bake that is byte-identical on re-run, validator rejection, committed districts re-validated) |
| `npm run e2e` (real Chrome) | **9/9** pass, 0 console errors, including a lap and full race on each real district, and both landmark models loading |
| `npm run build` | initial JS **220 KB gzipped** (cap 2 MB) |
| World data per district | 8e: 2.39 MB in 74 chunks + 28 KB track; 18e: 3.40 MB in 75 chunks + 35 KB (budget 5 MB; transferred gzipped) |
| Frame rate and cost, sampled all around a lap | **60 fps on every track and quality level, including a 4× CPU throttle.** High quality: 97–126 draw calls, 159–176k triangles (budget 150 and 400k). Low quality: 54–67 draw calls, 98–105k triangles (phone budget 80 and 150k). |

### Problems the checks caught (and what I did)

1. **Corner radius.** The validator rejected the first 8e build: a 6.4 m corner where the corridor was far wider, so the inside barriers would cross. The planner now measures the real spline, narrows the corridor locally, adds control points in tight bends, and the validator checks each location (not just a global maximum).
2. **Budget overrun.** The first working districts drew 143–191 calls and 378–450k triangles. I loosened the test only to get a first pass, then fixed it properly: distance-culled chunks, shadows only for nearby chunks, roofs and ground merged into the facade mesh (constant texel, pre-divided vertex colours), street furniture baked into two static meshes, instanced pickups, single-mesh landmark stand-ins, the player's car parts merged, and the fog scaled to the culling radius. Then I restored the strict thresholds in the tests.
3. **`?track=18` raced 8e** because the saved/default menu choice overrode the URL. Fixed and covered by a test.
4. A **mesh-merge crash** when mixing indexed and non-indexed three.js primitives (trees), and an SVG preview broken by a raw `&`.

## Honest caveats

- **Flat terrain.** Montmartre has no hills yet; that is Phase 4 (height ribbon), and the elevation-data licence question (Copernicus or IGN, both open but not literally CC-BY) still needs your ruling.
- **Facades are one procedural tile** (cream limestone, windows, balcony rail), not the real buildings. No shopfronts, dormers or chimneys. Roads other than the race route are flat colour strips.
- **Sacré-Cœur is built and placed by its coordinates** but it sits about 350 m off the circuit behind 22 m buildings, so I have **not seen it in the game from any camera**. The Arc and the windmill I have.
- **The 18e route is 2,197 m**, a bit over the 1–2 km brief (the validator warns above 2,200 m). Both circuits have a few tight corners (7.1 and 7.7 m radius: Rue Lepic's hairpins and the Magellan/Colomb dogleg), which are real, and may feel hard to drive. I have not driven them by hand.
- **I chose both routes.** They are simple recipes in `tools/recipes/` you can change.
- The Blender add-on connection was not reachable (Blender open, add-on server not started), so the landmarks were built with the headless script, which needs no connection.
- Overpass was at capacity several times; the fetcher's retries and mirrors handled it, but a future full run of 18 districts will take a while.

## What I need from you

1. **Play both districts** and tell me about corner difficulty, the feel of the narrow streets, and anything that looks off.
2. Optional: look at the previews in `docs/screenshots/phase3-route-*.png` and tell me if you want different streets.

## Proposed Phase 4 (content scale)

The remaining **18 arrondissements** (routes drafted from real data and shown to you as top-down previews, in 3 batches of 6), hero landmarks for each (still to model: Eiffel Tower, Notre-Dame, Louvre pyramid, Opéra Garnier, Obélisque, Pont Alexandre III, Bastille column), weather (rain, wet roads, particles), night lighting and the time-of-day polish, and Montmartre-style elevation if you approve the data licence. Each district keeps the same validators and budgets.

## Questions

1. **Approve Phase 4?** Reply "go", or list changes first.
2. **Route choices:** should I pick the 18 remaining routes myself and show you previews in batches, or do you want to name the streets and landmarks for specific arrondissements?
3. **Elevation data:** may I use open elevation data (EU-DEM/Copernicus or IGN RGE ALTI, free with attribution but not literally CC0/CC-BY) for hills, with the attribution in CREDITS.md? Without it the hilly districts (18e, 19e, 20e, 5e) stay flat.
4. **More Blender landmarks:** may I model the remaining landmarks (the Louvre pyramid carries a copyright caveat, so I would keep it generic) the same way?
