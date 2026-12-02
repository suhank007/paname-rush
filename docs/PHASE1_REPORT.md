# Phase 1 report — Prototype

Status: **complete, awaiting your approval before Phase 2.**

## What exists

- A playable prototype: `npm run dev`, drive a tuk-tuk round a hand-built 1.17 km street-grid circuit. Gas/brake/steer, drift (with charge and tiered boost), nitro (pickups and drift fill the meter), four cameras, reset to road, pause, mute, horn, livery cycling, morning/sunset/night lighting.
- **Deterministic simulation** in `packages/shared` (fixed 60 Hz, seeded, no DOM or Three.js). Humans, the autopilot and (later) AI and network clients all emit the same `InputFrame`. ESLint enforces the purity.
- **Real track format**: the test circuit is written through `track.json` schema v1 (validated with Zod), so Phase 3 swaps data, not code.
- **Tuk-tuk model**: built in Blender 5.1.2 from `tools/blender/build_tuktuk.py`, exported as a Draco `.glb` that passes the spec validator (4,756 triangles, 1.47×1.74×2.72 m, one 2048² atlas, correct node names). 9 livery atlases and a UV template were generated with it. A code-built placeholder with identical node names is the fallback if the `.glb` fails to load.
- Docs: `ASSET_SPEC.md`, `HIGGSFIELD_BRIEFS.md`, `AUDIO_NEEDS.md`, `ASSET_LOG.md`, `CREDITS.md`, `README.md`. Drop folders exist under `assets/incoming/`.

Screenshots (from the Playwright run): [chase](screenshots/phase1-chase.png), [top-down](screenshots/phase1-topdown.png), [sunset](screenshots/phase1-sunset.png), [night](screenshots/phase1-night.png). Open the Blender source at `assets/generated/tuktuk/tuktuk.blend`.

## Quality gates (all run on 2026-12-01)

| Gate | Result |
|---|---|
| `npm run typecheck` (strict) | clean |
| `npm run lint` | clean |
| `npm test` | 16/16 pass |
| `npm run build` | clean; initial JS **204 KB gzipped** (cap 2 MB, internal target 500 KB) |
| `npm run e2e` (real Chrome) | 3/3 pass, **0 console errors**: autopilot completes a lap in 41.9 s; keyboard gas/brake/camera/reset/pause; sunset, night and all cameras |
| `npm run assets:check` | OK |
| Frame rate (`npm run perf`) | 60 fps at both quality levels, also with a 4× CPU throttle. 70 draw calls and 59k triangles on high, 40 and 33k on low (budget: 150 and 400k). |

### Honest caveats on those numbers

- The 60 fps figure is from **this Mac** in headless Chrome, which is much faster than a "mid-range laptop" and far faster than a phone. The 4× throttle is a rough stand-in. A real phone check by you is still required (planned for Phase 6).
- The "finish one lap" smoke test fast-forwards the sim with the autopilot. It proves the loop, rendering and lap logic, not human feel.
- Drift tuning is verified numerically only. In scripted laps drifting beats clean cornering by about 2.7 s, but **I have not felt it with hands on a keyboard, and neither has any test**. Parameters live in `DEFAULT_PARAMS` (`packages/shared/src/sim/types.ts`). Please play it and tell me what feels wrong.

## Decisions and deviations from the plan

| Item | What I did | Why |
|---|---|---|
| TypeScript version | 6.0.3, not the newest 7.0.2 | `typescript-eslint` does not support TS 7 yet |
| `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` | **not enabled** (all other strict flags are) | typed-array hot loops would need `!` on every access; I can revisit |
| Test circuit | redesigned once | the first oval had 20 m+ corners; even flat-out laps barely slid, so drift was pointless. The grid layout with 15 m corners makes drifting the fastest style |
| Drift balance | drift grip is *higher* than normal grip; normal cornering has a speed penalty | otherwise drifting slid wide and lost to clean driving |
| Tuk-tuk | I modelled the first-pass placeholder via a Blender script | you said to start with Blender; your model replaces it with no code changes |
| GitHub / issues / PR | none | you dropped GitHub; no commits were made and there is no git repo yet |
| Bundle | Vite also emits extra Draco decoder copies (~1.3 MB, not loaded at runtime) | harmless for the first load; I will tidy it in a later pass |
| Zod in the client | included (validates `track.json`) | small; could be dev-only later |

## Not in Phase 1 (by plan)

Gamepad and touch input (Phase 6), full audio (Phase 6; only a synthesised horn exists), laps/standings/AI rivals (Phase 2), OSM data (Phase 3), weather/rain (Phase 4), weapons, police, minimap (Phase 5). No GIF was recorded; screenshots only.

## Known rough edges

- Placeholder look: flat-shaded buildings, procedural textures, a simple sky gradient. It is there to test driving, not to represent final art.
- The `T` autopilot toggle and `window.__paname` exist only with `?debug=1` (or the dev server).
- The tuk-tuk is dark when it drives through building shadow at high noon; lighting tuning comes with Phase 4.

## What I need from you

1. **Play it** (`npm run dev`, or open the dev URL) and tell me about steering, drift and nitro feel, camera, and anything that looks wrong.
2. Optional: open `assets/generated/tuktuk/tuktuk.blend` in Blender. If you want a different shape, tell me, or replace it with your own model (`ASSET_SPEC.md`).
3. Optional, whenever you like: start Higgsfield generations from `HIGGSFIELD_BRIEFS.md` and drop files in `assets/incoming/higgsfield/`.

## Proposed Phase 2 (race loop)

Laps and checkpoints with proper race start (countdown), 7 AI rivals (autopilot-based, Easy/Normal/Hard foundations), live standings, lap timer and best lap, finish screen, pause menu and restart, car-to-car collisions already in the sim. Exit gate: an 8-car 3-lap race is deterministic in a headless test, plus the Playwright smoke test through a full race.

## Questions

1. **Approve Phase 2?** Reply "go" or list changes first.
2. **Domain and hosting for launch** (you referenced autorush.autos): I will use Cloudflare Pages by direct upload (no Git needed) and a custom domain. Do you already have a domain in mind? This does not block Phase 2.
3. **Local Git**: I made no commits. Want me to run `git init` locally (no GitHub) so changes can be undone? Default: yes, local only.
