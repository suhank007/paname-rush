# CITY_KIT_PROMPTS — generation prompts for the city kit and toy racers

Companion to `docs/CITY_KIT_BRIEF.md` (what the sheets are for) and `docs/HIGGSFIELD_BRIEFS.md` (the older concept / skybox / UI prompts; its §0 "style lock" is for 3D-looking key art, this file's style lock is for **flat 2D reference sheets**, same palette).

Higgsfield was authorised for these sheets on 2026-12-01 (the Phase 0 rule "I do not call Higgsfield" was lifted by the project owner for flat 2D reference and texture sheets only). **Never** used here: `generate_3d` (finished 3D models), video, or anything that would put an AI-made file straight into the shipped game without review. Every generation is logged in `docs/ASSET_LOG.md` (date, model, prompt, job ID).

## Settings used

| Setting | Value | Why |
|---|---|---|
| Model | `gpt_image_2_6` (the catalogue's default image model) | best at following layout instructions (grids, "no text", flat fills) |
| Quality / resolution | `high`, `4k` | ~3.25 credits per sheet; resolution matters because each sheet is later cut into small cells |
| Output | PNG | lossless for slicing |
| Seeds / references | none for A, C, D, E; sheet B may use A as a style reference | A and B must share the wall colour and ornament weight |

Drop folders (project convention from Phase 0): `assets/incoming/higgsfield/facades/` for A and B, `assets/incoming/higgsfield/concept/` for C, D and E.

## The style lock (prepended to every sheet prompt)

> Flat 2D game-asset reference sheet in a clean hand-inked vector illustration style: solid flat colour fills, thin dark-brown outlines of even weight, crisp edges. Palette: limestone cream #E9DFC6, ochre #D9B26F, light grey stone #BFB9AE, zinc blue-grey #6F7C8B, wrought-iron near-black #1F2024, Haussmann green #2F4F3E, navy #1F2F4F, brick red #A5412F, butter yellow #E8C55A. Strictly orthographic, straight-on views, no perspective, no vanishing points. Light comes from the top left and is shown only as one flat darker tone on right-hand and underside faces: no cast shadows, no ambient occlusion, no gradients, no glow, no texture noise, not photorealistic. Plain pure white background. No text of any kind: no letters, numbers, logos, brand names, posters or lettered signs; every signboard is blank.

**Avoid (appended in words, the tool has no negative field):** real shop names, RATP or Métro "M" roundel, Mattel / Hot Wheels / Matchbox marks or flame decals, real car makers, perspective, drop shadows, people in sheets A to D.

## Sheet A — ground-floor shopfronts (`kit_shopfronts.png`)

Aspect 4:5. Eight cells (2 columns x 4 rows), each 7.2 m x 4.2 m (12:7).

> [STYLE LOCK] A sheet of EIGHT different Parisian ground-floor shopfronts in a neat grid of 2 columns by 4 rows, equal white gaps between them. Every cell is the same size and shape (wide, about 12 wide to 7 tall), a flat straight-on front elevation of the ground floor of a cream Haussmann stone building. Each shopfront runs edge to edge inside its cell, with a plain cream stone pier at the far left and far right so cells can sit side by side, and a thin stone cornice band along the top. The eight, left to right then top to bottom: 1) café-brasserie with a dark green timber frame, big glazed windows and a red and cream striped awning, blank signboard; 2) boulangerie with a cream and butter-yellow front, a wide display window, a blank signboard and a small striped awning; 3) pharmacy with a stone frame, a large green plus-shaped cross sign, two display windows; 4) florist with a green timber frame, buckets of flowers on the pavement line, a blank signboard; 5) plain stone arcade with three round arches, dark shop windows set back, no sign; 6) residential entrance with a tall navy double door with ornate black ironwork fanlight, a stone surround and a brass-coloured number plate left blank; 7) bistro with a dark wood front, gold-line trim, a blank black signboard and two lanterns; 8) greengrocer with an awning in zinc blue-grey, crates of fruit on display, a blank signboard. Draw only the building fronts: no people, no cars, no pavement, no sky, nothing outside the eight cells.

## Sheet B — upper-floor cells (`kit_upper_floors.png`)

Aspect 21:9. Eight cells (4 columns x 2 rows), each 3.6 m x 3.2 m (9:8). Use sheet A as a style reference.

> [STYLE LOCK] A sheet of EIGHT Haussmann upper-floor wall cells in a grid of 4 columns by 2 rows with equal white gaps, every cell the same size (slightly wider than tall), flat straight-on front elevation, cream limestone wall (#E9DFC6) filling the cell edge to edge so neighbouring cells join without a seam. TOP ROW, four plain bays: one tall French window with a carved stone surround and a small keystone, with 1) sage-green shutters open, 2) grey-blue shutters closed, 3) navy shutters open, 4) no shutters and a window box of red geraniums. BOTTOM ROW, four balcony bays: the same tall window, with a continuous black wrought-iron balcony railing in a repeating scroll pattern that runs edge to edge across the full cell width on a stone ledge, with 5) closed shutters, 6) open shutters, 7) blank cream curtains, 8) potted plants on the ledge. Draw only the wall cells: no sky, no roof, no people.

## Sheet C — street furniture (`kit_props_street.png`, `kit_props_places.png`)

Aspect 16:9, two sheets. Top row front elevations, bottom row side elevations, five props each, one common real-world scale, all standing on a shared thin ground line.

C1 — street furniture:

> [STYLE LOCK] A prop reference sheet of FIVE Paris street objects, shown in two rows on one white sheet: top row front elevation, bottom row side elevation, the same five objects in the same left-to-right order, all drawn at the same real-world scale and standing on one thin ground line. Left to right: 1) a round advertising column with a domed cap and a finial, dark green, 3.4 m tall, the poster band left plain pale cream and blank; 2) a small cast-iron drinking fountain with four caryatid-like women supporting a dome, dark green, 2.7 m tall; 3) an Art Nouveau metro station entrance with whiplash-curve cast-iron railings and a glass canopy on two curved green posts, an amber globe lamp, 3 m tall, absolutely no sign and no lettering; 4) a tall Haussmann street lamp with a fluted dark green column and a lantern head with three globes, 4.5 m tall; 5) a slatted park bench with cast-iron scroll ends, dark green, 1.8 m wide.

C2 — places and trees:

> [STYLE LOCK] A prop reference sheet of FIVE Paris objects, shown in two rows on one white sheet: top row front elevation, bottom row side elevation, the same five objects in the same left-to-right order, all drawn at the same real-world scale (the tree is cropped at the top of its trunk and canopy shown whole) and standing on one thin ground line. Left to right: 1) a café terrace set: a round marble-top bistro table with a single pedestal leg and two bentwood chairs; 2) a small green newspaper kiosk with a pitched roof, a serving hatch and blank shelves, 2.5 m tall; 3) a riverside book-seller box: a dark green wooden box on a stone parapet with its hinged lid propped open and the inside empty; 4) a mature plane tree pruned into a flat-topped canopy on a mottled trunk, 14 m tall; 5) a green street bin and a short black bollard side by side.

## Sheet D — toy racers (`toycars.png`)

Aspect 3:2. Four rows (one car each) x four columns (views: front, side facing left, top, rear three-quarter).

> [STYLE LOCK, but with simple flat shading allowed] A model sheet of FOUR original die-cast toy racing cars, one car per row, each shown in four views left to right: straight front, side view facing left, top-down view, rear three-quarter view. Chunky glossy toy proportions: oversized wheels with chrome hubs, rounded bodies, a tinted glass cabin with a small cartoon driver silhouette. Absolutely original designs: no real car brand, no Hot Wheels or other toy-brand look, no flame decals, no numbers, no text, no logos. Row 1, "Montmartre Mini": a chunky rounded hatchback, sunny yellow with a navy roof stripe, a big friendly glass cabin. Row 2, "Paname Rocket": a needle-nosed racer, flame orange, long low nose, bubble canopy, one big rear fin and a rear wing. Row 3, "Métro Muscle": a wide muscle coupé, racing green, long hood with a scoop, fat rear, a spoiler, chrome side pipes. Row 4, "Seine Streak": a sleek streamlined teardrop coupé, azure blue with a thin gold line along the waist. Four wheels on every car.

## Sheet E — people (`people_pedestrians.png`, `people_drivers.png`)

E1 aspect 2:3: eight pedestrians, 2 columns x 4 rows, each with three views (front, side, back) in a row on a shared baseline. Chunky stylised proportions (head about one quarter of body height), friendly cartoon faces, family-friendly.

> [STYLE LOCK] A character sheet of EIGHT friendly cartoon Paris pedestrians in a grid of 2 columns by 4 rows, each character shown three times in a row: front view, side view, back view, same height, feet on a shared baseline. Chunky stylised proportions with a large head, simple friendly faces, flat colours, no brand clothing, no text. The eight: 1) a businessman in a navy suit with a briefcase; 2) an elderly woman in a green coat with a shopping bag and a long bread loaf sticking out; 3) a tourist in a sun hat with a camera and a folded blank paper map; 4) a jogger in a bright red tracksuit; 5) a student with a big backpack and headphones; 6) an artist in a beret and a paint-stained smock carrying a small easel; 7) a waiter in a black waistcoat and long white apron holding an empty round tray; 8) a child in a yellow raincoat with a scooter.

E2 aspect 3:2: three tuk-tuk drivers, seated, hands up as if on a handlebar.

> [STYLE LOCK] A character sheet of THREE friendly cartoon tuk-tuk drivers, each shown seated (head, torso and thighs, as if on a bench seat, no vehicle drawn), hands raised in front as if gripping a handlebar, in three views per driver left to right: front, side, back; one driver per row. Chunky stylised proportions with a large head, flat colours, no brand clothing, no text. Row 1: a cheerful man in a flat cap and a striped sailor-style shirt. Row 2: a woman with a ponytail, round sunglasses and a bright racing jacket. Row 3: a bearded man in a knitted beanie and a long scarf.

## Results (generated 2026-12-01, first take of each prompt, 26 credits)

Job IDs and file paths are in `docs/ASSET_LOG.md`. My honest read of each sheet:

| Sheet | Verdict | What to know |
|---|---|---|
| A shopfronts (two takes) | **Strong.** Eight clean cells in a 2x4 grid, no text, blank signboards, cream piers left and right. | Take 2 has richer ornament, take 1 has nicer window interiors (café tables). Both have small soft drop shadows under awnings and shutters, which breaks the "no baked shadows" rule; the facade shader adds its own light, so I would paint those out or accept them on the awnings only. Cells are about 12:7 as asked. |
| B upper floors | **Strong.** Four plain and four balcony bays, rustication lines run to the cell edge so cells tile left and right. | Cells came out about 1.35:1, not 1.125:1, so slicing means a 17 % horizontal squeeze or a crop. Same soft shadows as A. |
| C1 street furniture | **Strong.** Morris column, Wallace fountain, Guimard-style Métro entrance (no roundel, no text), three-globe lamp, bench; front and side views line up. | Good Blender reference. The Wallace fountain statues are tiny, so the 3D version keeps them as simple columns. |
| C2 places and trees | **Strong.** Bistro set, kiosk, open bouquiniste box, flat-topped plane tree, bin and bollard. | The kiosk is richer than the 300-triangle prop budget; the 3D version simplifies it. |
| D toy racers | **Charming, with one legal flag.** Four distinct cars, no text or flames, chunky die-cast look, correct colours. | Three of the four read as familiar shapes: the Montmartre Mini front looks like a classic small British hatchback, the Métro Muscle like a late-1960s American coupé, the Seine Streak like a 1950s rounded coupé. They are generic body types, not copies, but I will **not** trace them: the Blender models stay on the original designs already in the game, and I only borrow the cartoon driver, the chrome hubs and the colour blocking. |
| E1 pedestrians | **Strong.** Eight consistent characters, three views each on a shared baseline, no brand clothing. | Good for low-poly figures or flat billboard sprites. The waiter's moustache and the beret/easel artist are French clichés, kept because it is a game about Paris and they are friendly. |
| E2 tuk-tuk drivers | **Usable.** Three characters, three views each. | Cropped at the thighs (as asked). Sheet is wide with a lot of white; a re-roll at 2:3 would pack tighter if you want it. |

## After generation (not done by Higgsfield)

1. **Check** each sheet against the rules (no text or logos, flat, white background). Re-roll with a tightened prompt if not.
2. **Slice** A and B into cells by detecting the white gaps and resize them into the atlas layout: **done 2026-12-01**, `npm run assets:facade-kit` (`tools/art/slice-facade-kit.ts`), then `npm run assets:sync`. Output is a 2304 x 1536 atlas (twice the logical 1152 x 768, so 80 px per metre) plus a matching night-window atlas. The code-drawn atlas in `apps/game/src/world/textures.ts` stays as the fallback if the PNGs are missing. To use other cells, edit the `SHOPS` table at the top of the slicer.
3. **Remodel** the sheets in Blender from the views (the existing `tools/blender/*.py` scripts), keeping the vehicle spec v2 and the triangle budgets. The sheets are references, not textures. Sheet C (street props) is **done 2026-12-01** for the five props the bake places plus the kiosk: `npm run assets:blender-props`, spec in `docs/ASSET_SPEC.md` section 6. Sheet D (toy cars) is **done 2026-12-01 as a remodel, not a trace**: the four cars in `tools/blender/build_toyracers.py` keep their original designs and take only the sheet's style (chunky proportions, oversized chrome wheels, glossy colour blocking, a cartoon driver silhouette in a glass cabin) because the sheet's body shapes resemble real cars. E (people) is still a reference.
4. **Log** in `docs/ASSET_LOG.md` and confirm the Higgsfield plan allows commercial use of outputs before launch (Phase 8 checklist).
