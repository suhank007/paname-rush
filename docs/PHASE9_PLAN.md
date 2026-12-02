# Phase 9: Open Paris (whole-city 3D model)

Status: **model built and checked; not in the game yet.** In-game free-roam is the next step and needs your go (see "Decisions").

A single 3D model of all 20 arrondissements, built only from French national open data and rendered in Blender, in the photographic look of aerial imagery. No Google data of any kind is used.

![Overview](screenshots/phase9-overview.jpg)

## What was built

| | |
|---|---|
| Tiles | 515 tiles of 500 m (about 129 km², Paris proper is about 105 km², the rest is a 120 m margin) |
| Buildings | 151,458 extruded from BD TOPO footprints with real heights (11,116 have no height in the data and get a guess from the floor count, else 9 m) |
| Triangles | 5.87 million |
| Files | 672 MB of tile GLBs (`data/city/glb/paris/`), 34 MB of per-tile navigation JSON, one Blender scene `data/city/paris.blend` (334 MB, opens with all 515 tiles and the 10 landmarks) |
| Ground | 25 m elevation grid from IGN RGE ALTI (22 m at the Seine to 130 m at Montmartre), with one 1024 px aerial photograph per tile |
| Roofs | the aerial photograph draped over each roof (skylights, domes and rooftop plant are real) |
| Water | the Seine, canals and basins as flat water at the lowest bank level, clipped to each tile |
| Bridges | 976 bridge decks from the road layer, plus the Pont Alexandre III model |
| Landmarks | the game's Blender models of the Eiffel Tower, Arc de Triomphe, Notre-Dame, Sacré-Cœur, Opéra Garnier, Louvre pyramid, Obélisque, Pont Alexandre III, Moulin Rouge windmill and Bastille column, in place of BD TOPO's extruded blocks |

| | |
|---|---|
| ![Eiffel Tower](screenshots/phase9-eiffel.jpg) | ![Notre-Dame](screenshots/phase9-notre_dame.jpg) |
| ![Sacré-Cœur](screenshots/phase9-sacre_coeur.jpg) | ![Arc de Triomphe](screenshots/phase9-arc.jpg) |
| ![Opéra Garnier](screenshots/phase9-opera.jpg) | ![Pont Alexandre III](screenshots/phase9-pont_alexandre.jpg) |

## Where the data comes from

| Data | Source | Licence |
|---|---|---|
| Buildings, roads, water, vegetation, arrondissement outlines | IGN BD TOPO® via the Géoplateforme WFS (`data.geopf.fr/wfs/ows`) | Licence Ouverte 2.0 |
| Aerial photographs (zoom 18, about 0.4 m per pixel, 13,407 tiles, 211 MB) | IGN BD ORTHO® via the Géoplateforme WMTS | Licence Ouverte 2.0 |
| Elevation (256,400 points) | IGN RGE ALTI® via the Géoplateforme altimetry service | Licence Ouverte 2.0 |
| Landmark models | own, `assets/generated/landmarks/` | own |

All of it is logged in `docs/ASSET_LOG.md` and credited in `CREDITS.md`.

**Why not Google Maps, Earth, Street View or satellite images:** their terms forbid building 3D models or terrain from them and forbid extracting or caching their imagery, and the project rule is CC0 / CC-BY / own assets only. IGN's imagery is a better source anyway: it is aerial (straight down), 0.4 m per pixel, and free to reuse with attribution.

"Volumes bâtis" from Paris Open Data was **not** used: its licence is not confirmed (it appears to be ODbL), and BD TOPO already covers every building.

## How to rebuild it

```
npm run city:fetch -- --area paris        # about 2.5 h: 129 map cells x 5 BD TOPO layers, 13.4k aerial tiles, 256k elevation points (all cached, safe to re-run)
npm run city:build -- --area paris        # about 70 min for all 515 tiles (--only "tx,tz;tx,tz" or --changed rebuild just some)
npm run city:render -- --glb data/city/glb/paris --out data/city/paris.blend --save --preview <dir> --views "name:x,y,z:tx,ty,tz;..."
```

The pilot area (`--area pilot`, 63 tiles from Concorde to the Île de la Cité) builds in 4 minutes and is the quick way to test a change.

Code: `tools/city/` (`fetch`, `build`, `mesh`, `mask`, `nav`, `landmarks`, `ortho`, `wfs`, `glbwrite`), landmark placements in `tools/city/landmarks.json`, Blender assembly in `tools/blender/assemble_city.py`.

## Coordinates

Origin = Notre-Dame (kilometre zero). In the tile files: x east, y up, z south, metres, `y = altitude above sea level − 25 m`. Tile `(tx, tz)` covers `x = tx*500 .. tx*500+500`, `z = tz*500 .. tz*500+500` and its GLB root node is translated to that corner. In Blender the same frame is x east, y north, z up. `manifest.json` lists every tile (file, buildings, triangles, bytes) and the landmark placements (`pos`, `rotY`), in the same shape the game's district bake uses.

## Free-roam data (ready for the game, not used yet)

Next to each tile GLB is `tile_X_Z.nav.json`, in tile-relative metres:

- `roads[]`: `id`, `nature`, `width` (the data's carriageway width, else lanes × 3 m, else 6 m), `lanes`, `level` (0 ground, 1 bridge, -1 tunnel), `pts` as flat `x, y, z` (y is already the terrain height). 58,848 pieces (976 bridge, 462 tunnel); a road crossing a tile border appears in both tiles.
- `buildings[]`: `y0` (ground), `y1` (roof) and the outer `ring` as flat `x, z`: 157,158 footprints for collision.

## Checks done

- Rendered the whole city and eight close-ups in Blender; compared against the real city (Seine bends, both woods, the Périphérique, the stadiums, and a temporary arena with a blue court on the Champ de Mars are visible in the photograph).
- Elevation: maximum inside the model 130.0 m (Montmartre) and 129.8 m (Buttes-Chaumont), which matches the real hills.
- Landmarks: each placed with the same recipe values as the game, then checked by eye; BD TOPO's blocks under them are dropped (Eiffel 4, Notre-Dame 6, Sacré-Cœur 3, Opéra 2, Arc 1).
- Lint and typecheck of `tools/` are clean. The shipped game is untouched (116 unit tests, 47 e2e tests were green at the last deploy; this phase does not change `apps/` or `packages/`).

## Bugs found and fixed on the way

- Water polygons that span many tiles (the Seine) were drawn whole in one tile and stuck out past the model as straight bands: they are now triangulated once and clipped to every tile they cover.
- BD TOPO stores the Eiffel Tower as four stacked boxes, the Arc as one block and Notre-Dame as a flat block plus two tower boxes: now replaced by the Blender models.
- The elevation download once hung forever on one stalled request (no timeout): requests now time out after 30 s, elevation is fetched and cached in chunks with progress, and a chunk that falls back to the lower-quality Copernicus data aborts instead of mixing sources.

## Limits (be honest about what this is)

- **Not web-sized.** 672 MB of tiles is for Blender and offline use. Putting it in the browser needs compressed meshes (Draco or meshopt), compressed textures (KTX2), distance LOD and tile streaming. A realistic budget is a few hundred kB per tile around the player.
- **Walls are generic.** Every building uses one shared Haussmann facade texture (cream, windows, balcony rows) from the game's facade atlas. Real facades differ block by block; there are no shopfronts at street level.
- **Roofs are flat.** Mansard roofs, chimneys and zinc slopes appear only as the photograph painted on a flat top, so they look right from above and flat from the side.
- **The photograph has baked-in shadows, cars and boats**, and the ground beside buildings is the same photograph, so walls cast no shadow onto it of their own.
- **No trees** as objects (greenery is in the photograph). **No building interiors, no tunnels or underpasses** (the ground is continuous; the 462 tunnel pieces are only in the nav data). Water is a flat plane with no flow.
- Buildings with no height in the data (7 %) are 9 m guesses.
- The edge of the model follows the 500 m tile mask, so it is ragged rather than a clean city limit.
- Bridges other than Pont Alexandre III are plain stone slabs.

## Decisions for you

1. **Free-roam in the game (Phase 10).** Drive anywhere across Paris, streaming tiles around the car, with traffic on the road graph. Needs: mesh and texture compression and LOD, a roaming camera and tile loader, collision from the footprints, a map and a "pick a start point" screen. My recommendation: build it for a few arrondissements first (centre, Eiffel to Concorde), measure on a phone, then widen.
2. **Polish the model first** (trees from OSM or Paris "Les arbres" open data, mansard roofs, shopfront ground floors, per-building wall colours from the photograph): each is optional and can come after free-roam.
3. **Publish this work.** The code, credits and screenshots are in the working folder only; the public GitHub repo does not have them yet. The big data folder `data/city/` is git-ignored on purpose (1.1 GB, rebuildable).
4. Still yours from before: native French review (`docs/FRENCH_REVIEW.md`), a real phone / gamepad / sound test, a trademark check of "Paname Rush".
