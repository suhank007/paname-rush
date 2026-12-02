# Phase 6 report — meta, polish, city kit and toy-car garage

**Status: built and tested; waiting for you to play it.** After this phase: the native French review (as agreed), then **Phase 7 multiplayer (optional, I ask first)** and **Phase 8 ship (final)**.

## Try it

`npm run dev`, open http://127.0.0.1:5173. On the setup screen: **points** and the **daily challenge** at the top, **GARAGE** and **SETTINGS** buttons next to them. To test buying cars without grinding, set points in the browser console: `localStorage.setItem('paname.save', JSON.stringify({version:2, points:6000}))` and reload.

## What was built

| Step | What | Where |
|---|---|---|
| **6A Saves and progression** | One versioned save (v2). The old setup-only save (v1) is upgraded; a corrupt save is copied to a backup key, never erased; a save from a newer game is left alone. Points per race (position, laps, knock-outs, an arrest-free chaos bonus, a new best lap, rain, difficulty), stats, best laps, a **daily challenge** (same for everyone each UTC day: knock-outs, podium on a route, rain finish, hard finish, quick lap; 150 points plus a streak bonus), and a points breakdown on the finish screen | `packages/shared/src/meta/save.ts`, `apps/game/src/meta/store.ts` |
| **6B Toy-car garage** | **Four original die-cast-style toy racers** modelled in Blender (Montmartre Mini, Paname Rocket, Métro Muscle, Seine Streak; remodelled after this report, see `docs/ASSET_SPEC.md` section 4: 3,600 to 4,300 triangles each; four paints each, tinted at runtime). A garage screen with live 3D preview on a turntable, stats, buy with points, paints (three tuk-tuk liveries free, others 150 points), your choice saved. Each car has small tuning (about +-12 percent top speed, pick-up, grip, turning) applied to **your car only**; rivals always drive stock tuk-tuks. Driverless, so punch and kick slide a boxing glove out of the body. Vehicle spec v2 in `docs/ASSET_SPEC.md` section 4 | `tools/blender/build_toyracers.py`, `apps/game/src/ui/garage.ts`, `vehicle/tuktuk.ts` |
| **6C City kit** | A **facade kit atlas** (8 shopfronts with awnings and blank signboards, 4 plain and 4 balcony floor cells with shutters and flower boxes) chosen **in the shader** from the wall UVs: continuous balconies on the 2nd and 5th floors, a different shopfront per building, random lit windows at night, and **no extra triangles**. All 21 districts re-baked. Upgraded street furniture: pruned plane tree, Morris column, Art Nouveau Métro entrance (no RATP logo), Wallace fountain, Haussmann lamp | `world/textures.ts` (`facadeKit`), `world/districtWorld.ts`, `tools/osm/buildings.ts` |
| **6D Audio** | All synthesised in the browser: engine (electric whine for the tuk-tuk, buzzy motor for toy cars, pitch follows speed), tyre squeal, wind, rain, impacts, weapons, knock-outs, sirens (louder when close), pickups, UI, and a generated musette waltz. Master / effects / music sliders. The audio graph sleeps when paused or the tab is hidden | `apps/game/src/audio/engine.ts` |
| **6E Controls and polish** | **Gamepad** (standard mapping: left stick or D-pad, RT gas, LT brake, A nitro, LB drift, X punch, B kick, Y fire, RB swap, Start pause, rumble on impacts and knock-outs). **Touch controls** (steer, gas, brake, nitro, drift, fire, punch, kick, swap, pause; multi-touch; HUD rearranges; shown on touch devices, hidden once a pad is used). **Settings screen**: volumes, graphics (auto, high, low), touch on/off/auto, reduce shake, and a controls cheat-sheet whose key labels follow the keyboard layout (Z Q S D on a French keyboard) | `input/gamepad.ts`, `input/touch.ts`, `ui/settings.ts` |

## Quality gates

| Gate | Result |
|---|---|
| lint, typecheck | clean |
| `npm test` | **90 tests** pass (new: save migration and corruption, garage purchases, points and daily challenge, vehicle tuning, gamepad mapping, plus every earlier test, including the autopilot race on all 21 districts) |
| `npm run e2e` | **44 tests** pass in real Chrome (new: points and balance survive a reload, v1 save upgrade and corrupt-save backup, garage buy, drive and punch with a glove, settings persist, touch controls drive the car) |
| `assets:check-vehicles` | all four toy racers valid |
| Frame rate (this Mac) | 60 fps; 18e at CPU x4: 59 fps (min 52) |
| Draw calls / triangles, high | 100 to 131 calls, 181k to 197k triangles (limits 150 / 400k) |
| Draw calls / triangles, low (phone) | 57 to 72 calls in the perf run; every district 57 to 64 calls and ≤ 118k triangles in the e2e (limits 80 / 150k) |
| Initial JS | **254 kB** gzipped (limit 2 MB) |

Measured on this machine only. Nothing has been run on a real phone or a real controller.

## Things I decided that you may want to overrule

1. **The facade kit is a texture atlas, not 3D modules.** That is the version that costs no triangles and no extra draw calls on phones. Real modular geometry (dormers, chimneys, balcony slabs sticking out) would be a later upgrade, and your sheets (`docs/CITY_KIT_BRIEF.md`, "What to hand over") would drive it.
2. **Rivals and police stay tuk-tuks.** Only your car changes. Making rivals drive toy racers would mean a second instanced fleet.
3. **Prices:** 600 / 1,200 / 2,200 / 3,500 points for the four cars; a typical race pays 40 to 150. Easy to tune in `save.ts`.
4. **The daily challenge uses the device clock** (UTC day). A player can change their clock; fine for a free game with no prizes, and a server would own it in Phase 7.
5. **Street furniture stays where OpenStreetMap has it.** I did not add real cafés, benches or kiosks from OSM: a terrace does not fit in the 0.8 m of pavement beside the race barrier, so it would clip into the building.

## Known limits

- **Not verified by a human ear or hand:** the synthesised sound mix (levels, balance), the gamepad feel, and the touch layout on a real phone. Please test all three.
- Loading screens are still the single overlay (with a track loading indicator); no per-district tips or art yet.
- The toy racers are my first designs from the brief. They read as four distinct cars, but they are not final art.
- Audio is synthesised: fine as a stand-in, not a soundtrack.
- **French needs the native review** (now including the garage, settings, daily challenge and the shout lines).
- Ad slot, privacy page and deployment are Phase 8.

## Before the next step I need from you

1. Play it (garage, a few routes, rain, police) and tell me what feels wrong.
2. **Your reference sheets**, if you want them: the list is in `docs/CITY_KIT_BRIEF.md` ("What to hand over"). With a facade sheet I can re-skin every building; with toy-car and people sheets I can remodel the cars and pedestrians to match.
3. Go for the **native French review** (I will assemble every English and French string into one file for the reviewer).
4. Then: Phase 7 (multiplayer: yes or no) or straight to Phase 8 (ship).
