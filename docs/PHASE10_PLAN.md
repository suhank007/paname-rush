# Phase 10: Paname World, one miniature Paris you drive inside

Status: **the look (M1), streaming (M2), free-roam driving (M3) and the single-stage menu (M4) are built, on a 30 km² map from the Eiffel Tower to Sacré-Cœur. Challenges (M5) are not.** Decisions by the owner on 2026-12-02: free-roam driving and challenges both; look first; then (later the same day) **no arrondissements: the game has one stage, Paris, and other cities will be further stages later.** Of the owner's two miniature-Paris reference pictures, the wide one (Eiffel, Alexandre III, Orsay, Louvre, Notre-Dame, Opéra, Arc, Sacré-Cœur in their real places round the Seine bend) is the target; the other squeezes the Eiffel Tower into the river bend, so it is not used as a layout.

![Notre-Dame, the Seine with quay walls and bridges, trees, mansard blocks, golden-hour haze](screenshots/phase10-centre-aerial.jpg)

![The skyline: the Eiffel Tower and the Arc in the haze, a barge on the Seine](screenshots/phase10-skyline.jpg)

*The centre of Paris in the game's renderer after the look pass. The Eiffel Tower and the Arc float because their surroundings are not baked yet.*

## What changed

Until now the game was 21 separate race routes, one per arrondissement. The new direction (2026-12-02): drop the division and make the game **one continuous, miniature, toy-like Paris in 3D that you drive around inside**. The reference picture is a stylised aerial of Notre-Dame and the Seine at golden hour: cream stone and zinc mansard roofs with orange chimneys, bridges, bouquiniste stalls on the quai, boats on the river, tiny crowds, the Eiffel Tower and the Louvre in the distance.

## The decision that makes it possible: stylised, not photographic

Phase 9 produced a photographic whole-city model (672 MB of tile files, aerial photos on the roofs). It is the right tool for Blender and the wrong one for a browser game, and it does not look like the picture. So the world is **re-baked into the game's own chunk format** from the same open data (IGN BD TOPO buildings, roads, water, vegetation; IGN RGE ALTI heights; Licence Ouverte 2.0):

| | Photographic model (Phase 9) | Paname World (Phase 10) |
|---|---|---|
| Look | aerial photo on flat roofs | the game's own facade atlas, zinc mansards, brick chimneys, flat colours |
| Size for the centre 4 km² | about 25 MB (16 tiles of 1.5 MB, and 672 MB for the whole city) | **10.8 MB** (313 chunks of 160 m; about 0.5 M building triangles in all, about 250 k on screen in an aerial view) |
| Streams in a browser | no | yes, chunk by chunk |
| Matches the picture | no | that is the target |

## Built so far (`tools/world/bake-world.ts`, `npx tsx tools/world/bake-world.ts --name centre --tiles -2,-2,1,1`)

- **Buildings**: 6,212 in the first 2 km square, 4,367 with mansard roofs and chimneys. This needed three generator changes, all optional so the old district bakes are unchanged: courtyards under 45 % of a block are filled in, the size limit for a mansard is raised, and narrow or irregular footprints retry with a smaller inset (3,422 buildings had silently fallen back to flat roofs because the roof inset failed on them).
- **Ground**: a 10 m lattice resampled from the 25 m elevation data.
- **The Seine**: the elevation service has no data over water, so the north arm reads as street level. The bake carves river beds from the water outlines (level from the lowest real readings, the Seine capped at 27 m above sea level), builds a flat quay terrace beside the water, and lays **stone quay walls** along the edge. The water draws right after the ground and ignores its depth, so it always fills its outline exactly.
- **Bridges**: 78 pieces from the road layer (stone deck, low parapets). **Roads**: 7,500 strips. **Parks and woods**: from the vegetation layer. **Landmarks**: the Blender models, replacing BD TOPO's extruded blocks (the Eiffel Tower is four stacked boxes in the data).
- Areas are clipped per 160 m chunk. A polygon is stored in the chunk that holds its first vertex and chunk coordinates only reach about 1 km, so the Seine (longer than the whole map) collapsed until each piece was clipped to its chunk.
- Served through the existing asset sync as the hidden track `world-centre`, so the current renderer can show it today (`tools/shot.ts world-centre out.png --look x,y,z,tx,ty,tz`).

## The look (M1), built

- **Golden-hour atmosphere for world maps** (`render/atmosphere.ts`, `WORLD_PRESETS`): a pale blue to peach sky with a middle stop (the old two-stop gradient blended peach and blue to mauve) and sRGB output so the horizon matches the haze, a low warm sun, thin haze, a longer view radius (640 m high, 340 m low) and a 7 km camera far plane. Race routes keep their presets; the shader changes are switched on only for `world-*` maps.
- **Dressing** (`tools/world/scatter.ts`, baked into the chunks as flat-shaded low-poly): 5,818 trees in the centre (avenues, quays, parks; plane-tree greens with some gold), 747 lamps, 316 tiny people on quays and bridges, 372 bouquiniste stalls backed onto the Seine walls in runs. Nothing is planted inside a building or on a carriageway (tested). A tree is 34 triangles.
- **Boats** (`world/boats.ts`, positions from the bake's `scene.json`): 33 sightseeing boats and cargo barges in open water, two instanced draw calls, drifting slowly and bobbing.
- **Skyline**: landmarks far outside the baked square (the Eiffel Tower, Sacré-Cœur, the Arc) are kept and drawn through the haze, tinted towards it with distance.
- The placeholder race loop is hidden on world maps. The deploy script builds with `WITH_WORLD=0`, so the unfinished world is never shipped to the live game.

Size: the centre is now **18.8 MB** with the dressing (it was 10.8 MB); the data cost of trees and stalls is worth watching when the whole city is baked (M6).

Still to do in the look: the flat beige ground between roads (plazas and courtyards read as empty paving; ground colour and detail), a gentle tilt-shift, the officers and the scooter rider from the quai work, crowds that are not just standing, and the golden-hour light at street level (every shot so far is aerial).

## M2 + M3 + M4, built (2026-12-02)

**One stage, Paris.** `tools/world/bake-world.ts --name paris --tiles -10,-9,0,1` bakes the area from the Eiffel Tower (west) to Notre-Dame (east) and from the Arc de Triomphe and Sacré-Cœur (north) to the Panthéon (south): 1,523 chunks, 135 MB on disk (about 2 MB of it loaded to start), 44.5 k buildings (31.7 k mansard), 232 bridge pieces, 43 k trees, all 10 landmark models in their real places. The bake takes about 20 s. The deploy build still leaves the world out (`WITH_WORLD=0`) until the owner decides to ship it.

**Streaming** (`apps/game/src/world/cityWorld.ts`). The height field is loaded whole (a few MB); everything else streams in 160 m chunks around the car or the fly camera: fetched four at a time, nearest first, built one per frame so a burst never freezes the picture, dropped (geometry freed) when well behind. The ground is cut into per-chunk tiles whose normals come from the height field, so tiles join without seams (`buildTerrainTile`, `buildTerrainApron` in `world/terrain.ts`). View radius 640 m on high, 340 m on low; typically 50 to 80 chunks held on high.

**Free driving.** A free-roam city has no race line, so the sim got a ground mode: `Track.ground` (a `FreeGround`, `packages/shared/src/world/ground.ts`) replaces the centre line for surface, slope and walls, and progress and the corridor are skipped (`stepVehicle`); `Race` has a `roam` option (no countdown, no laps, no rivals). The collision is baked into each chunk (chunk file version 2): building footprints (71 k walls in the centre, 546 k for the whole map), the edge of every sheet of water (set back 1.2 m, with the quay), bridge parapets, and bridge decks that lift the surface over the river. The loader adds a chunk's walls when the chunk arrives and removes them when it goes, and **the sim waits whenever the chunks around the car are not in**, so a slow connection can never let the car drive through a building that has not loaded. `R` puts the car back where it was about three seconds ago; leaving the baked map does the same.

**Menu.** The default screen is the stage screen: STAGE (Paris), START AT (Notre-Dame, Louvre, Eiffel Tower, Concorde, Opéra, Arc de Triomphe, Sacré-Cœur, Panthéon, Luxembourg), time of day, weather, language and one DRIVE IN PARIS button, with Paris behind the menu and the car waiting at the chosen start. The 21 arrondissement routes and the race setup (laps, difficulty, rivals, action) are not shown; they are still in the code and reachable with `?classic=1` (or a `?track=<id>&start=1` link), which is how the old tests run.

**Tests.** `packages/shared/src/world/ground.test.ts` (walls, deck heights, slope, chunk slots, the roam race), `tools/world/roam.test.ts` (eight cars driven at random for six minutes each over the real baked map must never cross a wall: the tunnelling check; skipped when the data is not baked), e2e: the stage screen, DRIVE, no race HUD, walls and respawn, streaming stays bounded.

## The Grand Prix (2026-12-02, built)

The owner asked for "the racing game": racing, police chases, weapons that shoot other vehicles, people in the street, French shouting with real voices, abuse in French. Most of those systems existed from Phase 5 on the old district routes, so the Paris stage got what they needed: **a race route through the real streets**, and the existing machinery runs on it unchanged.

- **Routes** (`tools/world/route.ts`, `npx tsx tools/world/route.ts --world paris --route gp|seine`): a directed street graph from the IGN roads (33 k junctions, 69 k street pieces; one-way streets respected, bridges included, paths, stairs, tunnels and the ring road left out), a shortest path between landmark waypoints with a penalty for sharp turns, restricted to the main connected part of the graph, **tested against the baked building walls** (a street piece that runs through a building, an arcade or a gate is blocked and the route re-planned until every point clears every wall), smoothed and resampled into a normal `track.json`. Two routes: **Paris Grand Tour** (14.2 km: Champs-Élysées, Concorde, Rivoli, Pont Royal, Invalides, Pont d'Iéna, Trocadéro, Étoile) and **Seine Loop** (3.9 km round Île de la Cité).
- **The sim** (`Track.routeRace`): the car drives on the city's ground (heights, bridge decks, building walls) and still measures progress along the route, so laps, positions, rivals and the minimap work. A car outside the streamed part of the city (a rival far ahead) uses the route's slope instead of the ground's.
- **Proof** (`tools/world/route.test.ts`): the autopilot drives a whole lap of each route through the real streets and finishes.
- **Rivals, police, weapons, pedestrians**: as in Phase 5 (seven rivals, up to three police cars at three stars, cartoon arrest, stun blaster, fireworks), now on the real streets. New: pedestrians who stand clear of the facades, and **some step into the road ahead of a fast car** (`Ped.cross`); a car that hits one gets the KO and the shout as before.
- **Spoken French** (`AudioEngine.playShout`): the 72 lines are recorded (6 French voices, male and female, see `docs/ASSET_LOG.md`), played from where the shouter stands (louder when near, panned to their side, at most three voices at once, nothing beyond 70 m), the matching bubble still on screen with the English line under it when the interface is English. The clips of the chosen register are fetched in the background when a race starts (about 0.5 MB).
- **Strong register is now the default** (owner's request: "they should abuse also in French"): putain, connard, abruti, crétin, merde, bordel; no slurs, nothing about anyone's origin, body or identity, no threats (unchanged rule). One tap on the stage screen (INSULTS) returns to the family register. A browser that already has a saved setup keeps its saved choice. For a public launch, think about age ratings and ad networks.
- **Stage screen**: MODE (Free roam / Grand Prix); Grand Prix shows ROUTE, LAPS, DIFFICULTY, ACTION, INSULTS and START RACE; Free roam shows START AT and DRIVE IN PARIS. The free-roam sandbox has no police, weapons or pedestrians (they need a route).

## Not built yet, in order

| # | Milestone | What it takes |
|---|---|---|
| M5 | More reasons to drive | more routes (point to point, a Champs-Élysées sprint), challenges in free roam, the officers and the scooter from the quai placed on the world map |
| M6 | Finish the city | ground detail (plazas read as empty paving), colliders for trees, lamps and stalls, Metro entrances and other dressing from the reference picture, a minimap for the free drive, landmark shortcuts, size and compression for the deploy, a phone check |
| later | More cities | the bake is data-driven (a name and a tile box); a second stage is a second bake and a stage card |

## Risks to watch

- **Phones**: the budget is a few hundred kB per chunk and under about 150 k triangles in view; the centre already fits, trees and crowds will push it.
- **Collision on a free map** is the easy part to get subtly wrong (tunnelling through thin walls at speed); it needs its own tests, as the race walls have.
- **Quay and bank edges** are a 10 m lattice with walls hiding the seam; a finer lattice or a mesh that follows the outline is the next step if it shows.

## Decisions for the owner

1. **Ship the world?** The deploy build still excludes it. Shipping means about 135 MB of chunk files on the host (served compressed, about 2 MB per visit to start). Say when.
2. **The reference pictures.** I received them as images, not as model files, so they set the target but are not in the game. If you have the 3D files (.glb / .blend), send the path and I will check whether any part (a diorama base, Metro entrances, the carousel) can be used under its licence.
3. **Race mode.** The arrondissement routes are hidden, not deleted. Remove them for good once the challenges (M5) replace them?
