# data/derived — baked districts (derived from OpenStreetMap)

Everything in this directory is derived from OpenStreetMap data and is therefore a *derived database* under the
**Open Database Licence (ODbL) 1.0**: https://opendatacommons.org/licenses/odbl/1-0/

- © OpenStreetMap contributors, https://www.openstreetmap.org/copyright
- `terrain.bin` and the road heights in `track.json` additionally contain ground elevation from IGN RGE ALTI® (Licence Ouverte 2.0, © IGN), attributed in `CREDITS.md` and each `world.manifest.json`.
- Each `track.json` records the OSM data timestamp, the query hashes and the recipe hash it was built from (`provenance`).
- If you publish or distribute the game, publish this directory (or an equivalent offer of the data) under ODbL and keep
  the attribution visible in the game and in `CREDITS.md`.
- Rebuild any district with `npm run district -- <NN> [--offline]`; see `docs/DATA_PIPELINE.md`.

This is not legal advice; have the licence reviewed before launch.
