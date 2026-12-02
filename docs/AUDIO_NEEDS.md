# AUDIO_NEEDS — sound list, specs and CC0 sources

Rule: **CC0 only** (or your own work). CC-BY is acceptable only with credit in `CREDITS.md` if you decide to allow it. Check the licence on each file page at download time and log it in `docs/ASSET_LOG.md`. I cannot vouch for individual files in advance; the "where to look" column gives search routes, not specific assets.

Status: Phase 1 ships only a **synthesised horn** (generated in code, no licence needed). The rest is needed for Phase 6.

## Format

Deliver masters as **WAV 48 kHz, 16-bit** (loops must loop seamlessly, no click). The build will encode to OGG Vorbis for the web. Name files exactly as in the table and drop them into `assets/incoming/audio/`.

## Sound effects

| ID | What | Length | Loop | Notes |
|---|---|---|---|---|
| `engine_idle` | electric motor hum, small vehicle | 2 s | yes | quiet, with a faint whine |
| `engine_low` | motor under light load | 2 s | yes | pitch ≈ 120 Hz fundamental |
| `engine_mid` | motor mid load | 2 s | yes | |
| `engine_high` | motor at full load | 2 s | yes | game crossfades layers by speed and pitch-shifts them |
| `tyre_squeal` | tyres sliding on asphalt | 2 s | yes | for drifting |
| `cobble_rumble` | wheels on cobblestone | 2 s | yes | |
| `wall_scrape` | metal scraping a barrier | 1.5 s | yes | |
| `horn` | cheerful two-tone "meep-meep" | 0.5 s | no | replaces the synthesised one (optional) |
| `crash_light` / `crash_heavy` | impacts, 3 variations each | 0.4–1 s | no | |
| `nitro_ignite` | whoosh + ignition | 0.7 s | no | |
| `nitro_loop` | rushing boost loop | 1.5 s | yes | |
| `pickup` | canister collected chime | 0.4 s | no | bright |
| `drift_boost_1` / `_2` / `_3` | rising "ding" per tier | 0.4 s | no | |
| `countdown_beep` / `countdown_go` | 3-2-1 beeps and GO | 0.3 / 0.6 s | no | |
| `lap_chime` / `final_lap` | lap complete, final-lap sting | 0.8 / 1.5 s | no | |
| `finish_fanfare` | race finished | 3 s | no | |
| `weapon_fire` / `weapon_hit` | non-violent confetti/pigeon-style effects | 0.5 s | no | |
| `siren_generic` | generic two-tone police siren | 3 s | yes | not a specific real-world siren |
| `wrong_way` | warning beep | 0.5 s | no | |
| `ui_click` / `ui_hover` / `ui_back` | menu sounds | 0.1–0.2 s | no | |
| `rain_light` / `rain_heavy` | rain on ground | 8 s | yes | seamless |
| `ambience_day` | Paris street, distant traffic, birds | 20 s | yes | stereo |
| `ambience_night` | night street, distant traffic, wind | 20 s | yes | stereo |
| `church_bells` | distant bells (optional flavour) | 6 s | no | |

## Music (3 tracks)

| ID | Mood | Length | Loop |
|---|---|---|---|
| `music_menu` | warm accordion / jazz-manouche lounge, relaxed, 90–100 BPM | 2–3 min | yes |
| `music_race_day` | upbeat electro-swing or French-house groove, 120–128 BPM | 2–3 min | yes |
| `music_race_night` | moody synthwave / chill-electro, 105–115 BPM | 2–3 min | yes |

## Where to look (verify each licence)

| Source | What it's good for | Licence note |
|---|---|---|
| Freesound.org | sound effects, ambience | Use the licence filter **"Creative Commons 0"**; files are per-author, so check each page |
| OpenGameArt.org | effects, music loops | Filter by **CC0**; again per file |
| Kenney.nl audio packs | UI, impacts, casual SFX | published as CC0 |
| FreePD.com | music | public-domain/CC0 collection; check each track page |
| Free Music Archive | music | filter by **CC0**; many tracks are CC-BY or NC, which do not qualify |
| Musopen | classical recordings | recordings vary (public domain vs licensed); check each |

**Excluded by your rule** (not CC0/CC-BY): Pixabay's own licence, Sonniss GDC bundles, YouTube Audio Library, most "royalty-free" stock sites.

## Original audio (counts as "your own")

If you prefer to generate sounds or music with your own tools (your Higgsfield or ElevenLabs plans, for example), that is allowed as "your own", subject to those services' commercial terms. Tell me and I can prepare the prompts, trim/loop the files and write the encoder step.

## Mix targets (for Phase 6)

Master peaks below −1 dBTP; effects around −18 to −12 LUFS short-term; music around −20 LUFS integrated so it sits under effects; engine and tyre layers duck music slightly at high speed. Mute (M) and a master volume are always available.

## Current state (Phase 6)

All audio is synthesised in the browser (`apps/game/src/audio/engine.ts`): engine (electric whine for the tuk-tuk, buzzy motor for toy racers), tyre squeal, wind, rain, impacts, weapons, knock-outs, sirens, UI blips and a generated musette waltz. It is a working stand-in with master / effects / music sliders. A sound designer would replace each with recorded or designed samples named as listed above; the mix buses and volume controls stay.
