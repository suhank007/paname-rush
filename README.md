# Fast and Notorious

A free, no-install 3D browser driving game by **Bivonix Studios**: race and drift nine muscle cars and tuners through a miniature Paris (one stage, built from open IGN map data: the Eiffel Tower, Notre-Dame, the Seine). Built with TypeScript, Three.js and Vite. Target browser: Chrome (desktop and Android). The game opens with the Bivonix Studios ident (logo and voice).

The stage is baked with `npx tsx tools/world/bake-world.ts --name paris --tiles -10,-9,0,1` (needs the city data, see `docs/PHASE10_PLAN.md`); the 21 earlier arrondissement routes still exist behind `?classic=1`. URL options for the new game: `?splash=0` (skip the ident), `?classic=1`, `?fly=1` (look around with a fly camera).

Status: **Phase 8 (ship) is prepared**: release checks, privacy page, credits screen, security headers, Vercel deploy script; see [docs/PHASE8_REPORT.md](docs/PHASE8_REPORT.md) and [docs/LAUNCH_CHECKLIST.md](docs/LAUNCH_CHECKLIST.md). Before it, **Phase 6 (meta and polish)**: points, daily challenge, a garage with four original toy racers, a richer Paris facade kit, synthesised audio, gamepad and touch controls, settings and versioned saves. Reports: [Phase 6](docs/PHASE6_REPORT.md). Earlier: **Phase 5 (action)**. On top of Phase 4: pedestrians, cartoon weapons (stun blaster, fireworks), punching and kicking, a police chase with French shouting (family-friendly by default, strong language opt-in), wrong-way warning and a minimap. Reports: [Phase 5](docs/PHASE5_REPORT.md). Earlier: **Phase 4 (all of Paris)**. All 20 arrondissements are playable circuits on real streets built from OpenStreetMap, with real hills (IGN elevation: Montmartre climbs 49 m), the Seine as animated water, ten Blender-modelled hero landmarks (Eiffel Tower, Arc de Triomphe, Sacré-Cœur, Notre-Dame, Louvre pyramid, Opéra Garnier, Obélisque, Pont Alexandre III, Moulin Rouge windmill, Bastille column), three times of day and rain (wet roads, less grip), plus the Phase 2 race loop (8 tuk-tuks, 3 difficulty tiers, standings, finish screen) in English and French. Plan: [docs/PHASE0_PLAN.md](docs/PHASE0_PLAN.md). Reports: [Phase 1](docs/PHASE1_REPORT.md), [Phase 2](docs/PHASE2_REPORT.md), [Phase 3](docs/PHASE3_REPORT.md), [Phase 4](docs/PHASE4_REPORT.md). Data pipeline: [docs/DATA_PIPELINE.md](docs/DATA_PIPELINE.md).

## Run it

```bash
npm install
npm run dev          # http://127.0.0.1:5173
```

Useful URL options: `?track=01..20|08b-concorde-pont-alexandre-iii|test`, `?lang=fr|en`, `?quality=low|high`, `?tod=morning|sunset|night`, `?weather=clear|rain`, `?action=0` (no pedestrians/weapons/police), `?strong=1` (strong French swearing), `?camera=0..3`, `?livery=metro_green`, `?help=0`; skip the menu with `?start=1&laps=1|3|5&difficulty=easy|normal|hard`; for testing add `?debug=1&autopilot=1`.

## Controls

| Key | Action |
|---|---|
| W / ↑, S / ↓ | gas, brake and reverse |
| A / D, ← / → | steer |
| Shift | drift (hold in corners; charge builds a boost on release) |
| Space | nitro (fills from pickups and drifting) |
| H | horn |
| C | cycle camera (chase, far chase, hood, top-down) |
| B (hold) | look back |
| R | reset to road |
| P / Esc | pause |
| M | mute |
| L | next livery |
| F3 | FPS and quality |
| F / Left Ctrl | fire the selected weapon |
| Q | swap weapon (stun blaster / fireworks) |
| J, K | punch, kick |
| gamepad | left stick steer, RT gas, LT brake, A nitro, LB drift, X punch, B kick, Y fire, RB swap, Start pause |
| Enter | start a race (setup screen) / race again (results screen) |

The language (English / Français) can be switched on every menu and with the EN/FR buttons in the corner.

## Scripts

| Command | What it does |
|---|---|
| `npm run build` | sync assets, typecheck, production build into `apps/game/dist` |
| `npm run lint` | ESLint (also enforces that `packages/shared` has no DOM/Three/Date.now/Math.random) |
| `npm run typecheck` | strict TypeScript for shared, game and tools |
| `npm test` | Vitest unit tests (sim determinism, drift, autopilot lap, track schema) |
| `npm run e2e` | Playwright smoke tests in real Chrome (builds and serves the game itself) |
| `npm run perf` | frame-rate and draw-call measurement (needs `npm run preview` running) |
| `npm run district -- 08 [--offline] [--flat]` | builds one arrondissement (any of 01–20, or 08b) from OpenStreetMap and IGN elevation into `data/derived/` (see docs/DATA_PIPELINE.md) |
| `npx tsx tools/osm/suggest.ts 9` | searches real street loops for an area (after `tools/osm/fetch-areas.ts 9`) and writes draft recipes |
| `npx tsx tools/shot.ts 07 out.png --s 800 --camera 1` | developer screenshot of any district (dev or preview server running); `--look x,y,z,tx,ty,tz` for a free camera, `--tod`, `--weather` |
| `npm run assets:profiles` | traces the silhouettes of the reference sheets in `Cars models/` into `tools/blender/car_profiles.json` |
| `npm run assets:blender-cars` | builds the nine garage cars and three patrol cars (`assets/generated/cars/*.glb`) with headless Blender |
| `npm run assets:blender-mounted` | builds the mounted officer on a horse (`assets/generated/police/mounted.glb`) |
| `npm run assets:blender-vehicles` | rebuilds the four toy racers (headless Blender); `npm run assets:check-vehicles` validates them |
| `npm run assets:blender-landmarks` | rebuilds the ten hero landmark models (headless Blender) |
| `npm run assets:blender-props` | rebuilds the street props (Morris column, Wallace fountain, Métro entrance, lamp, plane tree, kiosk) with headless Blender; `npm run assets:check-props` validates them |
| `npm run assets:check-landmarks` | validates landmark .glb files against `docs/ASSET_SPEC.md` §3 |
| `npm run assets:facade-kit` | rebuilds the facade kit atlas (shopfronts, upper floors, night windows) from the generated sheets in `assets/incoming/higgsfield/facades/`, and the WebP files the game loads |
| `npm run assets:blender-peds` | rebuilds the eight pedestrians (headless Blender); `npm run assets:check-props` validates props and pedestrians |
| `npm run ship:check` / `ship:verify` / `deploy` | release readiness check, the built game in real Chrome under its production headers, and the Vercel upload: see [docs/LAUNCH_CHECKLIST.md](docs/LAUNCH_CHECKLIST.md) |
| `CONTACT_EMAIL=... npm run ship:crazygames` | a separate build in `dist-crazygames/` for CrazyGames (1,500-file limit): the map chunks are bundled into packs, no Support page; the Vercel build is not touched: see [docs/LAUNCH_CHECKLIST.md](docs/LAUNCH_CHECKLIST.md) section 6 |
| `npm run city:fetch -- --area pilot\|paris` / `city:build -- --area ...` / `city:render -- --glb ... --preview ...` | Open Paris (Phase 9): downloads IGN open data and builds the whole-city 3D model, then assembles and renders it in Blender: see [docs/PHASE9_PLAN.md](docs/PHASE9_PLAN.md) |
| `npm run i18n:export` | writes `docs/FRENCH_REVIEW.md` for a native French review |
| `npm run assets:sync` | copies model, liveries, facade kit, Draco decoder and test track into the game |

## Layout

```
apps/game/          Vite + Three.js client
packages/shared/    deterministic simulation, track schema, spline, autopilot (no DOM, no Three)
tools/              OSM district pipeline (tools/osm), recipes, asset scripts, Blender build scripts, diagnostics
data/derived/       baked districts (ODbL, derived from OpenStreetMap); data/raw is the git-ignored download cache
docs/               plan, asset spec, Higgsfield briefs, audio needs, asset log, phase reports
assets/incoming/    drop your Blender / Higgsfield / audio files here (they override placeholders)
assets/generated/   output of the Blender build script
```

## Replacing the placeholder art

- **Cars:** the models are built from the reference sheets by `tools/blender/build_cars.py` (spec: [docs/ASSET_SPEC.md](docs/ASSET_SPEC.md) section 5). To replace one, export it as `assets/incoming/blender/car_<id>.glb` with the same node names, then `npm run assets:sync`.
- **Liveries:** see [docs/HIGGSFIELD_BRIEFS.md](docs/HIGGSFIELD_BRIEFS.md).
- **Audio:** see [docs/AUDIO_NEEDS.md](docs/AUDIO_NEEDS.md).

## Licences

Playable now: **https://paname-rush.vercel.app**

| What | Licence |
|---|---|
| Source code (`apps/`, `packages/`, `tools/`, `e2e/`) | MIT, see [LICENSE](LICENSE) |
| Baked map data (`data/derived/`) | ODbL 1.0, © OpenStreetMap contributors, plus IGN RGE ALTI elevation under Licence Ouverte 2.0 |
| Art, models, textures, audio recipes, logo (`assets/`, `docs/screenshots/`) | All rights reserved unless a file says otherwise: you may look at them, not reuse them. Provenance of every asset is in [docs/ASSET_LOG.md](docs/ASSET_LOG.md) |

Full attributions are in [CREDITS.md](CREDITS.md). Please do not use the name "Fast and Notorious" or the logo for another product.
