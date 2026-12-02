# Phase 8 report: ship

Status: **deployed to Vercel** (see the address in the chat summary and `docs/LAUNCH_CHECKLIST.md`), with the contact address ankitparihar@bivonix.com on the privacy page. The remaining items are yours: a native French review and a real phone and gamepad test.

Also in this step (before Phase 8 proper): the **start/finish gate bug is fixed** and the **eight pedestrians are remodelled**.

## What was fixed first: the start/finish gate

You reported that the lap looked "perpendicular, like a block". It was the start/finish gate: its pillars and banner were turned 90 degrees, so the two pillars stood one behind the other along the road and the checkered banner ran lengthwise like a block, instead of spanning across. Now the gate stands across the road, centred on the road (not on the centreline, which matters where the road is wider on one side), with a checkered line painted on the asphalt under it. The placement maths is in `apps/game/src/world/gate.ts` with a unit test for six headings and an asymmetric road, so it cannot turn sideways again. Screenshots: `docs/screenshots/phase6-facade-*` were taken before; the gate is visible in the race start shots of any district.

If you meant something else by "lap" (for example the shape of the route, which follows real streets and so has right-angle corners at city blocks), tell me which district and I will look at that instead.

## What was built

| Area | What | Where |
|---|---|---|
| Pedestrians | Eight Blender characters (businessman, grandmother, tourist, jogger, student, artist, waiter, child), 340 to 510 triangles each, walking pose, drawn instanced (one draw call per character: 8 on high quality, 4 on phones) | `tools/blender/build_peds.py`, `apps/game/src/render/actors.ts`, spec in `docs/ASSET_SPEC.md` |
| Credits | In-game Credits screen in English and French (OpenStreetMap ODbL, IGN, Copernicus, software, how the art and sound were made, not-affiliated note, version), opened from the Setup screen | `apps/game/src/ui/credits.ts`, `CREDITS.md`, `licenses.txt` (generated) |
| Privacy | Plain-language privacy page in English and French: nothing collected, what is stored on the device, hosting provider, no ads, your rights | `apps/game/public/privacy.html` |
| Ad slot | A stub only: hidden by default, race-finished card only, never during a race; `?adsdemo=1` shows a labelled box to check the layout; no ad code, no network. `ship:check` refuses to pass if it is switched on | `apps/game/src/ui/adSlot.ts` |
| Page metadata | Title, description, social-preview card, web manifest, favicon and app icons from a new logo mark, robots.txt, 404 page | `apps/game/index.html`, `public/` |
| Security headers (also converted to Vercel's `vercel.json`) | Content-Security-Policy (self only, WebAssembly allowed for Draco, no eval), no framing, no sniffing, restrictive permissions, sensible caching | `apps/game/public/_headers` |
| Release tooling | `ship:check` (files, budgets, no stale or junk files, placeholders), `ship:verify` (the built game in real Chrome under the production headers), `deploy` (Vercel production upload of the finished build, with a `--dry-run`) | `tools/ship/*`, `docs/LAUNCH_CHECKLIST.md` |
| French review | One file with all 169 interface strings and all 72 spoken lines next to the English | `docs/FRENCH_REVIEW.md` (`npm run i18n:export`) |
| Smaller download | Facade atlases re-encoded as WebP (2.1 MB to 0.4 MB); release builds no longer publish source maps | `tools/art/to-webp.ts`, `apps/game/vite.config.ts` |

## Checks

| Check | Result |
|---|---|
| Unit tests, lint, typecheck | green (see the final numbers in the chat summary) |
| Browser tests | green, including new ones for the credits screen, privacy page, ad slot, models served and the phone budget |
| `ship:verify`: built game in real Chrome under the production CSP | 245 responses, all with the policy; **no blocked requests, no third-party requests, no console errors** |
| Lighthouse (desktop, release served locally with the real headers) | **Accessibility 100, Best Practices 100, SEO 100, Performance 74** (largest contentful paint 4.3 s with this Mac's software graphics; transfer 4.0 MB, was 6.7 MB) |
| Initial JavaScript | 250 kB gzipped (budget 2,048 kB) |
| First race download | about 3.5 MB before compression |
| Whole site | 54.9 MB in 1,657 files, far under static-hosting limits |

Problems the checks found and I fixed: the first Content-Security-Policy blocked the textures embedded in the car models (they load through `blob:` URLs); zod's startup probe for `eval` was reported as a security violation (now switched off in the browser); the privacy and 404 pages made the browser request a missing `/favicon.ico`; a stale 2 MB PNG atlas would have shipped; two dialogs had no accessible name and the page blocked zoom.

## What is still yours

1. The **native French review** (`docs/FRENCH_REVIEW.md`) and a **real phone and gamepad test** (list in `docs/LAUNCH_CHECKLIST.md`).
2. Optional: your **own domain** instead of the free `*.vercel.app` address.
3. A trademark search for the name "Paname Rush" (the code and assets use no real brand, but the name itself has not been cleared; not legal advice).

## Also finished in this step (the art polish)

- **Tuk-tuk drivers**: the three characters from the people sheet (flat cap and sailor shirt; ponytail, round sunglasses and racing jacket; beard, beanie and scarf) are now rival driver styles. Built in code, not Blender, because the player's driver is animated.
- **Kiosk**: placed beside every second Métro entrance, facing the road (`apps/game/src/world/kiosks.ts`, tested). These are placed, not taken from OpenStreetMap, which does not map newsstands consistently.
- **Shopfront mix**: each 7.2 m ground-floor bay now draws its shop from a weighted list (more cafés, doors and arcades; fewer pharmacies and florists), so a street changes shop along a building.

## Decisions made

- Ads: stub only, as agreed; adding real ads needs the privacy page, a consent prompt and the CSP changed together (written in `adSlot.ts` and the checklist).
- No analytics of any kind, so the privacy page can truthfully say nothing is collected and no cookie banner is needed (the save file in local storage is strictly necessary).
- Embedding the game in other sites is blocked (`frame-ancestors 'none'`). If you later want a games portal to embed it, that line changes.
- Pinch zoom on menus is allowed (it helps low-vision players); touch gestures during a race are still captured by the game.

## Not done

- Multiplayer (Phase 7), by decision.
- The remaining prop-sheet items (bench, bistro set, bookseller box, bin): not modelled.
- A real-device pass: phone performance, gamepad feel, sound mix.
