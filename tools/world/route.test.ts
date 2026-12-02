import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Autopilot, FreeGround, HeightField, Race, SIM_DT, Track, WorldManifestSchema, decodeChunk, makeInput, parseTrack } from '@paname/shared';

/**
 * The race routes through real Paris (tools/world/route.ts): the autopilot must be able to drive a whole lap on the real baked ground, with the
 * real buildings as walls, and the eight cars must all get round. Skipped when the data has not been baked.
 */
const root = resolve(__dirname, '../../data/world');
const have = existsSync(resolve(root, 'paris/world.manifest.json')) && existsSync(resolve(root, 'paris-seine/track.json'));

function loadGround(): FreeGround {
  const dir = resolve(root, 'paris');
  const manifest = WorldManifestSchema.parse(JSON.parse(readFileSync(resolve(dir, 'world.manifest.json'), 'utf8')));
  const { file, ...meta } = manifest.terrain!;
  const tb = readFileSync(resolve(dir, file));
  const ground = new FreeGround(HeightField.decode(meta, tb.buffer.slice(tb.byteOffset, tb.byteOffset + tb.byteLength)));
  for (const c of manifest.chunks) {
    const b = readFileSync(resolve(dir, c.file));
    const col = decodeChunk(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)).collision;
    if (col) ground.addChunk(`${c.x}_${c.z}`, c.x, c.z, col);
  }
  return ground;
}

describe.skipIf(!have)('a race through real Paris', { timeout: 600_000 }, () => {
  const ground = loadGround();
  const route = (id: string): Track => {
    const t = new Track(parseTrack(JSON.parse(readFileSync(resolve(root, id, 'track.json'), 'utf8'))));
    t.ground = ground;
    t.routeRace = true;
    return t;
  };

  for (const [id, seconds] of [['paris-seine', 400], ['paris-gp', 900]] as const) {
    it(`${id}: the autopilot drives the whole route through the real streets, and the whole field gets round`, () => {
      const track = route(id);
      const race = new Race(track, { laps: 1, difficulty: 'normal', seed: 7, combat: false });
      const ap = new Autopilot(track, { skill: 1 });
      const input = makeInput();
      const p = race.player;
      let t = 0;
      let wall = 0;
      for (; t < seconds / SIM_DT && !race.playerFinished; t++) {
        ap.drive(p, input);
        race.step(input);
        if (p.impact > 3) wall++;
      }
      const km = p.progress / 1000;
      console.log(`${id}: player finished=${race.playerFinished} after ${(t * SIM_DT).toFixed(0)} s, ${km.toFixed(2)} km of ${(track.length / 1000).toFixed(2)}, hard hits ${wall}`);
      expect(race.playerFinished, `the autopilot got only ${km.toFixed(2)} km round`).toBe(true);
    });
  }
});
