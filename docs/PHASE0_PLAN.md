# Paname Rush — Phase 0 Plan

Status: **DRAFT, awaiting approval.** No game code exists yet. Working title only (a quick web search found no existing game with this name; that is not a trademark clearance).

Contents: 1. Where I'd change the brief · 2. Architecture decisions · 3. Repo structure · 4. Track data format · 5. District pipeline · 6. Performance budgets · 7. Phases and exit gates · 8. Quality gates and testing · 9. Assumptions · 10. Questions · 11. Risks

---

## 1. Where I'd change the brief (you asked me to be direct)

| # | Brief says | Problem | Proposal |
|---|---|---|---|
| 1 | Route "on real streets" | Real Paris streets are 8–12 m wide with 90° corners and one-way sections. Eight cars drifting on that is unplayable. | Keep the real street *course*, but use a **gameplay width of 14–20 m**, smooth corners to a minimum radius, and block side streets with *"route barrée"* barriers and invisible walls. Landmarks stay true-scale. |
| 2 | "One script per arrondissement" | A script gives a *candidate* route. Fun needs a human pass (corner sequence, length, landmarks in view). | Each district gets a hand-curated **route recipe** (waypoints + landmark list). The script does the pathing, smoothing and baking. Re-running the script never loses hand edits, because overrides live in the recipe. See §5. |
| 3 | Download OSM "per arrondissement" | Arrondissements are 1.5–16 km². We only race a 1–2 km route. | Bake only a **corridor of about 250 m on each side** of the route (about 2–4k buildings), not the whole district. This keeps downloads, memory and draw calls small. |
| 4 | Multiplayer "client-side prediction" in Phase 7 | Prediction only works if client and server run the *same* deterministic simulation. Retrofitting that is painful. | The vehicle sim is a **pure, fixed-step, deterministic TS package** with no Three.js or DOM, from Phase 1. The AI, the player and the test autopilot all produce the same `InputFrame`. |
| 5 | Voice chat via WebRTC | Needs a TURN server (ongoing cost), moderation, and child-safety handling, for a casual browser racer. | **Drop it or defer it indefinitely.** Use text chat plus quick-chat emotes. Decide at the Phase 7 gate. |
| 6 | Host on Vercel/Cloudflare Pages | [Vercel's Hobby plan is non-commercial only](https://vercel.com/docs/limits/fair-use-guidelines); an ad slot makes this commercial. | Default to **Cloudflare Pages** for the static game and Fly.io for Colyseus. Vercel Pro also works if you prefer it. |
| 7 | Draco + single atlas | Draco shrinks download, not GPU memory. Mobile VRAM is the real limit. | Keep Draco for models. Add **KTX2/Basis texture compression** for atlases (build step via `gltf-transform`). Meshopt is an acceptable alternative for the tuk-tuk because its decoder is far smaller. |
| 8 | Howler.js | Engine/tyre/rain audio needs pitch and layer-crossfade control. | Use a thin **Web Audio wrapper** (still fine to add Howler for music/UI if useful). |
| 9 | "Weapon" and "police chase" | Casual-game portals (CrazyGames, Poki, etc.) restrict violent content, and French police liveries are real insignia. | Theme weapons as **non-violent** (confetti cannon, pigeon burst, croissant slowdown) and use a **generic** city police car with no real insignia. Your call, see Q5. |
| 10 | "60 fps on mid-range laptop" gate | CI is headless (software GL) and this dev machine is faster than "mid-range". | CI checks correctness only. FPS is measured with `npm run perf` on real GPU, **with 4× CPU throttle and a render-scale knob**, plus a real-phone check by you. I will say exactly how each number was measured. |
| 11 | OSM attribution screen | [ODbL](https://opendatacommons.org/licenses/odbl/) share-alike applies to *derived databases*. Our baked track and footprint data is one. | Publish the derived geodata (`data/derived`, track JSON) under ODbL with the attribution screen and `/CREDITS.md`. The game's rendered output is a "produced work" (attribution only). Not legal advice; a lawyer should glance at this before monetising. |
| 12 | Hero landmarks | Real-world IP risk: I. M. Pei's Louvre Pyramid (copyrighted; France has no commercial freedom of panorama), the Eiffel Tower **night lighting** (widely reported to be copyrighted), "Moulin Rouge" (trademark), RATP/Métro logos. | Stylise heavily, **no brand signage or logos**, static warm glow instead of the Eiffel sparkle show. Get a legal check before launch. |

---

## 2. Architecture decisions

**Stack (as specified):** TypeScript strict + Three.js + Vite, npm workspaces. Vitest (unit), Playwright (smoke), ESLint flat config, Zod (track schema, source of truth for types). Versions are resolved with `npm view` at Phase 1 and pinned in the lockfile.

**Deterministic sim, separated from rendering**
- `packages/shared/src/sim`: fixed step at **60 Hz**, `InputFrame = {steer, throttle, brake, drift, nitro, fire}` (quantised), seeded RNG, no `Date.now()`, no DOM, no Three.js. An ESLint `no-restricted-imports` rule enforces this.
- Renderer interpolates between the last two sim states, so frame rate and sim rate are independent.
- AI drivers, the human, and the Playwright **autopilot** (`?autopilot=1&seed=…`) all emit `InputFrame`. The autopilot is what makes "finish one lap without a human" testable.

**Vehicle model (arcade, no rigid body):** body-frame longitudinal speed `u` and lateral speed `v`; slip angle `β = atan2(v, u)`. Lateral grip pulls `v` towards 0. **Drift** lowers rear grip and raises yaw authority, so β builds. Drift charge ∝ |β|·speed, released as a short boost. Front-wheel steering with a rear-axle grip bias gives the three-wheeler understeer/oversteer character. Body roll is visual only. Surfaces (asphalt, cobble *pavé*, tram rails, wet) change the grip coefficient.

**Rendering approach**
- World geometry is **baked at build time**, never extruded at runtime: per-chunk merged meshes (128 m grid), facade atlas, instanced props.
- One district resident at a time. District load = one manifest + a few chunk files, loaded behind a loading screen. Fog and camera far plane hide pop-in.
- Haussmann look: facade atlas tiles (limestone, shopfront ground floor, continuous balconies on 2nd and 5th floors, windows), zinc mansard roof geometry with instanced dormers and chimneys, per-building tile/height attributes.
- Weather and time of day are uniform/lighting presets, not separate asset sets. Rain = GPU point/line particles plus a wetness term in the road material. Night = baked-emissive window texture plus a limited pool of real lights (street lamps are emissive sprites and a few pooled point lights, not one light per lamp).
- Mobile: no real-time shadows (blob shadow decals), DPR cap with dynamic resolution, no SSAO, optional bloom only on high tier.

**Persistence:** `localStorage` key `paname.save`, `{version, ...}`, ordered migrations `v1→v2…`, defensive parse (corrupt save falls back to defaults and backs up the bad blob). Daily challenge is seeded from the UTC date (deterministic, no server).

---

## 3. Repo structure (proposed)

```
paname-rush/
├─ apps/
│  ├─ game/                 Vite + TS client
│  │  ├─ src/
│  │  │  ├─ core/           loop, clock, event bus, config, quality tiers
│  │  │  ├─ render/         renderer, camera rigs, sky/lighting, weather, water, post
│  │  │  ├─ world/          track loader, district streaming, chunks, props, landmarks
│  │  │  ├─ vehicle/        tuk-tuk visual (placeholder builder + glTF loader), liveries
│  │  │  ├─ input/          keyboard, gamepad, touch, rebinding → InputFrame
│  │  │  ├─ race/           race state, laps, checkpoints, standings, wrong-way
│  │  │  ├─ ai/             rival drivers, difficulty tiers, rubber-band, avoidance
│  │  │  ├─ systems/        weapons, pickups, police
│  │  │  ├─ audio/          Web Audio engine/tyre/rain/ambience/music buses
│  │  │  ├─ ui/             HUD, minimap, menus, garage, attribution screen
│  │  │  ├─ meta/           points, unlocks, daily bonus/challenges
│  │  │  └─ save/           versioned schema + migrations
│  │  └─ public/            models/, textures/, audio/, districts/<nn>/
│  └─ server/               Colyseus (Phase 7; README stub only until then)
├─ packages/
│  └─ shared/               NO DOM, NO three
│     └─ src/{sim,track,math,rng,net}/   vehicle sim, spline, track schema, RNG, net messages
├─ tools/                   Node scripts (tsx)
│  ├─ osm/                  fetch, project, route, smooth, buildings, props, walls, validate
│  ├─ recipes/              08.json, 18.json, … one curated recipe per arrondissement
│  └─ build-district.ts     `npm run district -- 08`
├─ data/
│  ├─ raw/                  cached Overpass JSON + manifest (gitignored)
│  └─ derived/              ODbL-licensed baked geodata (committed or LFS)
├─ assets/incoming/         drop folders: blender/, higgsfield/{concept,liveries,facades,skyboxes,ui,logo,trailer}/, audio/
├─ docs/                    PHASE0_PLAN.md, ASSET_SPEC.md, HIGGSFIELD_BRIEFS.md, AUDIO_NEEDS.md, ASSET_LOG.md
├─ e2e/                     Playwright smoke + perf scripts
├─ .github/workflows/       ci.yml (lint, typecheck, unit, build, e2e)
├─ CREDITS.md               OSM + every third-party asset with licence
└─ package.json             npm workspaces; scripts: dev, build, lint, typecheck, test, e2e, perf, district
```

Note: the current folder path contains a **double space** (`AI video  Editor`). All scripts will quote paths, but if you want zero risk, put the repo at a space-free path.

---

## 4. Track data format

Gameplay and rendering data are **separate files**, so the Phase 7 server loads only the small gameplay file.

```
public/districts/08/
├─ track.json            gameplay: spline, widths, surfaces, gates, grid, pickups, collision, landmark slots  (~50–150 KB)
├─ world.manifest.json   render: chunk index, atlas refs, prop instance tables
├─ chunks/c_{ix}_{iz}.bin  quantised merged geometry (optionally meshopt/Draco)
└─ minimap.json          simplified road/water/park polylines for the HUD minimap
```

**Conventions:** units are metres. Local tangent plane around `origin` (equirectangular, error under 0.1 m over a few km). **x = east, y = up, z = south** (so −z is north and matches Three.js "forward"). `s` is arc length along the centreline in metres, starting at the finish line. `lat` is lateral offset from the centreline in metres (positive = right of travel).

`track.json` (abridged, `schema` is a major-versioned string; the loader migrates old versions):

```jsonc
{
  "schema": "paname.track/1",
  "id": "08-champs-elysees",
  "arrondissement": 8,
  "name": "Champs-Élysées & Étoile",
  "mode": "loop",                          // "loop" | "p2p"
  "lengthM": 1834.2,
  "origin": { "lat": 48.8738, "lon": 2.2950, "elevM": 35.0 },

  "spline": {
    "type": "catmull-rom-centripetal",
    "closed": true,
    "points": [
      { "p": [0.0, 0.0, 0.0], "w": [8.0, 8.0] },      // left/right drivable half-width
      { "p": [24.5, 0.0, -3.1], "w": [8.0, 8.0] }
    ]
  },
  "surfaces": [                             // arc-length ranges, default "asphalt"
    { "s0": 410, "s1": 520, "type": "cobble" },
    { "s0": 900, "s1": 940, "type": "tram" }
  ],

  "finish": { "s": 0 },
  "grid": { "slots": 8, "rowSpacingM": 7, "lateralOffsetsM": [-2.5, 2.5] },
  "checkpoints": [ { "s": 300 }, { "s": 700 }, { "s": 1200 }, { "s": 1600 } ],

  "pickups": [ { "kind": "nitro", "s": 220, "lat": -3.0 }, { "kind": "nitro", "s": 640, "lat": 2.5 } ],

  "collision": {                            // 2D, top-down; height comes from the spline
    "walls":   [ { "pts": [[x, z], [x, z]], "closed": false } ],
    "circles": [ { "x": 12.0, "z": -40.0, "r": 0.6 } ],       // bollards, lamp posts, trees
    "boxes":   [ { "x": 0, "z": 0, "hx": 1, "hz": 2, "rot": 0.3 } ]
  },

  "ai": { "hints": [ { "s0": 1100, "s1": 1180, "speedCap": 38 } ] },   // overrides only; baseline derived from curvature

  "landmarks": [
    { "id": "arc-de-triomphe", "model": "landmarks/arc_de_triomphe.glb",
      "pos": [x, y, z], "rotY": 0.0, "scale": 1.0, "hero": true }
  ],
  "environment": { "weather": ["clear", "rain"], "time": ["morning", "sunset", "night"] },

  "assets": { "world": "world.manifest.json", "minimap": "minimap.json" },
  "provenance": {
    "osmSnapshot": "2026-11-15T00:00:00Z",
    "queryHash": "sha256:…", "recipe": "tools/recipes/08.json", "recipeHash": "sha256:…",
    "generator": "0.1.0",
    "attribution": "© OpenStreetMap contributors (ODbL)"
  }
}
```

Design notes:
- **Checkpoints, grid, pickups use `s` + `lat`**, not world XYZ, so they stay valid if the spline is re-smoothed.
- The runtime and the server build the same arc-length lookup table from `spline` using shared code. Nothing numeric is baked into the JSON that could drift from the sim.
- **P2P tracks:** loops are the default. Where a loop is impossible, we add a short connector through adjacent streets. A true point-to-point is the fallback, with a fade-cut back to the start for extra laps.
- `extensions: {}` is reserved for Phase 5+ data (police route hints, weapon pickups) without a schema-major bump.
- Zod schema lives in `packages/shared/src/track`; types are inferred; a JSON Schema is exported for editors and docs. The pipeline's output is validated against it, and so is every load in dev.

**Route recipe** (`tools/recipes/08.json`), the hand-authored input to the pipeline:

```jsonc
{
  "arrondissement": 8, "id": "08-champs-elysees", "mode": "loop",
  "targetLengthM": [1400, 2000],
  "waypoints": [ { "lat": 48.8738, "lon": 2.2950, "note": "Étoile, start/finish" }, { "lat": 48.8689, "lon": 2.3125, "note": "Rond-Point" } ],
  "gameplay": { "widthM": [14, 20], "minRadiusM": 14, "blockSideStreets": "barriers" },
  "landmarks": [ { "id": "arc-de-triomphe", "model": "landmarks/arc_de_triomphe.glb", "lat": 48.8738, "lon": 2.2950 } ],
  "overrides": { "surfaces": [], "pickups": [], "removeBuildings": [], "extraWalls": [] }
}
```

---

## 5. District pipeline (`npm run district -- 08`)

Deterministic: seeded RNG derived from `hash(recipe + osmSnapshot)`, sorted iteration, no clocks. The same inputs must produce **byte-identical output**, and a test checks this.

| Stage | What happens |
|---|---|
| 1. Fetch | Overpass queries (roads, buildings, landuse/parks, water, landmark and prop tags) for the route's bounding corridor. Responses are cached under `data/raw/<nn>/` with a manifest (query, timestamp, sha256). `--offline` replays the cache. The OSM snapshot date is recorded in `provenance`. |
| 2. Project | lat/lon to local metres (§4). |
| 3. Route | Build a drivable graph, A* between recipe waypoints, stitch, close the loop. |
| 4. Smooth | Simplify (Douglas–Peucker), fit a curvature-limited spline (min radius), resample for even spacing. |
| 5. Widen | Assign width from OSM `width`/`lanes` or default, then widen to gameplay width. Subtract intruding footprints (push the building line back rather than narrow the road). |
| 6. Buildings | Footprints within the corridor (handles multipolygons/courtyards). Height from `height`, then `building:levels`, else default 6 levels. Classify Haussmann vs plain (levels ≥ 5, street-aligned block, parcel shape). Extrude, add mansard roofs, assign atlas tiles, merge per chunk, quantise. |
| 7. Ground | Parks, plazas, water (Seine as a plane with banks and quay walls). Triangulated with `earcut`. |
| 8. Props | Trees (`natural=tree` plus avenue rows), lamp posts, Morris columns (`advertising=column`), Wallace fountains (drinking-water heuristics), Métro entrances (`railway=subway_entrance`), café terraces, bollards, barriers. Instanced. |
| 9. Gameplay | Collision walls from the corridor edge, checkpoints, grid, nitro pickups, AI speed profile. |
| 10. Validate | Schema; loop closes; min width and min radius; no self-overlap; wall coverage; no gap in the corridor; size budgets (§6). Emits `report.json` plus a **top-down SVG preview** for review without launching the game. |
| 11. Emit | `apps/game/public/districts/<nn>/…` |

Elevation (Montmartre, Belleville, Buttes-Chaumont) is a separate optional stage that bakes a height ribbon along the spline (Q4).

Geometry libraries I'd evaluate in Phase 3 (all permissive, each logged in `CREDITS.md`): `earcut` (triangulation), `polygon-clipping` or Clipper2 (offset/boolean), `@turf/*` (selected helpers only).

---

## 6. Performance and size budgets

| Budget | Target |
|---|---|
| Initial JS (gzipped) | **< 500 KB internal target** (your cap: 2 MB). Three.js tree-shaken, everything else lazy. |
| Per-district download | **≤ 5 MB** (target 3 MB), lazy-loaded, one district resident at a time |
| Desktop frame | 60 fps, ≤ 150 draw calls, ≤ 400k visible tris |
| Phone frame | 30+ fps, ≤ 80 draw calls, ≤ 150k visible tris, DPR cap ~1.5 with dynamic resolution, no real-time shadows |
| Texture memory | Facade atlas 2048² in KTX2; liveries share one atlas per model |
| Tuk-tuk / landmark | < 15k / < 30k tris, one atlas each, Draco (your spec) |
| Per-frame GC | No allocations in the sim/render hot path (pooled vectors) |

---

## 7. Phases and exit gates

Every phase also meets the global quality gates in §8. Each phase = one GitHub issue, one branch, small commits, one PR with a test plan and screenshots/GIFs. I stop at the end of each phase and wait for your approval.

| # | Phase | Deliverable | Phase-specific exit gate | Size |
|---|---|---|---|---|
| 0 | Plan | This document | Your approval and answers to §10 | S |
| 1 | Prototype | Repo scaffold + CI; shared deterministic sim; hand-built test track **written in the real `track.json` format** (so Phase 3 swaps data, not code); code-built placeholder tuk-tuk with the named nodes from `ASSET_SPEC.md`; drift + nitro; 4 camera modes (chase, far, hood, top-down); keyboard; autopilot hook; `ASSET_SPEC.md`, `HIGGSFIELD_BRIEFS.md`, `AUDIO_NEEDS.md`, `assets/incoming/` | 60 fps desktop; sim unit tests; Playwright autopilot completes one lap of the test track with 0 console errors (lap detection is test-only here; the real race loop is Phase 2) | M |
| 2 | Race loop | Laps, checkpoints, 7 AI rivals, standings, HUD, finish screen, pause, restart | Headless sim test: 8 cars finish a 3-lap race deterministically; same seed gives same standings | M |
| 3 | OSM pipeline | Pipeline stages 1–11 for **8e and 18e**, buildings and props; first real-looking vertical slice | Re-run gives byte-identical output; validator passes; both districts playable; budgets measured and reported | XL |
| 4 | Content scale | Recipes + bakes for all 20; hero-landmark slots (placeholders until your Blender models arrive); weather, time of day, rain, night | 20/20 pass validator; lazy-load works; per-district playtest checklist ticked; gate on frame budget | XL |
| 5 | Systems | Weapons, nitro pickups, police chase, wrong-way warning, minimap, difficulty tiers | Systems covered by sim tests; AI tiers measurably different (lap-time spread) | L |
| 6 | Meta + polish | Menus, garage/liveries, points/unlocks, daily bonus/challenges, audio mix, gamepad + touch, settings, saves, loading screens, mobile pass | Save migration tests; gamepad/touch manual matrix; **phone perf pass (you test on a real device)** | XL |
| 7 | Multiplayer | **Decision gate: I ask you first.** If yes: Colyseus rooms, 4-digit PIN rooms, matchmaking to 8, prediction, text chat | Two-client test; prediction reconciliation under simulated latency | XL |
| 8 | Ship | Ad-slot stub only, privacy page, credits/attribution, deploy, README | Fresh-clone build works; Lighthouse sanity; ODbL/credits checklist | M |

**Recommendation:** after Phase 3 (before the 18-district scale-up), publish the two-district build as a playable preview and check that the loop is actually fun. If it isn't, fix it while only two districts have to change.

---

## 8. Quality gates and testing

- `npm run build` and `npm run lint` clean; `tsc --strict` plus `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`.
- **Vitest:** sim determinism, spline/arc-length, track schema validation, save migrations, pipeline geometry helpers.
- **Playwright smoke:** load, start race (or autopilot lap in Phase 1), no `console.error`/uncaught errors, progress reached via a debug hook (`window.__paname`, dev/test builds only).
- **CI:** GitHub Actions, headless Chromium with software GL. **CI proves correctness, not framerate.**
- **Perf:** `npm run perf` records frame times against the budgets in §6 and writes a report. I will state the measurement conditions every time (this Mac is faster than your "mid-range laptop" target, so I throttle and cross-check with the render-scale knob; the phone number needs your device).
- Secrets: none required until Phase 7/8. `.env*` gitignored. Large binaries via Git LFS (not installed here yet; `brew install git-lfs` when the first big asset lands in Phase 3).
- Licence log: `docs/ASSET_LOG.md` and `/CREDITS.md` updated in the same PR as any asset or dependency that needs attribution.

---

## 9. Assumptions (correct me)

1. Repo root is this folder; I will `git init` here and create a GitHub repo (`gh` is authenticated as `suhank007`, SSH).
2. npm workspaces (not pnpm), so `npm run build` / `npm run lint` work as written.
3. Node 22 / npm 10 are the baseline (what is installed).
4. "Mid-range phone" means roughly a 2021-class device (Pixel 6a / iPhone 11 level), and you can test on one.
5. UI language is English at first, with all strings behind i18n keys; French is added in Phase 6.
6. Assets you create in Blender or generate with Higgsfield Pro are yours to ship commercially (please confirm your Higgsfield plan terms permit this; AI-generated imagery also has uncertain copyright status in some jurisdictions).
7. I do not call Higgsfield. I write briefs, you generate, you drop files in `assets/incoming/`.
8. Missing tools (`osmium`, `gltf-transform`, `toktx`, `git-lfs`, Blender CLI) are not needed until Phase 3+. The OSM pipeline is Node-only (Overpass), so no GDAL/osmium. `gltf-transform` comes in as an npm dev dependency.
9. A Blender MCP is available in this environment. If you want, I can inspect or validate your exports through it, but you remain the author of the models.
10. 4-digit PIN rooms are friend-room convenience, not security.

---

## 10. Questions (each has a default; reply "go" to accept all)

1. **GitHub:** repo name and visibility? *Default: private repo `paname-rush` under `suhank007`, made public at Phase 8 (derived OSM data must be published under ODbL when the game ships).* May I run `git init`, create the repo, open the Phase 0 issue and a Phase 0 PR with these docs?
2. **Route authoring:** curated recipes with automatic pathing, or fully automatic? *Default: curated. I propose waypoints plus an SVG preview for 8e and 18e; you approve or edit. The other 18 follow the same flow in Phase 4.*
3. **Gameplay scale:** widen roads to 14–20 m (true-scale landmarks)? *Default: yes.*
4. **Elevation:** add a height ribbon for 18e/19e/20e? *Default: flat in Phase 3, height ribbon for hilly districts in Phase 4. Source would be IGN RGE ALTI under Licence Ouverte 2.0, which is open and attribution-based but not literally CC-BY; your "CC0/CC-BY only" rule needs a ruling.*
5. **Weapon and police theming:** non-violent weapons (confetti, pigeons, croissant slowdown) and a generic police car? *Default: yes.*
6. **Hosting:** Cloudflare Pages + Fly.io (default) vs Vercel Pro + Fly.io?
7. **Plan changes in §1:** any of #1–#12 you want reversed? Biggest ones: drop voice chat (#5), deterministic shared sim (#4), corridor-only baking (#3).

---

## 11. Risks

| Risk | Mitigation |
|---|---|
| Phase 3–4 content cost is the schedule risk (20 routes × tuning × landmark integration) | Curated recipes, validator + SVG preview, vertical-slice check after Phase 3 |
| OSM height and building data is patchy in places | Defaults plus recipe overrides; hand-fix list per district |
| Haussmann look from procedural geometry can look samey | Facade atlas variants, per-building tint/tile randomisation, landmarks and prop density per district |
| Mobile performance | Budgets enforced in the validator; quality tiers from Phase 1 |
| Legal (landmarks, trademarks, ODbL, AI-asset terms) | §1 #11–12; log everything; legal glance before monetising |
| Overpass rate limits | Cached snapshot, `--offline` mode, single polite request per district |
| Single-developer scope | Phase gates, vertical slice, voice chat dropped |
