# ASSET_LOG — provenance and licence of every asset and dependency

Rule: only **CC0 / CC-BY** third-party assets, plus the owner's own work. Add a row in the same change that adds an asset. AI-generated assets: record tool, model, date, prompt and job ID.

## Own / generated assets

| Asset | Where | Made with | Author | Licence | Notes |
|---|---|---|---|---|---|
| `tuktuk.glb` (placeholder) | `assets/generated/tuktuk/` | `tools/blender/build_tuktuk.py` in Blender 5.1.2 | project owner (script written with Claude) | own | first-pass placeholder; replace with your Blender model, same node names (`docs/ASSET_SPEC.md`) |
| Livery atlases (9) + UV template | `assets/placeholder/liveries/`, `assets/generated/tuktuk/` | same script, procedural | project owner | own | placeholders for Higgsfield art |
| Road, cobble, pavement, kerb, barrier, facade, checker, smoke textures | generated at runtime | `apps/game/src/world/textures.ts` (canvas) | project owner | own | no files, nothing to attribute |
| Horn | generated at runtime | `apps/game/src/audio/horn.ts` (Web Audio oscillators) | project owner | own | |
| Favicon | `apps/game/index.html` (inline SVG) | hand-written | project owner | own | |
| Driver figures (player in a red beret and Breton shirt, rivals in 3 variants) | generated at runtime | `apps/game/src/vehicle/driver.ts` (three.js primitives) | project owner | own | no files, nothing to attribute |
| Rival names (Amélie, Baptiste, …) | `packages/shared/src/race/race.ts` | invented list of common French first names | project owner | own | |
| English and French UI text | `apps/game/src/i18n/i18n.ts` | written with Claude | project owner | own | French should be reviewed by a native speaker before launch |
| Countdown beeps | generated at runtime | Web Audio oscillators | project owner | own | |
| Toy racers `vehicle_montmartre_mini.glb`, `vehicle_paname_rocket.glb`, `vehicle_metro_muscle.glb`, `vehicle_seine_streak.glb` (+ .blend sources, atlas PNG) | `assets/generated/vehicles/` | `tools/blender/build_toyracers.py` in Blender 5.1.2 | project owner (script written with Claude) | own | original die-cast-style designs, no real brands, no Hot Wheels / Mattel marks; replace with your own models per `docs/ASSET_SPEC.md` section 4 Remodelled 2026-12-01 (v2: smooth shading, wheel wells, chrome detail, translucent glass with a baked cartoon driver silhouette); body shapes stay original and were not traced from the AI sheet `toycars.png`, which resembles real car shapes. |
| Facade kit atlas (8 shopfronts, 8 upper-floor cells) | generated at runtime | `apps/game/src/world/textures.ts` (`facadeKit`, canvas) | project owner | own | blank signboards, no real shop names or logos |
| Street furniture (plane tree, Morris column, Métro entrance, Wallace fountain, lamp) | generated at runtime | `apps/game/src/world/districtWorld.ts` (three.js primitives) | project owner | own | Art Nouveau Métro entrance is generic (no RATP logo) |
| Synthesised audio (engine, tyres, wind, rain, weapons, sirens, UI, a generated waltz) | generated at runtime | `apps/game/src/audio/engine.ts` (Web Audio) | project owner | own | no audio files, nothing to attribute |
| Landmark models `lm_arc_de_triomphe.glb`, `lm_moulin_rouge_windmill.glb`, `lm_sacre_coeur.glb`, `lm_eiffel_tower.glb`, `lm_notre_dame.glb`, `lm_opera_garnier.glb`, `lm_pont_alexandre_iii.glb`, `lm_bastille_column.glb`, `lm_obelisque_concorde.glb`, `lm_louvre_pyramid.glb` (+ .blend sources) | `assets/generated/landmarks/` | `tools/blender/build_landmarks.py` in Blender 5.1.2 | project owner (script written with Claude) | own | stylised, no text/logos; replace with your own models of the same names. Real-world IP notes in `docs/ASSET_SPEC.md` |
| Street props `prop_morris.glb`, `prop_fountain.glb`, `prop_metro.glb`, `prop_lamp.glb`, `prop_tree.glb`, `prop_kiosk.glb` (+ .blend sources) | `assets/generated/props/` | `tools/blender/build_props.py` in Blender 5.1.2, modelled by eye from the AI reference sheets `kit_props_street.png` and `kit_props_places.png` (see the AI-generated table below) | project owner (script written with Claude) | own | original low-poly designs in the style of Morris, Wallace and Guimard street furniture (public-domain design language); no text, logos or RATP marks; the Métro entrance has no "M" roundel |
| Pedestrians `ped_businessman.glb`, `ped_grandma.glb`, `ped_tourist.glb`, `ped_jogger.glb`, `ped_student.glb`, `ped_artist.glb`, `ped_waiter.glb`, `ped_child.glb` (+ .blend sources) | `assets/generated/peds/` | `tools/blender/build_peds.py` (shared helpers in `propkit.py`) in Blender 5.1.2, modelled by eye from the AI reference sheet `people_pedestrians.png` | project owner (script written with Claude) | own | original cartoon characters, vertex colours only, no text, no brand clothing, no real people |

## Third-party code that ships in the game

| Component | Version | Licence | Source |
|---|---|---|---|
| three | 0.187.0 | MIT | https://github.com/mrdoob/three.js |
| zod | 4.6.7 | MIT | https://github.com/colinhacks/zod |
| Draco decoder (served from `public/draco/gltf`, copied from three's examples) | bundled with three | Apache-2.0 | https://github.com/google/draco |

Development-only tools (not shipped): TypeScript, Vite, Vitest, ESLint, typescript-eslint, Playwright, tsx (all MIT or Apache-2.0).

## Third-party art / audio

None yet.

## AI-generated art (Higgsfield, 2026-12-01)

All generated with Higgsfield MCP, model `gpt_image_2_6` (OpenAI GPT Image 2.6 as hosted by Higgsfield), quality `high`, resolution `4k`, PNG, plan `pro`, 3.25 credits each (26 credits total, balance 600 to 574). Prompts are in `docs/CITY_KIT_PROMPTS.md` (style lock + one prompt per sheet; sheets 2 and 3 are re-rolls or variants as noted). **Status:** sheets A and B ship in the game as the facade kit atlas (see the derived-files table below); C, D and E are references for Blender remodelling and are not shipped. Licence: AI-generated, owner = project owner under Higgsfield's terms. **The project owner confirmed on 2026-12-01 that their Higgsfield plan allows commercial use of outputs** (their statement; the plan terms were not independently checked, so keep the plan's terms page with the launch paperwork in Phase 8). No real brands, logos or text appear on the sheets (checked by eye).

| Sheet | File | Job ID | Size | Notes |
|---|---|---|---|---|
| A shopfronts (take 1) | `assets/incoming/higgsfield/facades/kit_shopfronts_v1.png` | `192edd89-59dc-436f-b61e-3607009854ab` | 2560x3200 | 8 cells, 2x4 grid |
| A shopfronts (take 2) | `assets/incoming/higgsfield/facades/kit_shopfronts_v2.png` | `3348292c-b865-4954-ad25-b68c7b878cb5` | 2560x3200 | same prompt, richer ornament |
| B upper floors | `assets/incoming/higgsfield/facades/kit_upper_floors.png` | `6cfe3ed7-09c9-40f7-993d-6f87ed834fdb` | 3840x1648 | 8 cells, 4x2 grid |
| C1 street furniture | `assets/incoming/higgsfield/concept/kit_props_street.png` | `e38d0e2a-b4d4-4da6-ba87-b40e8f7fac66` | 3840x2160 | Morris column, Wallace fountain, Metro entrance, lamp, bench |
| C2 places and trees | `assets/incoming/higgsfield/concept/kit_props_places.png` | `8170d87e-b2cc-4e7d-b9bd-9715e9a38581` | 3840x2160 | bistro set, kiosk, bouquiniste box, plane tree, bin + bollard |
| D toy racers | `assets/incoming/higgsfield/concept/toycars.png` | `2ef57d75-eeea-490c-a90d-761caa40783c` | 3504x2336 | 4 cars x front/side/top/rear 3/4 |
| E1 pedestrians | `assets/incoming/higgsfield/concept/people_pedestrians.png` | `4aad8d03-2636-49c7-85f1-4eaecd23c41c` | 2336x3504 | 8 characters x front/side/back |
| E2 tuk-tuk drivers | `assets/incoming/higgsfield/concept/people_drivers.png` | `33e4b81b-5e02-4196-8bf8-3954d127c41f` | 3504x2336 | 3 drivers, seated, 3 views |
| Logo mark, rounded-square icon (used) | `assets/incoming/higgsfield/logo/logo_mark_icon.png` | `4b938c16-4066-4eb2-a655-def8b905c341` | 2048x2048 | `gpt_image_2_6`, high, 2k, 2026-12-02 (1.25 credits at 1k): a drifting yellow tuk-tuk in front of an Eiffel lattice, no text. The generator's transparent mode left soft holes; `tools/art/make-icons.ts` flattens them to the artwork's own green |
| Logo mark, circular badge (unused) | `assets/incoming/higgsfield/logo/logo_mark_badge.png` | `9ec40150-4761-4f02-8dc4-1e73c24e298e` | 2048x2048 | same model and day; not used (transparency artefacts across the cream field) |

## Elevation data

| Dataset | Where | Source | Licence | Notes |
|---|---|---|---|---|
| Ground heights for every district | `data/raw/<id>/elevation_*.json` (cache), baked into `track.json` and `terrain.bin` | IGN RGE ALTI® via the Géoplateforme altimetry service (`data.geopf.fr`), fetched 2026-12-01 onward | Licence Ouverte 2.0 (attribution required) | fallback: Copernicus DEM GLO-90 via Open-Meteo, "contains modified Copernicus data" |

## Map data

| Dataset | Where | Source | Licence | Notes |
|---|---|---|---|---|
| All 21 districts (streets, buildings, parks, water, furniture) | `data/derived/<id>/` (01–20 plus 08b) | OpenStreetMap via Overpass, data timestamps 2026-12-01 (recorded per district in `track.json` provenance) | ODbL 1.0 | derived database: publish under ODbL; attribution in game and CREDITS.md |
| Open Paris city model (Phase 9): buildings, roads, water, vegetation, 20 arrondissement outlines | `data/city/raw/` (cache), `data/city/glb/<area>/` (tiles), not in the repository | IGN BD TOPO® via Géoplateforme WFS (`data.geopf.fr/wfs/ows`, layers `BDTOPO_V3:batiment`, `troncon_de_route`, `surface_hydrographique`, `zone_de_vegetation`, `construction_surfacique`, `arrondissement_municipal`), fetched 2026-12-02 | Licence Ouverte 2.0 (attribution required) | `tools/city/fetch.ts`, `build.ts`; no Google data |
| Aerial photographs for the model | `data/city/ortho/18/` (cache), baked into each tile GLB, not in the repository | IGN BD ORTHO® via Géoplateforme WMTS (`data.geopf.fr/wmts`, `ORTHOIMAGERY.ORTHOPHOTOS`, zoom 18), fetched 2026-12-02 | Licence Ouverte 2.0 (attribution required) | the photographs are a texture of the model, not a map to trace |
| Ground heights for the model (25 m grid) | `data/city/elevation_<area>.json` | IGN RGE ALTI® via the Géoplateforme altimetry service | Licence Ouverte 2.0 | same service as the district tracks |
| Paris Open Data "Volumes bâtis" | not used | opendata.paris.fr | licence not yet confirmed (appears to be ODbL), so not used until checked | BD TOPO already covers buildings |


The hand-authored test circuit contains no map data.

Derived files that ship (built by `npm run assets:facade-kit`, `tools/art/slice-facade-kit.ts`; deterministic from the sheets above):

| File | Built from | Used by |
|---|---|---|
| `assets/generated/facade_kit/facade_kit.png` (2304x1536, copied to `apps/game/public/textures/` by `npm run assets:sync`) | A take 1 cells for bakery, residential door, greengrocer; A take 2 cells for café, pharmacy, florist, arcade, bistro; all eight B cells (cropped 3 % each side to the 3.6 m x 3.2 m proportion) | facade shader in `apps/game/src/world/districtWorld.ts` (ground floor = shopfront cell chosen by the building's variant; upper floors = plain or balcony cell) |
| `assets/generated/facade_kit/facade_kit_emissive.png` | the glass areas of the same cells (warm light for night) | same shader, night windows |
| `assets/generated/facade_kit/facade_kit.json` | cell sources and names | documentation |

Derived files from the logo (built by `npx tsx tools/art/make-icons.ts` and `tools/art/make-og.ts`): `apps/game/public/icons/{icon-512,icon-192,apple-touch-icon,favicon-64,favicon-32,logo-flat}.png`, and `apps/game/public/og.png` (1200 x 630 social preview: a gameplay screenshot, the logo and the title, composed in Chrome). The facade atlases ship as WebP (`facade_kit.webp` 341 kB lossy 0.92, `facade_kit_emissive.webp` 36 kB lossy 0.85), re-encoded from the PNGs above by `tools/art/to-webp.ts`.

## Studio ident (2026-12-02)

| Asset | Where | Made with | Author | Licence | Notes |
|---|---|---|---|---|---|
| Bivonix Studios logo (the "B" with a play button and a green dot) | `assets/brand/bivonix-logo.png` (original, 1080 x 1080); `apps/game/public/brand/bivonix-512.png` and `bivonix-192.png` (resized, 40-colour palette) | supplied by the project owner | the project owner (Bivonix Studios) | the owner's own trademark and artwork; all rights reserved; not under the repository's MIT licence | shown in the opening ident, on the stage screen, in the credits note |
| Studio voice line, "Bivonix Studios." (2.3 s, male American) | `assets/brand/bivonix-voice.mp3`, copied to `apps/game/public/audio/bivonix-voice.mp3` | ElevenLabs text to speech, model `eleven_v4`, voice "Mike W" (`PeBp0Rr6ERdGp7q7ZHZI`), 1 take, 59 credits (about 2 US cents), flow `LeJnzspJSfDNHnXZhAs5`, prompt `[confident, deep, low and cinematic, slow] Bivonix Studios.` (the owner first asked for a female voice, then asked for the male one only: the studio ident stays male) | generated for this game | covered by the owner's ElevenLabs plan (confirm that plan allows commercial use and that the chosen voice may be used commercially, as with the Higgsfield plan) | the pronunciation of "Bivonix" was not listened to by Claude; the owner should play it and say if it needs a phonetic respelling |
| Boom, whoosh and shimmer under the voice | `AudioEngine.playIdent` in `apps/game/src/audio/engine.ts` | synthesised in code (Web Audio) | this project | MIT | no sample used |

## Spoken French lines (2026-12-02)

72 lines (`apps/game/src/i18n/shouts.ts`: six categories, each with six family and six strong lines) spoken by six French voices and shipped as `apps/game/public/audio/shouts/<category>.<family|strong>.<0-5>.mp3` (mono, 64 kbit/s, 1.0 MB in all). Made with ElevenLabs text to speech, model `eleven_v4`, flow `w5p81b0zu9ZskDSvQfm6`, 24 takes of three lines each (about 2,480 characters of the owner's monthly allowance), cut line by line at the word timestamps the service returns (`tools/voices/cut-shouts.py`, cut times in `assets/voices/cuts.json`, raw takes in `assets/voices/raw/`, session ids in `assets/voices/sessions.json`). Each category has a male voice for lines 0-2 and a female voice for lines 3-5:

| Category | Lines 0-2 (male) | Lines 3-5 (female) |
|---|---|---|
| bystander, wrongWay | Romain (`IcwCKufwWtWEBFbnNWbF`) | Léa (`wfDtV888aGZ8ogLCfmeT`) for bystander, Aurélie (`qaBJ6hBx6hjpiLFDX16U`) for wrongWay |
| near | Julien (`5iqSFfrXyOVzS8uFpMB7`) | Aurélie |
| rival | Julien | Léa |
| police, busted (the officers) | Benoît (`Om0Rk6FnvoV02akbMPq4`) | Camille (`hDH6b8TXNUAEmwSgWIz5`) |

All six are library voices of the owner's workspace; licence follows the owner's ElevenLabs plan (confirm that it allows commercial use and the use of these library voices in a shipped game). Delivery tags such as `[shouting, angry]` were set per category. The strong lines contain French profanity (putain, connard, abruti, crétin, merde, bordel) and no slurs, as agreed in Phase 5; the recordings need the native French review in `docs/FRENCH_REVIEW.md` like the text does.


## Cars, patrol cars and the mounted officer (2026-12-03)

| Asset | File | Made with | By | Licence | Notes |
|---|---|---|---|---|---|
| Nine garage cars and three patrol cars | `assets/generated/cars/car_*.glb` (source `tools/blender/build_cars.py`, `tools/blender/extract_profiles.py`, `tools/blender/car_profiles.json`) | Blender 5.1 (procedural: silhouettes traced from the owner's reference sheets, lofted bodies, projected decals) | generated for this game from the project owner's own reference sheets in `Cars models/` and `Cars models/Blender images/` | all rights reserved by the owner; not under the repository's MIT licence | The sheets show real cars (Dodge, Chevrolet, Mitsubishi, Nissan, Toyota, Peugeot, Renault shapes). No badges, logos or lettering are modelled and the in-game names are generic, but the shapes are close to real cars: confirm the legal position before commercial use. |
| Mounted officer on a horse | `assets/generated/police/mounted.glb` (source `tools/blender/build_mounted.py`) | Blender 5.1 (procedural) | generated for this game from the owner's "Paris Mounted Patrol" sheet | all rights reserved by the owner | cartoon: a stunned officer sits dazed with stars; nobody is hurt |
| Machine-gun turret and rocket pod | part of every car GLB (`turret`, `launcher`) | Blender | generated for this game from the owner's concept picture | all rights reserved by the owner | the picture shows a roof gun, a hazard-striped rocket pod, star-trail rockets and explosions |
| Gun, hit, police shot and horse sounds | `AudioEngine.play` (`gun`, `ping`, `hit`, `copshot`, `neigh`) | synthesised in code (Web Audio) | this project | MIT | no sample used |
