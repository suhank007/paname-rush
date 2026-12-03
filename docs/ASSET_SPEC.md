# ASSET_SPEC — Blender → glTF for Paname Rush

Applies to the **tuk-tuk** and all **hero landmarks**. If an export follows this document it drops into the game with no code changes. The game ships a code-built placeholder tuk-tuk, so nothing blocks on art.

---

## 1. Global rules (every model)

| Rule | Value |
|---|---|
| Unit scale | **1 Blender unit = 1 metre**, scene Unit Scale = 1.0 |
| Up axis in file | **+Y up** (glTF default; export option "+Y Up" ON) |
| Facing | The model's front faces **−Y in Blender** (nose toward you in Front view, numpad 1). After export this is glTF **+Z**, the glTF spec's "front". The game treats +Z as forward and +X as the vehicle's **left**. |
| Transforms | **Apply all transforms** (Ctrl-A → All Transforms) on every mesh: location irrelevant (origins are defined below), rotation 0, scale 1. Pivot empties keep their location. |
| Format | **.glb** (binary glTF 2.0) |
| Compression | **Draco** mesh compression (export option ON; level 6, default quantisation). The atlas PNG is **embedded in the .glb**; the build converts textures to KTX2 for mobile GPU memory later. |
| Textures | **One texture atlas per model**, baseColor only (+ factor-based roughness/metallic). Power-of-two: 2048² (tuk-tuk, big landmarks) or 1024² (small landmarks). **No baked lighting or shadows**: the game lights the model. |
| UVs | One UV set (`UVMap`), all islands inside 0–1, ≥ 8 px padding at 2048², no overlapping islands except mirrored identical parts. |
| Animations | **None.** The game rotates named nodes itself (wheels, steering). No shape keys, no armatures. |
| Lights / cameras | None in the export. |
| Normals | Smooth shading with sensible hard edges. No flipped faces, no non-manifold geometry, no loose vertices. |
| Style | **Low-poly stylised**, chunky readable silhouettes, not photoreal. |
| Cleanup | Delete hidden/unused meshes, unused materials and data blocks (File → Clean Up → Purge). |

### Glossary: naming convention
All node and material names are lowercase `snake_case`. Names below are **exact**; the game looks nodes up by name.

---

## 2. The tuk-tuk

### 2.1 Budget and size

| | Target | Hard limit |
|---|---|---|
| Triangles | 6,000–10,000 | **15,000** |
| Overall size (L × W × H) | ≈ 2.8 × 1.4 × 1.75 m | ±10% |
| Wheelbase | ≈ 1.95 m | |
| Rear track (hub to hub) | ≈ 1.25 m | |
| Wheel radius | ≈ 0.30 m (front and rear) | |
| Materials | ≤ 7 (all sample the same atlas) | |
| Texture | 1 atlas, 2048² | |

Three wheels: **one front, two rear**. Open sides, a cloth canopy over the passenger bench, a small windshield (mesh only, no transparency needed beyond `mat_glass`), handlebar-style steering (front fork turns), compact electric motor housing at the rear.

### 2.2 Node hierarchy (exact names)

```
tuktuk                         Empty. ORIGIN: on the ground, centred between the front contact patch
│                              and the rear axle midpoint (centre of wheelbase), on the centreline.
├─ body                        Mesh. Chassis, floor, bench, canopy frame + cloth, fenders, motor housing,
│                              lights' housings. Origin at the same point as `tuktuk` (ground, centre).
├─ steer_pivot                 Empty at the top of the front fork (the steering axis). Local +Y is the
│  │                           steering axis. The game rotates this node about Y to steer.
│  └─ wheel_front              Mesh (tyre + rim). ORIGIN = hub centre. Spins about local X.
├─ wheel_rear_L                Mesh. ORIGIN = hub centre on the LEFT side (+X). Spins about local X.
└─ wheel_rear_R                Mesh. ORIGIN = hub centre on the RIGHT side (−X). Spins about local X.
```

The front fork/handlebar geometry belongs **inside `steer_pivot`'s children** so it turns with the wheel. Put it in a mesh named `fork` as a sibling of `wheel_front` under `steer_pivot`.

**Wheel local axes:** each wheel's rolling axis must be local **X** (rotating the node about X makes it spin). Model the wheel so its rotation axis aligns with X before applying transforms.

### 2.3 Optional marker empties (all children of `tuktuk`; omit any you don't want)

| Name | Purpose | Placement |
|---|---|---|
| `fx_exhaust_L`, `fx_exhaust_R` | nitro boost flames/sparks | rear, outer edge of the motor housing, pointing back (−Z local) |
| `fx_smoke_L`, `fx_smoke_R` | drift tyre smoke | at the rear wheel ground contact points |
| `light_head` | headlight position | front of the body, at the lamp |
| `light_tail_L`, `light_tail_R` | tail light positions | rear corners |
| `cam_hood` | hood-camera position | driver's head height, just behind the windshield |
| `driver_seat` | where a driver figure would sit | seat centre |
| `handlebar` | optional **mesh** (bar + grips), origin at its pivot just in front of the driver; the game rotates it about its vertical axis with the steering | a child of `tuktuk`, not of `steer_pivot` |

### 2.4 Materials (names exact; all use the single atlas)

| Material | Use | Notes |
|---|---|---|
| `mat_body` | painted metal/plastic | the **livery area** (see 2.5) |
| `mat_canopy` | cloth canopy | roughness ≈ 0.9, metallic 0 |
| `mat_trim` | chrome/black trim, fork, handlebar | |
| `mat_tyre` | tyres | roughness ≈ 0.95 |
| `mat_glass` | windshield | alpha: BLEND is allowed on this material only; keep it tiny |
| `mat_light_head` | headlight lens | emissive factor set; game toggles it at night |
| `mat_light_tail` | tail lights | emissive factor set |

### 2.5 Livery system and atlas layout

- Liveries are **alternate atlases with identical UV layout**. The game swaps the atlas texture at runtime (`mat.map = livery`), so the UV layout is a contract.
- If you model your own tuk-tuk, **either** reuse the layout below (recommended: your model then accepts all 9 existing livery atlases unchanged) **or** deliver your own layout together with a UV template PNG and I will adapt the livery compositor.
- Deliver a **UV template PNG** (2048², regions outlined and labelled) exported from Blender's UV Editor (UV → Export UV Layout) or taken from `assets/generated/tuktuk/tuktuk_uv_template.png`.
- 1 starter default + 8 liveries = **9 atlases** (IDs in `docs/HIGGSFIELD_BRIEFS.md`).

Reference layout (UV space, v up; the generated model uses exactly this; machine-readable copy in `assets/generated/tuktuk/atlas_layout.json`):

| Region | UV rect (u0, v0, u1, v1) | Pixels at 2048² | What maps there |
|---|---|---|---|
| `BODY_SIDE` | 0.00, 0.72, 0.70, 1.00 | 1434×573 | painted body, side projection (left and right share it) |
| `BODY_TOP` | 0.72, 0.50, 1.00, 1.00 | 573×1024 | painted body, top projection |
| `BODY_FRONT` | 0.00, 0.46, 0.35, 0.72 | 717×532 | painted body, front/back projection |
| `EMBLEM_L` / `EMBLEM_R` | 0.36, 0.46, 0.61, 0.71 / 0.50, 0.05, 0.75, 0.30 | 512×512 each | side badge, correctly oriented on each side |
| `CANOPY` | 0.00, 0.00, 0.45, 0.35 | 922×717 | canopy cloth (vertical stripes in the placeholder) |
| Swatches `TRIM TYRE GLASS HEAD TAIL SEAT ACCENT BASE` | v 0.38–0.44, u from 0.46 in steps of 0.065, width 0.055 | ≈113×123 each | solid colours; every face of those materials maps to the swatch **centre** |

Keep the body panel UV islands large and mostly flat so livery art reads at game distance. Reserve a roughly square island (≈ 512×512 px) on each side for the emblem.

### 2.6 Checklist before sending

- [ ] Names exactly as 2.2 (check `body`, `steer_pivot`, `wheel_front`, `wheel_rear_L`, `wheel_rear_R`)
- [ ] Tris ≤ 15k (Statistics overlay), ≈ 2.8 m long, faces −Y in Blender
- [ ] Transforms applied, wheel axes = X, wheel origins at hub centres
- [ ] Single atlas, no baked light, UVs in 0–1 (reuse the layout in 2.5 to accept existing liveries)
- [ ] Exported .glb, Draco ON, +Y Up, no animation / cameras / lights
- [ ] Re-import into a fresh Blender scene: nothing missing, wheels spin about X, `steer_pivot` rotates about Y

---

## 3. Hero landmarks

| Rule | Value |
|---|---|
| Budget | **≤ 30,000 triangles** each (≤ 12k for the smaller ones); optional far LOD `<id>_lod1` ≤ 5,000 |
| Texture | One atlas, 2048² (large) or 1024² (small), baseColor only |
| Origin | On the ground at the **centre of the footprint**, true size in metres. The game places the model by its OSM position and rotation. |
| Root node name | `lm_<id>` (see table). The mesh(es) are children. |
| Collision | Add an **invisible helper mesh** named `collider` (a simple box or low-poly cylinder around the base footprint, ≤ 40 tris) as a child of the root. The game reads its bounds for the 2D collision shape and does not render it. |
| Night windows | Windows/lamps that glow at night use material `mat_night_emissive` (emissive factor set). The game ramps it by time of day. |
| Signage | **No text, logos, brand names or trademarks** (see "IP notes"). |
| Detail | Silhouette first. Details painted into the atlas, not modelled. |

| `<id>` | Landmark | Approx. real size ≈ | Stylisation notes |
|---|---|---|---|
| `eiffel_tower` | Eiffel Tower | 330 m tall, base ≈ 125 m square | Lattice via alpha-less chunky geometry or painted trusses; game may scale it down to keep the track readable. Static warm glow at night; **do not model the sparkling light show**. |
| `arc_de_triomphe` | Arc de Triomphe | ≈ 50 × 45 × 22 m | Reliefs painted in atlas, central vault and attic carved in geometry. |
| `sacre_coeur` | Sacré-Cœur | ≈ 85 m (dome), ≈ 100 m long | White domes and bell tower silhouette. |
| `notre_dame` | Notre-Dame | ≈ 130 m long, towers ≈ 69 m, spire ≈ 96 m | Model with the rebuilt spire. Twin towers and flying buttresses carry the read. |
| `louvre_pyramid` | Louvre pyramid | ≈ 35 m base, ≈ 22 m high | **Heavily simplified**: a generic glass pyramid with frame lines, no distinctive extra details (IP note). |
| `opera_garnier` | Opéra Garnier | ≈ 70 m high, ≈ 170 m long | Central dome, gilded sculptures as colour accents. |
| `obelisque_concorde` | Obélisque de la Concorde | ≈ 23 m | Simple shaft, golden pyramid cap. |
| `pont_alexandre_iii` | Pont Alexandre III | ≈ 160 m long, ≈ 40 m wide | Bridge deck must match the road width for the race (geometry is placed over the road, the road itself is generated). Ornate lamp posts and gilded statues as small colour accents. |
| `moulin_rouge_windmill` | Windmill (Pigalle) | ≈ 15 m | Red windmill with sails and a simple base. **No lettering, no brand marks.** |
| `colonne_bastille` | Colonne de Juillet (Bastille) | ≈ 52 m | Shaft on base, golden figure on top. |

Dimensions are approximate; the OSM pipeline reports the real footprint for each placed landmark. Verify against reference photos and re-scale to match.

**Status:** `arc_de_triomphe`, `moulin_rouge_windmill` and `sacre_coeur` already exist as first-pass models (`tools/blender/build_landmarks.py`, output in `assets/generated/landmarks/`). They follow this spec and pass `npm run assets:check-landmarks`. Drop your own `lm_<id>.glb` in `assets/incoming/blender/` to override them (`npm run assets:sync`). Landmarks without a model use a code-built stand-in of the same footprint.

Orientation as modelled: **X is the width, Z the depth**, the Arc's passage runs along Z, and the pipeline rotates the model to the real footprint. The windmill's sails sit in front (−Y in Blender) so a game-side spin about that axis is possible later.

### IP notes
Several landmarks have modern copyright or trademark issues (the Louvre pyramid's architect is recent, the Eiffel Tower's night illumination is reportedly copyrighted, "Moulin Rouge" is a trademark). Stylise, simplify, and keep signage and logos out. Re-check with a lawyer before monetising. See `docs/PHASE0_PLAN.md` §1.

---

## 4. Texture and material conventions

- **Colour space:** baseColor sRGB. Factor-based roughness 0.5–0.9, metallic 0–0.1 except trim.
- **Palette:** warm limestone cream (#E9DFC8-ish), zinc grey-blue roofs, Haussmann green accents (#2F4F3E-ish). The tuk-tuk is the saturated hero against a muted city.
- **Alpha:** avoid alpha textures (fences, foliage) on landmarks. If unavoidable, alpha-test (MASK) at 0.5, never BLEND.

---

## 5. Delivery

1. Drop final files in `assets/incoming/blender/`:
   - `tuktuk.glb` (+ `tuktuk_uv_template.png`)
   - `lm_<id>.glb` per landmark (+ optional `lm_<id>_lod1.glb`)
   - the working `.blend` files (kept for later edits)
2. Run the **asset validator** yourself: `npm run assets:check -- path/to/tuktuk.glb`. It checks node names and hierarchy, triangle budget, material count and names, a single power-of-two atlas ≤ 2048, Draco, no animations/cameras/lights, and overall size and orientation (length must run along Z). It prints exactly what is wrong. Then `npm run assets:sync` copies your files into the game (yours override the generated placeholders).
3. Textures will be converted to **KTX2 (Basis)** by a later build step for mobile GPU memory; you do not need to do this.
4. Every model is logged in `docs/ASSET_LOG.md` (author, tool, licence). Anything not made by you must be CC0 or CC-BY and carry a source link.

---

## 4. Garage vehicles (vehicle spec v2)

Four-wheel, driverless "toy racers" for the garage (`assets/generated/vehicles/vehicle_<id>.glb`, built by `tools/blender/build_toyracers.py`; check with `npm run assets:check-vehicles`). The tuk-tuk keeps its own spec (section 2).

| | |
|---|---|
| Units / orientation | 1 unit = 1 m, front = -Y in Blender (glTF +Z), +X = left, origin on the ground at the car's centre; about 3 to 4 m long, 1.7 to 2.1 m wide |
| Triangles | ≤ 6,000 (the four shipped designs, remodelled 2026-12-01, are about 3,600 to 4,300; only the player's car is a toy racer, so this costs nothing at race time) |
| Draco, one atlas | one 256 px swatch atlas (16 flat colours, one UV cell each: body, trim, tyre, chrome, accent, dark, glove, glass, head, tail, stripe, gold, skin, hair, steel, deep), no baked lighting |
| Root | Empty `vehicle` |
| Required nodes | `body`, `steer_pivot_L`, `steer_pivot_R` (at the front hubs; steer about Y), `wheel_front_L`, `wheel_front_R` (children of the pivots; spin about X), `wheel_rear_L`, `wheel_rear_R` (spin about X), `glove_L`, `glove_R` (boxing gloves, exported at scale 0.01; the game scales and slides them for a punch), `light_head`, `cam_hood`, `fx_exhaust_L/R`, `fx_smoke_L/R` |
| Materials | `mat_body` (paint: **white in the atlas**, the game tints `material.color`), `mat_atlas` (everything else), `mat_glass` (translucent, alpha about 0.42, exported as glTF `BLEND`, so the baked driver silhouette shows through), `mat_light_head`, `mat_light_tail` (emissive; the game raises them at night) |
| Draw calls | about 10 for the player's car |
| Look | smooth-shaded bodies (creases only where faces turn more than about 42 degrees), wheel wells, chrome bumpers and lamps, five-spoke chrome hubs, door seams, mirrors, and a small cartoon **driver silhouette** inside every cabin (a dark jacket, a round head, hair, a helmet in `mat_body` paint, or sunglasses). The driver is part of the body mesh and static: the car is still "driverless" for the game (no driver rig, no animation) |
| Names and IP | original designs and names only: no Hot Wheels / Mattel marks, flames or shapes, no real car makers |

Gameplay tuning (top speed, pick-up, grip, turning, within about +-12 percent) lives in `packages/shared/src/meta/save.ts` (`VEHICLES`), not in the model.

---

## 6. Street props

The district bake places five kinds of street furniture from OpenStreetMap (`tools/osm/props.ts`), and the client adds kiosks beside Métro entrances; the game bakes every instance of a kind into **one always-drawn geometry**, so each model's triangle count multiplies by the number of instances in a district (up to 900 trees, 450 lamps, 80 Morris columns, 60 Métro entrances, 60 fountains at the bake, up to 30 kiosks; the game draws at most 520 trees and 240 lamps on high quality). Checked by `npm run assets:check-props`.

| File | Placed from | Height | Budget (tris) | Notes |
|---|---|---|---|---|
| `prop_morris.glb` | `advertising=column` | 3.0-3.8 m | 320 | green drum, cream poster band with four abstract posters, domed cap, gold finial |
| `prop_fountain.glb` | `amenity=fountain` / `drinking_water` | 2.4-3.0 m | 400 | Wallace fountain: octagonal plinth, four figures, dome, spout |
| `prop_metro.glb` | `railway=subway_entrance` | 2.7-3.4 m | 420 | Art Nouveau canopy, railings, stair opening, two amber globes. **No "M" roundel, no lettering** |
| `prop_lamp.glb` | `highway=street_lamp` | 4.0-5.0 m | 260 | fluted pole, three pale globes (only the pale vertex colours glow at night) |
| `prop_tree.glb` | `natural=tree` | 4.5-8.0 m | 220 | mottled trunk, flat-topped crown whose vertices are **pure white** so the game tints each tree |
| `prop_kiosk.glb` | **placed by the client** beside every second Métro entrance (`apps/game/src/world/kiosks.ts`): OpenStreetMap does not map newsstands consistently, so these are placed, not found. 4.5 m along the pavement from the entrance, facing the road, never nearer the road than the entrance | 2.5-3.4 m | 260 | green newspaper kiosk with a striped hatch awning |

Rules for every prop:

- **One mesh, one primitive, vertex colours only** (`COLOR_0`), plus `NORMAL`. Author colours as sRGB values in the colour attribute: **Blender's glTF exporter linearises them**, so converting yourself darkens the prop twice (this bit the first version of the props: near-black greens and dull Métro globes). `npm run assets:check-props` does not catch it; compare the exported values with three.js `new THREE.Color(hex)`. No materials, no textures, no Draco, no animations. The game reads the geometry and ignores any material.
- **Origin on the ground at the centre of the footprint**, nothing below y = 0, Y up (Blender +Z up, exported with +Y up). 1 unit = 1 metre. Instances are rotated about Y by a random angle and scaled (trees 0.85-1.3).
- Flat colours, no text, no logos, no real shop names, no RATP marks. Colours are authored as sRGB hex.
- Phones (low quality) keep the code-built tree and lamp and draw at most 30 / 20 / 24 / 12 Morris columns / Métro entrances / fountains / kiosks, to hold the 150k-triangle budget.
- Files are built by `npm run assets:blender-props` (`tools/blender/build_props.py`) into `assets/generated/props/`; `npm run assets:sync` copies them to `apps/game/public/models/props/`. Drop your own `prop_<id>.glb` in `assets/incoming/blender/` to override one. Without a file the game falls back to the code-built shape.

---

## 8. Tuk-tuk drivers and the shopfront mix (code, not models)

- **Drivers** are built in code, not in Blender, because the player's driver is animated (arms on the handlebar, the punch and kick poses): `apps/game/src/vehicle/driver.ts`. The three characters on the people sheet (docs/CITY_KIT_PROMPTS.md "E2") are `SIGNATURE_STYLES`: a flat cap and Breton-striped shirt; a ponytail, round sunglasses and a red jacket; a beard, a beanie with a pom-pom and a long scarf. Half the rival drivers are one of these (in a random skin tone and jacket colour), the other half are mixed from beret, cap, moustache and shirt colours. The player stays the red beret and striped shirt.
- **Shopfronts**: each 7.2 m ground-floor bay draws its cell from a weighted list of 20 slots in the facade shader (`SHOP_SLOTS` in `apps/game/src/world/districtWorld.ts`): café 4, residential door 4, bakery 3, arcade 3, bistro 2, greengrocer 2, pharmacy 1, florist 1. A street therefore changes shop along a building, mostly ordinary ground floors with a few specialist shops, and the bake did not need to change.



## 5. Cars (car spec v3, 2026-12-03)

The tuk-tuk (section 2) and the toy racers (section 4) are retired: the game's cars are the nine garage cars and three patrol cars below, built by
`tools/blender/build_cars.py` from the owner's reference sheets (`Cars models/`, patrol sheets in `Cars models/Blender images/Police `, with the trailing space).
`tools/blender/extract_profiles.py` traces the clay six-view sheets into `tools/blender/car_profiles.json` (side and plan silhouettes, scaled to the real
car's length, width and height); the body is a loft of cross-sections along that profile, the glasshouse is a second loft on the belt line, lamps, grilles,
stripes and the patrol livery are projected onto the surface, wings and scoops are primitives.

Ids: `chevelle`, `charger` (1970 Charger R/T), `eclipse`, `evo`, `supra`, `r34`, `daytona`, `offroad`, `ice` (Ice Charger) and the patrol cars `patrol_hatch`,
`patrol_estate`, `patrol_suv`. File: `car_<id>.glb` (about 8,400-9,500 triangles as drawn, 250-290 kB) and `car_<id>_lo.glb` for the phone tier (about 3,600-4,100).
The detailed model (not `_lo`) also has, all in `mat_trim` vertex colours: a brake disc with cooling slots behind the spokes of every alloy wheel (it spins with the
wheel), a red caliper per wheel (part of `body`, so it does not spin; `caliper` in the car spec changes its colour), and a small cockpit seen through the glass: steering
wheel on its column, two dials, a console with a gear lever, headrests and door cards (`Car.build_cockpit`, `Car.build_calipers`, about 400 triangles). Keep it small:
every car on a grid is in view at once, and the desktop e2e guard is 400,000 triangles for a whole scene (the full race measures about 390,000 with eight cars).

Axes: Blender front = -Y, +X = left, +Z = up, 1 unit = 1 m, origin on the ground at the middle of the wheelbase; glTF export (+Y up, front = +Z).

Nodes (exact names, all children of `car`): `body`; `steer_pivot_L` / `steer_pivot_R` > `wheel_front_L` / `wheel_front_R`; `wheel_rear_L`, `wheel_rear_R`;
`glove_L`, `glove_R` (punch / kick, hidden in the game until used); `turret` > `muzzle_gun` (the roof machine gun, yaws to its target);
`launcher` > `muzzle_rocket` (the rocket pod); patrol cars also `siren_L`, `siren_R` (the two blue halves of the light bar, flashed in turn);
markers `light_head`, `cam_hood`, `fx_exhaust_L/R`, `fx_smoke_L/R`.

Materials: `mat_body` (paint, tinted at runtime), `mat_accent` (stripes, the patrol band), `mat_trim` (plastics, tyres, rims, interior, weapons: vertex
colours), `mat_chrome`, `mat_glass` (blended), `mat_light_head`, `mat_light_tail`, and on patrol cars `mat_siren_a` / `mat_siren_b`. Vertex colours are exported
by name (`export_vertex_color="NAME"`, attribute `Col`): the glTF exporter otherwise writes a white default as COLOR_0 and puts the real colours in COLOR_1.

No badges, logos or manufacturer lettering are modelled; the patrol cars carry the block lettering POLICE as geometry. The in-game names are generic
(`CAR_NAMES` in `packages/shared/src/sim/cars.ts`).

### 5.1 Mounted officer

`tools/blender/build_mounted.py` > `assets/generated/police/mounted.glb`: nodes `mounted` > `body` (horse, saddle, rider), `head_bob` (neck and head),
`leg_FL`, `leg_FR`, `leg_BL`, `leg_BR` (pivots at the shoulder and hip), `tail`, `arm_R` (the gun arm; the game raises it to aim). About 1,700 triangles, one material.
