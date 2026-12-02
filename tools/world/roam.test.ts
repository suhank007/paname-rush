import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FreeGround, HeightField, Rng, Sim, Track, decodeChunk, makeInput, parseTrack, buildTestTrack, placeVehicle, WorldManifestSchema, type ChunkCollision } from '@paname/shared';

/**
 * Free roam on the real baked map: the car is driven all over Paris with random controls and must never cross a wall (a building, the edge of
 * the Seine, a bridge parapet), at any speed. Needs `npx tsx tools/world/bake-world.ts --name paris --tiles -10,-9,0,1`; skipped when the data is not there (the
 * baked world is not in the repository).
 */
// the stage the game ships is `paris` (the Eiffel Tower to Sacre-Coeur, about 30 km2); the small `centre` bake does as a fallback
const dir = [resolve(__dirname, '../../data/world/paris'), resolve(__dirname, '../../data/world/centre')].find((d) => existsSync(resolve(d, 'world.manifest.json'))) ?? resolve(__dirname, '../../data/world/paris');
const have = existsSync(resolve(dir, 'world.manifest.json'));

interface Segs {
  cx: number;
  cz: number;
  walls: Float32Array;
}

describe.skipIf(!have)('free roam on the baked map of Paris', { timeout: 240_000 }, () => {
  const manifest = WorldManifestSchema.parse(JSON.parse(readFileSync(resolve(dir, 'world.manifest.json'), 'utf8')));
  const { file, ...meta } = manifest.terrain!;
  const buf = readFileSync(resolve(dir, file));
  const field = HeightField.decode(meta, buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  const ground = new FreeGround(field);
  const byChunk = new Map<string, Segs>();
  let totalWalls = 0;
  let decks = 0;
  for (const c of manifest.chunks) {
    const b = readFileSync(resolve(dir, c.file));
    const data = decodeChunk(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
    const col: ChunkCollision | undefined = data.collision;
    if (!col) continue;
    const key = `${Math.floor(c.x / manifest.chunkSize)}_${Math.floor(c.z / manifest.chunkSize)}`;
    ground.addChunk(key, c.x, c.z, col);
    byChunk.set(key, { cx: c.x, cz: c.z, walls: col.walls });
    totalWalls += col.walls.length / 4;
    decks += col.decks.length / 7;
  }
  const scene = JSON.parse(readFileSync(resolve(dir, 'scene.json'), 'utf8')) as { spawns: Array<{ x: number; z: number; h: number }> };

  /** Walls of the chunk around (x, z) and its eight neighbours, in world coordinates. */
  const near = (x: number, z: number): number[] => {
    const out: number[] = [];
    const cx = Math.floor(x / manifest.chunkSize);
    const cz = Math.floor(z / manifest.chunkSize);
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const c = byChunk.get(`${cx + dx}_${cz + dz}`);
        if (!c) continue;
        for (let i = 0; i < c.walls.length; i += 4) out.push(c.walls[i]! + c.cx, c.walls[i + 1]! + c.cz, c.walls[i + 2]! + c.cx, c.walls[i + 3]! + c.cz);
      }
    }
    return out;
  };
  /** True when the step p0 -> p1 properly crosses the wall a -> b. */
  const crosses = (p0x: number, p0z: number, p1x: number, p1z: number, ax: number, az: number, bx: number, bz: number): boolean => {
    const d = (p1x - p0x) * (bz - az) - (p1z - p0z) * (bx - ax);
    if (Math.abs(d) < 1e-12) return false;
    const t = ((ax - p0x) * (bz - az) - (az - p0z) * (bx - ax)) / d;
    const u = ((ax - p0x) * (p1z - p0z) - (az - p0z) * (p1x - p0x)) / d;
    return t > 0 && t < 1 && u > 0 && u < 1;
  };

  it('has the walls and bridges baked', () => {
    expect(totalWalls).toBeGreaterThan(50_000);
    expect(decks).toBeGreaterThan(40);
    expect(scene.spawns.length).toBeGreaterThan(0);
  });

  it('keeps cars that are driven at random from the start point out of every wall, however hard they hit', () => {
    const track = new Track(parseTrack(buildTestTrack()));
    track.ground = ground;
    const sp = scene.spawns[0]!;
    const input = makeInput();
    const visited = new Set<string>();
    let travelled = 0;
    let steps = 0;
    for (let seed = 0; seed < 8; seed++) {
    const sim = new Sim(track);
    const v = sim.addVehicle(0);
    placeVehicle(v, track, sp.x, sp.z, sp.h + seed * 0.8, 0);
    const rng = new Rng(20261202 + seed * 7919);
    let steer = 0;
    let stuck = 0;
    let reverse = 0;
    let reverseSteer = 0;
    let walls = near(v.x, v.z);
    let wallsAt = `${Math.floor(v.x / 160)}_${Math.floor(v.z / 160)}`;
    // 6 minutes of driving, from eight different headings,: full throttle with a wandering steer that mostly goes straight (so it reaches full speed on the long streets), a back-up
    // when it is wedged against a building, now and then a drift and nitro, so it hits walls at every speed and angle
    for (let t = 0; t < 60 * 60 * 6; t++) {
      if (t % 12 === 0) steer = steer * 0.82 + (rng.next() - 0.5) * 0.5;
      stuck = Math.abs(v.u) < 1.5 ? stuck + 1 : 0;
      if (stuck > 45 && reverse === 0) {
        reverse = 100;
        reverseSteer = rng.next() < 0.5 ? -1 : 1;
      }
      if (reverse > 0) {
        reverse--;
        input.throttle = 0;
        input.brake = 1;
        input.steer = reverseSteer;
        if (reverse === 0) stuck = 0;
      } else {
        input.throttle = 1;
        input.brake = 0;
        input.steer = Math.max(-1, Math.min(1, steer));
      }
      input.drift = rng.next() < 0.004 ? !input.drift : input.drift;
      input.nitro = t % 900 < 150;
      const x0 = v.x;
      const z0 = v.z;
      sim.step([input]);
      steps++;
      travelled += Math.hypot(v.x - x0, v.z - z0);
      const key = `${Math.floor(v.x / 160)}_${Math.floor(v.z / 160)}`;
      visited.add(key);
      if (key !== wallsAt) {
        wallsAt = key;
        walls = near(v.x, v.z);
      }
      for (let i = 0; i < walls.length; i += 4) {
        if (crosses(x0, z0, v.x, v.z, walls[i]!, walls[i + 1]!, walls[i + 2]!, walls[i + 3]!)) {
          throw new Error(`the car went through a wall at step ${steps} near (${v.x.toFixed(1)}, ${v.z.toFixed(1)}) at ${(v.u * 3.6).toFixed(0)} km/h`);
        }
      }
      expect(Number.isFinite(v.x) && Number.isFinite(v.z)).toBe(true);
    }
    }
    expect(travelled).toBeGreaterThan(8_000); // it really drove, it was not stuck at the spawn
    expect(visited.size).toBeGreaterThan(6); // and covered several chunks of streets
  });

  it('puts the car on the bridge deck, not in the river, when it drives over the Seine', () => {
    // every deck piece: its middle is higher than the river bed under it, and the ground height follows the deck
    let checked = 0;
    for (const [, c] of byChunk) void c;
    for (const c of manifest.chunks) {
      const b = readFileSync(resolve(dir, c.file));
      const col = decodeChunk(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)).collision;
      if (!col) continue;
      for (let k = 0; k < col.decks.length / 7; k++) {
        const o = k * 7;
        const mx = (col.decks[o]! + col.decks[o + 2]!) / 2 + c.x;
        const mz = (col.decks[o + 1]! + col.decks[o + 3]!) / 2 + c.z;
        const deckY = (col.decks[o + 5]! + col.decks[o + 6]!) / 2;
        expect(ground.heightAt(mx, mz)).toBeGreaterThanOrEqual(deckY - 0.05);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(40);
  });
});
