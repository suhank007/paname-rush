# HIGGSFIELD_BRIEFS — ready-to-paste prompts and exact sizes

I do not call Higgsfield. You generate, then drop files in the matching folder under `assets/incoming/higgsfield/`. Log every generation in `docs/ASSET_LOG.md` (date, tool/model, prompt, job ID). Please confirm your Higgsfield plan permits commercial use of outputs.

## 0. Style lock (paste at the start of every prompt)

> Stylised low-poly 3D game art, warm limestone cream (#E9DFC6), zinc blue-grey roofs (#6F7C8B), Haussmann green accents (#2F4F3E), soft golden-hour light, clean readable shapes, no text, no logos, no brand names, no real-world signage.

**Negative / avoid (paste into the negative-prompt field if available):** photorealistic, text, letters, watermark, logo, brand, real car brands, people's faces, clutter, noise, blur.

## 1. Drop folders

| Folder | What goes there |
|---|---|
| `concept/` | concept art (reference only, not shipped) |
| `liveries/` | tuk-tuk livery art (see §3) |
| `facades/` | tileable building and ground textures |
| `skyboxes/` | equirectangular sky images |
| `ui/` | menu / loading / garage backgrounds |
| `logo/` | logo mark and wordmark art |
| `trailer/` | trailer clips and the final cut |

## 2. Concept art (reference only)

| Item | Size | Prompt |
|---|---|---|
| Tuk-tuk turnaround | 2560×1440 (16:9) | `[style lock] A small three-wheeled electric tuk-tuk taxi for Paris tourists, one front wheel and two rear wheels, open sides, striped cloth canopy, handlebar steering, chunky friendly proportions, shown in front 3/4, side and rear 3/4 views on a plain light-grey background, orthographic turnaround sheet.` |
| Hero shot | 2560×1440 | `[style lock] The tuk-tuk drifting around a corner on a Haussmann boulevard in Paris, cream stone buildings with iron balconies and zinc mansard roofs, tyre smoke, low camera, motion blur on the background, game key-art composition.` |
| Moodboard x4 | 2048×1152 each | `[style lock] A stylised Paris street at morning / sunset / night / rain, empty road, Morris column, Wallace fountain, café terraces, lamp posts.` (run once per time of day) |

## 3. Livery art (9 liveries)

The in-game model uses **one 2048×2048 atlas per livery** with a fixed layout (`assets/generated/tuktuk/atlas_layout.json`, UV guide `tuktuk_uv_template.png`). AI image tools do not reliably follow a UV layout, so I recommend **Option A**.

### Option A (recommended): component art, I composite the atlas

Generate flat, front-on, seamless-ish pattern images; no perspective, no shading, no text. I will write a small compositor that places them into the atlas regions (kept in `tools/`, rerunnable). Per livery, deliver these files (`<id>` below):

| File | Exact size | Used for |
|---|---|---|
| `<id>_side.png` | 1434×573 | body side panels (and mirrored on the other side) |
| `<id>_top.png` | 573×1024 | bonnet, roof of cowl, floor |
| `<id>_front.png` | 717×532 | front and back faces |
| `<id>_emblem.png` | 512×512 | side badge (square, transparent background preferred) |
| `<id>_canopy.png` | 922×717 | canopy cloth |

Prompt template (replace the bracketed part per livery):

> `[style lock] Flat vector-style paint scheme panel for a small taxi, [LIVERY DESCRIPTION], solid base colour with clean stripes, no perspective, no shading, no text, no logo, seamless edges, 4K, orthographic front-on.`

Livery list (IDs are fixed; the game reads them):

| ID | Name | Description |
|---|---|---|
| `default_cobalt` | Starter Cobalt | cobalt blue body (#2E5AAC), warm yellow stripe, cream canopy stripes |
| `haussmann_cream` | Haussmann Cream | limestone cream body, thin gold trim, green canopy stripes |
| `metro_green` | Métro Green | deep green body (#1E6B48), cream stripe, gold pinstripe. **No Métro "M" roundel.** |
| `eiffel_bronze` | Eiffel Bronze | bronze-brown body, gold lattice-pattern accents |
| `night_neon` | Night Neon | near-black body, cyan and magenta neon stripes, dark violet canopy |
| `tricolore` | Tricolore | white body with blue and red stripes, blue/white/red canopy |
| `seine_blue` | Seine Blue | river blue body, pale blue wave pattern |
| `zinc_roof` | Zinc Roof | grey-blue zinc-sheet look, pale seam lines |
| `pigalle_red` | Pigalle Red | deep red body, black stripe, gold detail. **No "Moulin Rouge" text or windmill logo.** |

### Option B: full atlas

Use `tuktuk_uv_template.png` as an image reference with the prompt `repaint this UV layout as a [LIVERY DESCRIPTION] paint scheme, keep every region's position and size, flat colours, no text`. Output **2048×2048** PNG named `<id>.png` in `liveries/`. Expect to correct region boundaries by hand. The game prefers an `assets/incoming/higgsfield/liveries/<id>.png` over the placeholder automatically.

## 4. Facade, road and ground textures (tileable, no text)

Generate square tiles; **make them seamless** (test by offsetting 50% in an image editor and fixing any visible seam). Output sizes are final texture sizes; I pack them into atlases.

| ID | Size | Prompt |
|---|---|---|
| `facade_bay_upper` | 1152×2048 (9:16) | `[style lock] Seamless tileable Haussmann apartment facade, one bay wide and two floors tall, cream limestone, one tall window per floor with shutters, continuous wrought-iron balcony rail on the upper floor, flat orthographic front view, no text.` |
| `facade_shopfront` | 1152×1152 | `[style lock] Seamless tileable Parisian ground-floor shopfront bay, dark green timber frame, large window, no signage or lettering, flat orthographic front view.` |
| `roof_zinc_mansard` | 1024×1024 | `[style lock] Seamless tileable zinc mansard roof, standing-seam metal, blue-grey, with dormer windows every metre, flat orthographic view.` |
| `asphalt` | 1024×1024 | `[style lock] Seamless tileable dark asphalt road texture, fine aggregate, subtle wear, top-down.` |
| `cobble_pave` | 1024×1024 | `[style lock] Seamless tileable Paris cobblestone pavé, granite setts in an offset pattern, top-down.` |
| `pavement` | 1024×1024 | `[style lock] Seamless tileable Paris pavement slabs, light grey, with fine joints, top-down.` |

## 5. Skyboxes (equirectangular, 2:1)

| ID | Size | Prompt |
|---|---|---|
| `sky_morning` | 4096×2048 | `[style lock] Equirectangular 360° panorama sky, clear bright morning, soft cumulus clouds, pale blue gradient, no buildings, no sun disc, seamless left-right edges.` |
| `sky_sunset` | 4096×2048 | `[style lock] Equirectangular 360° panorama sky, vivid sunset, orange to violet gradient, thin clouds lit from below, seamless left-right edges.` |
| `sky_night` | 4096×2048 | `[style lock] Equirectangular 360° panorama night sky, deep navy, scattered stars, faint city glow at the horizon, seamless left-right edges.` |
| `sky_overcast_rain` | 4096×2048 | `[style lock] Equirectangular 360° panorama overcast rain sky, layered grey clouds, soft diffuse light, seamless left-right edges.` |

Note: generators often leave a visible seam and a pinched zenith; check the left/right edge and the top row.

## 6. UI backgrounds

| ID | Size | Prompt |
|---|---|---|
| `bg_menu_landscape` | 1920×1080 (also 2560×1440) | `[style lock] Wide key-art background for a racing game menu, the tuk-tuk silhouette small in the lower third on a cobbled Paris street at dusk, large empty area on the right for UI, depth of field.` |
| `bg_menu_portrait` | 1080×1920 | same, portrait composition with empty space at the top |
| `bg_loading` | 1920×1080 | `[style lock] Loading screen, abstract Paris skyline silhouette of rooftops and chimneys in zinc blue and cream, centre kept empty for a progress bar.` |
| `bg_garage` | 1920×1080 | `[style lock] Empty cosy garage interior with a turntable platform in the centre, warm spotlights, cream tiled walls, green accents, centre left clear for a vehicle.` |

## 7. Logo (text is unreliable in generators)

Generate the **mark without lettering**; I set "PANAME RUSH" as live text/SVG so spelling is exact.

| ID | Size | Prompt |
|---|---|---|
| `logo_mark` | 1024×1024, transparent background | `Flat vector emblem: a small three-wheeled tuk-tuk silhouette in front of a simple Eiffel-tower-shaped lattice triangle, circular badge, cream, green and yellow, no text, no letters, bold simple shapes, centred.` |
| `logo_mark_mono` | 1024×1024, transparent | same, single colour white |
| `app_icon` | 512×512 | same mark on a solid green (#2F4F3E) rounded-square background |

## 8. Trailer (15–30 s)

Format: **1920×1080, 30 fps**, MP4 (H.264). I recommend cutting real gameplay capture with a few generated establishing shots, because generated cars will not match the in-game tuk-tuk. Shots (each 3–5 s):

1. `[style lock] Aerial slow push-in over Paris rooftops at golden hour, cream buildings, zinc roofs, the Seine glittering, cinematic.`
2. `[style lock] Low-angle tracking shot of a small three-wheeled tuk-tuk accelerating down a Haussmann boulevard, motion blur, warm light.`
3. `[style lock] Close-up of tuk-tuk rear wheels drifting around a corner, tyre smoke, cobblestones.`
4. `[style lock] Night shot, neon reflections on wet road, tuk-tuk with glowing nitro flame, rain streaks.`
5. Real gameplay: screen capture of a race (I can help edit).
6. End card: logo mark on cream, 1.5 s.

Audio for the trailer must also be CC0 / your own (see `AUDIO_NEEDS.md`).

## 9. What to send me back

For each batch, put files in the folders above and tell me. I will run the sync/compositor, check sizes and tiling, update `ASSET_LOG.md`, and flag anything that violates the licence rules.
