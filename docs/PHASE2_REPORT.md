# Phase 2 report — Race loop

Status: **complete, awaiting your approval before Phase 3.**

## What exists

- **A real race**: setup menu (laps 1/3/5, difficulty Easy/Normal/Hard, time of day, language), 3-2-1-GO countdown with beeps, 8 tuk-tuks on the grid (you in 8th, 7 AI rivals ahead), lap counting, live standings with gaps, position box, lap timer and best lap, "FINAL LAP" callout, a results screen with everyone's time and best lap, pause menu (resume, restart, back to setup), race again.
- **Rivals**: 7 AI drivers with names (Amélie, Baptiste, Camille, Dominique, Étienne, Fanny, Gaspard), each with a different livery. Three tiers: **Easy** rivals are slow, wobble a little and never use drift or nitro; **Normal** drift the tight corners and use nitro; **Hard** drift aggressively and corner harder. All tiers use mild rubber-banding (catch up when far behind you, ease off when far ahead), lane preferences, avoidance of cars just ahead, and recover if they get stuck.
- **A driver in every seat**: you (red beret, Breton-striped shirt) with head and arms that follow the steering; the rivals are three baked variants (beret, cap, bare-headed) with colour variation.
- **English and French** everywhere: menus, HUD, toasts, countdown, results, pause. Switch on any screen. Every new string goes through one translation table, and a unit test fails if any string lacks a French version or has mismatched placeholders.
- **Shared, deterministic race logic** in `packages/shared/src/race`: grid, countdown, laps, finishing, standings, rival AI. It has no rendering code, so the Phase 7 server can run the same race.

Screenshots: [race](screenshots/phase2-race.png), [driver view](screenshots/phase2-driver-view.png), [setup](screenshots/phase2-setup.png), [finish (EN)](screenshots/phase2-finish-en.png), [finish (FR)](screenshots/phase2-finish-fr.png), [HUD (FR)](screenshots/phase2-hud-fr.png), [sunset](screenshots/phase2-sunset.png), [night](screenshots/phase2-night.png).

## Quality gates (run on 2026-12-01)

| Gate | Result |
|---|---|
| `npm run typecheck` (strict), `npm run lint` | clean |
| `npm test` | **31/31** pass, including the exit gate: an 8-car, 3-lap race is deterministic (same config gives identical standings, times and lap splits) and every racer finishes |
| `npm run e2e` (real Chrome) | **5/5** pass, 0 console errors: full race to the results screen, language switch on the finish screen, race again, menus, pause/restart, French from boot, keyboard, night/sunset/all cameras |
| `npm run build` | initial JS **215 KB gzipped** (cap 2 MB) |
| `npm run perf`, live 8-car race | 60 fps on both quality levels, also with a 4× CPU throttle. **High: 122 draw calls, 139k triangles. Low: 71 draw calls, 74k triangles** (budgets: 150 and 400k desktop, 80 and 150k phone) |

### A problem the tests caught

My first version drew **538 calls** with 8 cars (each car about 20 meshes plus about 25 for the driver, all drawn twice for shadows). It still ran at 60 fps on this Mac but would have been hopeless on a phone. I fixed it by rendering the 7 rivals with GPU instancing (one draw per part for all of them, with all liveries packed into one texture sheet and picked per car in the shader), baking rival drivers into single meshes, and merging the player's driver to 5 draws. A second catch: the finish screen hid the language buttons, so I added a language switch to the setup, pause and finish screens.

### Honest caveats

- Frame rates are from this fast Mac, not a phone. The low-quality draw-call count (71) is under the phone budget, but a real device check is still pending (Phase 6).
- The rivals' tiers were tuned with an autopilot standing in for you. In headless races the pack finishes within about 1–3 s of each other (that is the rubber-banding working). Easy rivals finish about 10 s behind a competent player, Hard about 2 s ahead. **How it feels with a human driver is unknown until you play it.**
- Rival drivers are static figures (no head turning or arm movement); only your driver animates.
- After you finish, the other racers' finish times come from fast-forwarding the simulation instantly, so you do not watch them cross the line.
- The French was written by me. It should be reviewed by a native speaker before launch (tone and wording).
- There are no name tags above the rivals, no minimap, no wrong-way warning yet (Phase 5).

## Your feedback and where it lands

| You said | What I did or will do |
|---|---|
| Steering, drift, nitro, cameras feel good | Kept as they were. |
| No one sits in the driving seat | **Done.** Player and rival drivers. |
| There should be other racers | **Done.** 7 AI rivals, 3 difficulty tiers. |
| Text should be in French and English | **Done** for everything that exists; **all future text will be bilingual** by construction. |
| The area does not look like Paris; I want real streets, arrondissement by arrondissement, "from Google Street View or somewhere else" | **Phase 3 (next).** I **cannot use Google Street View or Google Maps data**: its terms forbid extracting or storing its imagery or map data for use in another product, and it would break your own rule of CC0/CC-BY assets only. Instead the plan uses OpenStreetMap (roads, building footprints, heights, landmarks, ODbL) plus French open data (Paris Open Data and IGN publish building and tree data under open licences; I will check each dataset's licence before using it). You can still look at Street View yourself as a reference for how things should look, and anything you photograph or own can be used. |
| Weapons in the tuk-tuk, kill someone on the street, fighting, police chase with shouting and abusive language in French | **Phase 5** (weapons, police, pedestrians), designed with you first. Needs your decisions below. |

## Questions

1. **Violence level (decides how I build Phase 5).**
   - **A, cartoon action (my recommendation):** a gun/launcher in the tuk-tuk, pedestrians and cars get knocked flying with stars and a "KO", no blood, no deaths. Police chase with sirens, shouting and a bust penalty. Plays well, and ad networks and browser-game portals accept it.
   - **B, mature:** actual shooting and killing pedestrians. I can build it, but ad networks (including Google's) and most browser-game portals restrict or reject violent content, it would need an age gate, and your ad-slot revenue plan gets much harder. It can still live on your own domain.
   - Reply "A" or "B" (or describe a mix).
2. **French shouting and insults.** Rivals, pedestrians and police shouting is easy and fun ("Non mais ça va pas ?!", "Espèce de chauffard !", "Dégage !"). I would add a language-intensity setting (family-friendly default, stronger swearing opt-in). **One hard limit:** no slurs or hate speech aimed at groups, which is illegal in France and banned by every platform. The voice lines would be generated (your ElevenLabs or Higgsfield plan counts as "your own") with bilingual subtitles. OK?
3. **"Fighting"**: do you mean punching or kicking rivals from the tuk-tuk as you pass, a fistfight if you get out, or something else?
4. **Phase 3 routes**: I will propose waypoints for **8e (Étoile, Champs-Élysées, Concorde)** and **18e (Montmartre)**, with a top-down preview, before building them. Any specific streets or landmarks you want included?
5. **Approve Phase 3?** Reply "go" to start the OpenStreetMap pipeline, or list changes first.
