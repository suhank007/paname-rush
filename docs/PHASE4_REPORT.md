# Phase 4 report — all of Paris, with hills, weather and landmarks

**Status: finished, waiting for your approval before Phase 5.** Everything below runs from `npm run dev`; nothing is mocked.

## What you can do now

- Pick any of the **20 arrondissements** on the setup screen (a grid of 1er … 20e; the chosen route's name shows underneath). The 8e has a second route (**8e II**, Concorde and Pont Alexandre III), so there are 21 circuits.
- Pick **weather** (clear / rain) and **time of day** (morning / sunset / night). All new text exists in English and French.
- Drive real hills: Montmartre climbs 49 m with a steepest grade of 18 %, the Panthéon route climbs 23 m, the Trocadéro route 25 m; the car slows uphill, speeds up downhill and pitches with the slope.
- Pass the hero landmarks: Eiffel Tower, Notre-Dame, Opéra Garnier, Pont Alexandre III, Obélisque, Louvre pyramid, Bastille column (new) plus Arc de Triomphe, Sacré-Cœur and the windmill (Phase 3).

URL shortcuts for testing: `?track=07`, `?track=08b-concorde-pont-alexandre-iii`, `?weather=rain`, `?tod=night`, `?start=1&autopilot=1&debug=1`.

## The 21 routes

| # | Route | Length | Climb (road, m above sea level) | Steepest | Main streets | Landmarks | World data |
|---|---|---|---|---|---|---|---|
| 1 | Louvre & Palais-Royal | 2.19 km | 32–35 m | 13 % | Rue Saint-Honoré, Quai François Mitterrand, Avenue du Général Lemonnier | louvre_pyramid | 2.5 MB |
| 2 | Bourse & Sentier | 1.83 km | 35–40 m | 4 % | Rue d'Aboukir, Rue Montmartre, Boulevard Poissonnière | – | 3.2 MB |
| 3 | Upper Marais & Temple | 1.78 km | 34–38 m | 3 % | Rue de Bretagne, Rue de Turbigo, Boulevard du Temple | – | 3.0 MB |
| 4 | Île de la Cité & Notre-Dame | 1.68 km | 33–36 m | 2 % | Quai de Montebello, Quai de la Corse - Pasquale Paoli, Boulevard du Palais | notre_dame | 2.4 MB |
| 5 | Latin Quarter & Panthéon | 1.78 km | 34–57 m | 9 % | Rue Saint-Jacques, Boulevard Saint-Germain, Rue Monge | – | 3.0 MB |
| 6 | Saint-Germain & Luxembourg | 1.52 km | 34–41 m | 6 % | Rue de Rennes, Rue de Vaugirard, Rue de Vaugirard | – | 2.7 MB |
| 7 | Eiffel Tower & Champ-de-Mars | 1.88 km | 32–36 m | 3 % | Avenue de Suffren, Avenue de la Bourdonnais, Quai Jacques Chirac | eiffel_tower | 1.7 MB |
| 8 | Étoile & Avenue George V | 1.72 km | 43–61 m | 7 % | Avenue d'Iéna, Rue de Bassano, Avenue George V | arc_de_triomphe | 2.4 MB |
| 8 II | Concorde & Pont Alexandre III | 1.32 km | 32–35 m | 6 % | Cours la Reine, Quai d'Orsay, Pont Alexandre III | obelisque_concorde, pont_alexandre_iii | 0.9 MB |
| 9 | Opéra Garnier & Grands Boulevards | 1.67 km | 32–36 m | 2 % | Rue Saint-Lazare, Rue de la Chaussée-d'Antin, Rue Auber | opera_garnier | 2.2 MB |
| 10 | Canal Saint-Martin & Gare de l'Est | 1.84 km | 41–55 m | 18 % | Rue La Fayette, Boulevard de Magenta, Rue du Château Landon | – | 2.5 MB |
| 11 | Bastille & Oberkampf | 2.02 km | 34–38 m | 2 % | Boulevard de la Bastille, Boulevard Henri IV, Boulevard Morland | bastille_column | 2.2 MB |
| 12 | Gare de Lyon & Bercy | 1.67 km | 32–35 m | 2 % | Rue de Charenton, Avenue Ledru-Rollin, Boulevard Diderot | – | 1.8 MB |
| 13 | Place d'Italie & Butte-aux-Cailles | 1.35 km | 56–63 m | 7 % | Avenue d'Italie, Rue du Moulinet, Rue du Moulin-des-Prés | – | 1.9 MB |
| 14 | Denfert & Montparnasse | 1.59 km | 58–64 m | 2 % | Avenue du Général Leclerc, Rue Brézin, Rue Froidevaux | – | 2.7 MB |
| 15 | Convention & Vaugirard | 1.56 km | 33–44 m | 5 % | Rue de la Convention, Rue de Vaugirard, Rue Lecourbe | – | 2.5 MB |
| 16 | Trocadéro & Passy | 1.71 km | 37–62 m | 7 % | Rue Benjamin Franklin, Boulevard Delessert, Avenue du Président Wilson | – | 2.0 MB |
| 17 | Batignolles & Monceau | 1.53 km | 46–53 m | 2 % | Rue de Rome, Rue Legendre, Boulevard des Batignolles | – | 3.0 MB |
| 18 | Montmartre | 2.20 km | 62–110 m | 18 % | Rue Caulaincourt, Rue Lepic, Avenue Junot | moulin_rouge_windmill, sacre_coeur | 3.4 MB |
| 19 | Buttes-Chaumont & La Villette | 1.41 km | 92–100 m | 9 % | Rue Fessart, Rue Botzaris, Rue Botzaris | – | 2.0 MB |
| 20 | Père-Lachaise & Gambetta | 1.31 km | 86–98 m | 8 % | Avenue Gambetta, Rue Orfila, Rue Orfila | – | 1.9 MB |

Routes were chosen by a **route search** (`tools/osm/suggest.ts`): it looks for closed loops of 1.3–2.3 km on named streets with few sharp corners, no hairpins and no tunnels, passing the arrondissement's anchor landmark; I picked among the best three for each, and wrote the Louvre loop and the Concorde loop by hand with named street crossings. Every route is validated (corner radius against corridor width, self-overlap, data size) and raced end to end by the test suite.

## What was built

| Area | What | Where |
|---|---|---|
| Route tooling | Recipes accept **named street crossings** (`streets: [A, B]`, `street + near`), accent/case-insensitive; recipe `bbox`; route search and area downloader; landmark options `keepBuilding`, `fit: footprint`, `onRoute` | `tools/osm/graph.ts`, `route.ts`, `suggest.ts`, `fetch-areas.ts`, `tools/recipes/` |
| Hills | IGN **RGE ALTI** heights along the route and on a 20 m lattice (cached, attribution in CREDITS.md). Road profile: bridges straightened (OSM tags *and* "road over a river polygon", because OSM tags only some bridge spans), noise smoothed, grade capped at 18 %. Terrain pulled to the road height beside the road with an embankment. Buildings, roads, parks and props follow the terrain; the Seine stays flat | `tools/osm/elevation.ts`, `terrain.ts`, `packages/shared/src/world/terrain.ts` |
| Hill physics | `slopeGravity` pulls the car along the road's grade (22 m/s² per unit grade: 18 % = 4 m/s²); the AI plans with the same sim; cars pitch with the slope | `packages/shared/src/sim/vehicle.ts`, `track/centerline.ts` (new `slope`) |
| Landmarks | Seven new Blender models (headless script), all pass `assets:check-landmarks` (≤ 4,100 triangles each, one 512 px atlas, Draco). No signage or lettering | `tools/blender/build_landmarks.py`, `assets/generated/landmarks/` |
| Water | The Seine is its own chunk mesh kind, drawn as one lit mesh with moving ripple normals and sun glints | `chunk.ts` (kind `water`), `districtWorld.ts` |
| Weather | **Rain**: grey sky and fog, dimmer sun, 2,600 streaks (1,100 on low quality) in one draw call, wet road with sky reflections, grip × 0.82 and longer braking (the AI plans for it too), lit windows and lamps in the gloom | `render/rain.ts`, `render/atmosphere.ts`, `trackWorld.ts` |
| Time of day / night | Sun disc and glow, stars on a clear night, warm **lamp pools** on the ground under street lamps (one instanced mesh), lit windows | `atmosphere.ts`, `districtWorld.ts` |
| Menus | 20-route grid, weather option with a hint, English and French | `ui/menus.ts`, `i18n/i18n.ts`, `index.html` |
| QA tools | `tools/shot.ts` (screenshot any district at a route position, with a free camera), `__paname.freeCam`, `y` in the debug state | `tools/shot.ts`, `game.ts` |

## Quality gates

| Gate | Result |
|---|---|
| `npm run build` | clean; initial JS **224 kB gzipped** (limit 2 MB); districts load on demand |
| `npm run lint` | clean (also enforces no DOM/three/`Math.random` in `packages/shared`) |
| `npm run typecheck` | clean, strict, three projects |
| `npm test` | **60 tests** pass: sim determinism, drift, track schema, chunk codec incl. water, height field, route profile / bridge straightening / grade cap / terrain carving, named-street waypoints, a tilted synthetic district baked byte-identically twice, and an **autopilot field finishes a 1-lap race on all 21 districts** at normal and hard, dry and wet (grip 0.82) |
| `npm run e2e` | **34 tests** pass in real Chrome: the 21 districts each load and race 30 s inside the desktop budget (<150 calls, <400k triangles), full 3-lap races on the 8e and 18e, rain race finishes, night, the 21-chip route grid in English and French, and the **phone budget on every district** |
| Validators | every district: no errors; warnings listed per district in `data/derived/<id>/report.json` (mostly "corner radius under 9 m") |
| `assets:check-landmarks` | all 10 models OK (≤ 4,100 triangles; limit 30,000) |

## Performance (this Mac, Chrome, headless, real GPU path)

| District | Quality | FPS (min) | Draw calls | Triangles |
|---|---|---|---|---|
| 18e Montmartre (heaviest) | high | 60 (58) | 100–126 | 173–187k |
| 18e Montmartre, CPU ×4 | high | 59 (52) | 100–128 | 173–187k |
| 18e Montmartre | low | 60 (58) | 56–69 | 109–118k |
| 7e, 4e, 2e, 16e, 8e II | high | 60 (60), also at CPU ×4 | 96–114 | 153–183k |
| 7e, 4e, 2e, 16e, 8e II | low | 60 (60) | 53–63 | 99–116k |
| all 21 districts, low (e2e) | low | – | **54–61** | **99–116k** |

Budgets: desktop ≤ 150 calls and ≤ 400k triangles; phone ≤ 80 calls and ≤ 150k. Rain adds one draw call, the lamp pools one, the water one.

Honest scope: measured on this machine only; a 4× CPU throttle stands in for a mid-range laptop. A real phone has not been tested.

## Things I decided that you may want to overrule

1. **A 21st route.** The Obélisque and the Pont Alexandre III do not sit on any arrondissement's best loop, so the 8e got a second, short Seine route (Quai d'Orsay, Pont de la Concorde, Place de la Concorde, Cours la Reine, Pont Alexandre III). Say if you would rather drop it or move the landmarks into other routes.
2. **The Obélisque is 150 m from the road** (Place de la Concorde is big and the loop skirts it); the **Louvre pyramid** sits inside the courtyard and is mostly hidden by the palace wings from the street. Both are in the right place; neither is a showpiece. The Notre-Dame, Pont Alexandre III and Eiffel routes are.
3. **Hills are strong on purpose** (`slopeGravity` 22 vs physical 9.81) so the 18e actually feels like a climb. One number to tune.
4. **Wet = 0.82 grip**, longer braking, AI plans for it. Rain does not yet have a sound (audio is Phase 6).
5. The routes keep the 7–10 m corner radius of Phase 3. Several are tight at the smoothing floor (warnings listed in each `report.json`). I have not hand-driven all 21; the autopilot finishes all of them dry and wet.
6. **Two routes needed a second try:** the 12e's first loop and the 15e's first loop had corners too tight for their corridor; the 15e got stronger smoothing, the 12e switched to the third suggested loop. The 8e II (Concorde) also uses stronger smoothing.
7. **Two landmark placements were wrong at first and are fixed:** the Eiffel Tower and the Colonne de Juillet are tagged as buildings in OSM, so they showed up as giant extruded blocks until their slots were told to replace them (and the column's coordinates were 13 m off its outline).

## Known limits (honest list)

- **French needs a native review** before launch (new strings: weather, route grid, hint).
- Terrain is a 20 m lattice: stairs, retaining walls and the Seine's quay walls become slopes. The road itself is exact.
- Bridges are the road ribbon floating over water; only the Pont Alexandre III has pylons, lamps and balustrades. There is no arch below any bridge.
- The Eiffel Tower's night lighting is deliberately not modelled (reportedly copyrighted).
- Facades are still one procedural tile; street furniture exists only where OSM has it.
- Only the race road looks wet; side streets stay dry-coloured.
- World data is about 3 MB per district, loaded on demand (one at a time): 21 districts add about 60 MB of static files to the site, none to the first load (initial JS is 224 kB gzipped).

## How to review

```bash
npm run dev                                           # play; try 4e (Notre-Dame), 7e (Eiffel), 8e II (bridge), 18e (hill)
npx tsx tools/shot.ts 04 out.png --s 470 --camera 1   # any district, at any route position
npm test && npm run lint && npm run typecheck && npm run e2e
npm run perf                                          # needs `npm run preview`
```

Screenshots: `docs/screenshots/phase4/<district>.png` (one per route, 30 s into the race), `phase4-rain-18.png`, `phase4-night-02.png`, `phase4-bastille.png`, `phase4-opera.png`.

## Before Phase 5 I need from you

1. A go for **Phase 5** (cartoon weapons, punching and kicking, police chase with French shouting, pedestrians, wrong-way warning, minimap).
2. Whether the 8e II bonus route stays.
3. Whether you want a native French speaker to review the text now or at the end of Phase 6.
