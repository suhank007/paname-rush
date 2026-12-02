# Phase 6 plan — meta, polish, city kit and toy-car garage

Approved by you on 2026-12-01 (city kit and toy-car garage are inside this phase; the native French review comes after it). Phases left after this one: **7 multiplayer (optional, I ask you first)** and **8 ship (final)**.

## Order of work (each step ends with the gates: lint, typecheck, unit tests, e2e, budgets)

| Step | What | Why first |
|---|---|---|
| **6A** | **Saves and progression**: versioned save (v2) with migration from the old setup key, points, unlocks, best laps, stats, daily challenge, settings; a points screen at the end of a race | everything else (garage, unlocks, settings) stores into it |
| **6B** | **Toy-car garage**: vehicle spec v2 (four wheels), four original die-cast-style toy racers modelled in Blender (no Mattel / Hot Wheels names, marks or designs), garage screen with preview, buy with points, pick your car; the tuk-tuk stays the default and the rivals keep driving tuk-tuks | your top request |
| **6C** | **City kit**: a richer facade (shopfront variety at ground level, continuous balconies, zinc top floor, drawn into a new facade atlas and chosen in the shader, so no extra triangles), and Blender street-furniture models (Morris column, Wallace fountain, Métro entrance, kiosk, café terrace, bouquiniste box, bench, plane tree) placed from OpenStreetMap, including real cafés | the biggest realism gain |
| **6D** | **Audio** (all synthesised in the browser, no files): engine, tyres, wind, rain, impacts, weapons, sirens, UI, with master / effects / music sliders | currently only beeps |
| **6E** | **Controls and polish**: gamepad, touch controls, settings screen (volume, quality, language, controls help with AZERTY-aware key labels), loading screen, mobile pass (fullscreen, orientation, safe areas) | phone and controller players |

## What I cannot do alone

- **Real-phone testing and real-controller testing.** I test with emulation; you test on a phone and a pad.
- **Real music and sound design.** The synthesised audio is a stand-in; `docs/AUDIO_NEEDS.md` lists what a sound designer would deliver.
- **Judging the toy cars' charm.** I model original designs from the brief in `docs/CITY_KIT_BRIEF.md`; you tell me which to change.
- **Native French review**: after this phase, as agreed.

## Design rules I will hold

- Original toy-car designs and names only (no Hot Wheels, Matchbox, real car makers or their marks).
- Phone budget stays ≤ 80 draw calls and ≤ 150k triangles; the facade kit adds no geometry.
- Every new string in English and French (`i18n.ts`); saves are versioned with a migration test.
- No ad code (Phase 8 has the stub), no network calls from the game except loading its own files.
