# City kit and vehicle brief — making Paris look real

Written as a brief for whoever draws or models the art (you in Blender, a Higgsfield session, an artist). Nothing here is called automatically.

## Why a kit sheet helps (and what helps most)

Ranked by how much it changes the look of the game, per hour of art work:

1. **A modular Haussmann facade kit** (biggest gain). Today every building wears one procedural cream tile with windows and a balcony rail. Real Paris reads as Paris because of the *ground-floor variety* (cafés, bakeries, pharmacies), the continuous wrought-iron balconies on the 2nd and 5th floors, the zinc mansard roofs with dormers and chimneys, and the rounded corner buildings.
2. **Street furniture and places** (cheap, big gain): café terraces, Morris columns, Wallace fountains, Métro entrances, bouquiniste boxes on the Seine, pruned plane trees, park gates, benches, newsstands.
3. **Vehicles** (smallest gain for realism; it is about identity, see the last section).

The bake already knows where things are (OSM): building footprints and heights, `amenity=cafe` / `shop=*` nodes, Métro entrances, trees, lamps. A kit lets the bake *place the right module in the right spot* instead of one tile everywhere. Each building would still be a generic Haussmann-style building, not a portrait of the real one; "exact real Paris" is the street layout, scale and landmarks.

## The sheet to produce (one sheet, then modules)

Make **one style sheet** first (a single image or a few: front elevation of each module, same lighting, flat colours, no baked shadows), approve it, then model from it.

**A. Haussmann facade modules** (front elevation, one floor high, 3.2 m, 3.6 m wide bay, tileable left-right)
- ground floor: café with awning and terrace, boulangerie, pharmacie (green cross), florist, plain stone arcade, residential door
- 1st floor: stone with a continuous balcony and wrought-iron rail (balcon filant)
- 2nd–4th floors: tall window with shutters, stone surround; two variants
- 5th floor: continuous balcony again, smaller windows
- roof: zinc mansard with dormers (triangular and curved pediment), chimney stacks, a corner turret
- corner module: the rounded *pan coupé* corner
- colours: cream, ochre, light grey stone; zinc blue-grey; black ironwork; dark green or navy doors

**B. Other building types** for the outer arrondissements: 1930s brick block, 1960s concrete tower (13e), modern glass block, a generic church, a school.

**C. Street furniture and places**: Morris advertising column, Wallace fountain (green), Métro entrance in the Art Nouveau style (Guimard; his designs are in the public domain, but do **not** draw the RATP "M" roundel logo), Haussmann candelabra lamp, bench, bistro table and chair, newsstand kiosk, bouquiniste box, bollard, Paris-style green bin, park railing and gate, plane tree (pruned flat top), chestnut tree, hedge, flower bed.

**D. Monuments** (done, ten of them): Eiffel Tower, Arc de Triomphe, Sacré-Cœur, Notre-Dame, Louvre pyramid, Opéra Garnier, Obélisque, Pont Alexandre III, Moulin Rouge windmill, Bastille column. Optional extras: Vendôme column, Panthéon, Grand Palais glass roof.

## Technical rules (so it stays fast)

- Same rules as `docs/ASSET_SPEC.md`: Blender, 1 unit = 1 m, one atlas texture per kit (2048²), baseColor only, no baked lighting or shadows, materials named `mat_*`, Draco GLB.
- **Budgets:** a facade module ≤ 400 triangles; a whole building ≤ 3,000; a street prop ≤ 300. The game draws the kit with instancing, so the draw-call budget (≤ 150 desktop, ≤ 80 phone) does not grow with the number of buildings. Phone budget is ≤ 150k triangles per view; the kit must replace tile geometry, not add to it.
- Modules are authored **flat and tileable** with named empties for floor height and bay width, so the bake can repeat them along a wall.
- **No copyrighted content:** no real shop names, brand logos, posters or signage (use blank or invented ones); no RATP, Vélib', Mattel or other trademarks.
- Reference photos: your own, or CC0 / CC-BY with the source recorded in `docs/ASSET_LOG.md`. Google Street View cannot be used.

## What the game needs from me once the kit exists (about one phase of work)

Facade kit placement in the bake (wall length to a number of bays, floors from OSM height, ground-floor type from OSM tags such as `amenity=cafe`, corner detection), instanced rendering on the client, and a re-bake of the 21 districts. I would do this after Phase 6, or as the first half of Phase 6 if you want the looks before the menus.

## Vehicles: the toy-car idea

**Short answer: good idea for the garage, risky as "Hot Wheels", and I would keep the tuk-tuk as the default.**

- **Do not use Hot Wheels.** The name, logo, flame marks, packaging, the "editions" (Treasure Hunt and so on) and the orange track are Mattel trademarks; many of their cars also carry car-maker licences. A free game with ads on its own domain is exactly where a take-down or a portal rejection happens. This is not legal advice; it is the same rule that already keeps real brands and signage out of the city.
- **Do** make *original* die-cast-style toy racers: chunky bodies, oversized wheels, glossy paint, chrome, stripes, original names ("Paname Series", "Métro Series", "Montmartre Edition"). The charm of the idea (toy cars racing across a miniature Paris) survives without the brand. A slight tilt-shift look on the camera would even sell the toy-diorama feel.
- **Gameplay cost to know about:** the tuk-tuk is open-sided, so the driver is visible and the punch / kick animations and shouting driver work. A closed toy car hides the driver. The fix is charming rather than hard: a spring-loaded boxing glove or a side-kick flick from the car body, and a cartoon face in the window. The sim, the livery system and the instanced fleet carry over; the vehicle spec needs a v2 (four wheels, front steering axle) and `TukTukVisual` needs a four-wheel variant.
- **Recommendation:** keep the tuk-tuk as the hero vehicle (it is the identity of the game and already fully animated), and add the original toy racers as **unlockable garage cars in Phase 6**, using the vehicle spec v2. If you replace the tuk-tuk outright, say so and I will redo `ASSET_SPEC.md` first.

## What to hand over (and what Higgsfield is and is not good for)

**Update 2026-12-01:** the project owner then authorised Higgsfield for flat 2D reference sheets. The prompts are in `docs/CITY_KIT_PROMPTS.md`, the eight generated sheets are in `assets/incoming/higgsfield/{facades,concept}/` (not `assets/incoming/art/`, to follow the Phase 0 folder convention), and each job is in `docs/ASSET_LOG.md`. The paragraph below is the state before that.

**State of play (before the update):** nothing in the game was made with Higgsfield. The facade atlas (shopfronts, balconies, shutters) is drawn by code, and the toy racers, landmarks and tuk-tuk are modelled by script in Blender. They are good stand-ins, not final art.

**Where an AI image tool helps:** *flat 2D reference and texture sheets*. A sheet drawn in your chosen style tells me what to match, and the facade sheet can go **straight into the game's facade atlas** (I slice it into cells), so the look of every building changes without any new geometry.

**Where it does not help:** generating finished *3D models* (`generate_3d`). Those come out as one blobby object with unpredictable triangle counts, no named parts (wheels, steering) and unclear licence terms; they would break the vehicle spec and the phone budget. I model from your sheets in Blender instead. Interactivity (driving, punching, police) is game code and comes from none of this.

I will not spend your Higgsfield credits unless you tell me to. If you generate the sheets yourself, record tool, model, date, prompt and job ID in `docs/ASSET_LOG.md` (the project rule for AI-made assets).

| Sheet | Contents | File (drop in `assets/incoming/art/`) | Used for |
|---|---|---|---|
| **A. Shopfronts** | 8 ground-floor fronts, flat front view, each 7.2 m wide x 4.2 m tall, seamless left and right | `kit_shopfronts.png` (2304 x 336 or 4 x 2 grid) | the ground floor of every building |
| **B. Upper floors** | 8 floor cells, 3.6 m x 3.2 m: 4 plain windows (shutters, flower box), 4 with a wrought-iron balcony | `kit_upper_floors.png` (1152 x 128) | the floors above |
| **C. Street furniture** | Morris column, Wallace fountain, Métro entrance, lamp, bench, bistro set, kiosk, bouquiniste box, plane tree: front and side views on one white sheet | `kit_props.png` | I rebuild each as a small 3D prop |
| **D. Toy racers** | 4 original die-cast-style cars: front, side, top, rear 3/4 | `toycars.png` | I remodel the 4 garage cars to match |
| **E. People** | 8 pedestrian and 3 driver characters: front, back, side, flat colours | `people.png` | pedestrians and drivers |

Rules for every sheet: flat colours, no baked shadows or lighting, no real shop names, logos, posters or text (blank signboards), no RATP or Mattel marks, consistent light from the top left. Tell me the style you want (clean toy-diorama, painterly, flat vector) and I will match the game to it.
