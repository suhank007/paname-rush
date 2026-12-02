import { describe, expect, it } from 'vitest';
import { Race } from '../race/race';
import { Sim, SIM_DT } from '../sim/sim';
import { makeInput } from '../sim/types';
import { placeVehicle } from '../sim/vehicle';
import { parseTrack } from '../track/schema';
import { buildTestTrack } from '../track/testTrack';
import { Track, type Contact } from '../track/track';
import { decodeChunk, encodeChunk, type ChunkCollision } from './chunk';
import { FreeGround } from './ground';
import { HeightField } from './terrain';

const flat = (): HeightField => HeightField.flat(-500, -500, 10, 101, 101);

/** A free-roam track: the stub loop of a world map, with the free ground attached. */
function roamTrack(ground: FreeGround): Track {
  const t = new Track(parseTrack(buildTestTrack()));
  t.ground = ground;
  return t;
}

/** One building 20 x 20 m with its south-west corner at the chunk-local origin, as four wall segments. */
const block = (x: number, z: number, w: number, d: number): number[] => [x, z, x + w, z, x + w, z, x + w, z + d, x + w, z + d, x, z + d, x, z + d, x, z];

describe('chunk codec: collision', () => {
  it('round-trips walls and decks within the quantisation, and the older format still decodes', () => {
    const collision: ChunkCollision = {
      walls: Float32Array.from([-70.5, 12.25, 33.1, 12.25, 33.1, 12.25, 33.1, -40.7]),
      decks: Float32Array.from([-10, -60, -10, 60, 18.4, 6.2, 6.9]),
    };
    const src = { meshes: [], collision };
    const back = decodeChunk(encodeChunk(src));
    expect(back.collision).toBeDefined();
    collision.walls.forEach((v, i) => expect(Math.abs(back.collision!.walls[i]! - v)).toBeLessThanOrEqual(1 / 64 + 1e-6));
    collision.decks.forEach((v, i) => expect(Math.abs(back.collision!.decks[i]! - v)).toBeLessThanOrEqual((i === 4 ? 1 / 32 : 1 / 64) + 1e-6));
    expect(decodeChunk(encodeChunk({ meshes: [] })).collision).toBeUndefined();
  });
});

describe('FreeGround', () => {
  it('pushes a circle out of a wall along the wall normal, and forgets a chunk that was removed', () => {
    const g = new FreeGround(flat());
    g.addChunk('0_0', 80, 80, { walls: Float32Array.from(block(0, 0, 20, 20)), decks: new Float32Array(0) });
    const c: Contact = { nx: 0, nz: 0, depth: 0 };
    // the south face of the block is the segment z = 80 (chunk-local 0 + centre 80); a circle just south of it
    expect(g.queryCircle(90, 79.5, 0.8, c)).toBe(true);
    expect(c.nz).toBeLessThan(-0.99);
    expect(c.depth).toBeCloseTo(0.3, 5);
    expect(g.queryCircle(90, 77, 0.8, c)).toBe(false);
    g.removeChunk('0_0');
    expect(g.queryCircle(90, 79.5, 0.8, c)).toBe(false);
    expect(g.wallCount).toBe(0);
  });

  it('reuses chunk slots after a removal without confusing two chunks', () => {
    const g = new FreeGround(flat());
    const c: Contact = { nx: 0, nz: 0, depth: 0 };
    g.addChunk('a', 0, 0, { walls: Float32Array.from(block(0, 0, 10, 10)), decks: new Float32Array(0) });
    g.addChunk('b', 200, 0, { walls: Float32Array.from(block(0, 0, 10, 10)), decks: new Float32Array(0) });
    g.removeChunk('a');
    g.addChunk('c', 400, 0, { walls: Float32Array.from(block(0, 0, 10, 10)), decks: new Float32Array(0) });
    expect(g.queryCircle(5, -0.4, 0.8, c)).toBe(false); // chunk a is gone
    expect(g.queryCircle(205, -0.4, 0.8, c)).toBe(true);
    expect(g.queryCircle(405, -0.4, 0.8, c)).toBe(true);
    expect(g.chunkCount).toBe(2);
  });

  it('lifts the surface onto a bridge deck over low ground, ramping with the deck, and not beside it', () => {
    const f = HeightField.flat(-500, -500, 10, 101, 101);
    const g = new FreeGround(f);
    // a deck from z = -40 to z = +40 along x = 0, 12 m wide, rising from 5 to 6 m
    g.addChunk('d', 0, 0, { walls: new Float32Array(0), decks: Float32Array.from([0, -40, 0, 40, 12, 5, 6]) });
    expect(g.heightAt(0, -40)).toBeCloseTo(5, 3);
    expect(g.heightAt(0, 0)).toBeCloseTo(5.5, 3);
    expect(g.heightAt(5.9, 40)).toBeCloseTo(6, 3);
    expect(g.heightAt(6.5, 0)).toBe(0); // beside the deck: the ground
    expect(g.gradeAt(0, 0, 0)).toBeCloseTo(1 / 80, 3); // heading +z climbs
    expect(g.gradeAt(0, 0, Math.PI)).toBeCloseTo(-1 / 80, 3);
  });
});

describe('free-roam driving', () => {
  it('a car driven flat out into a building is stopped at its wall and never inside it', () => {
    const g = new FreeGround(flat());
    // a 30 m wide building whose near face is z = 60
    g.addChunk('b', 0, 0, { walls: Float32Array.from(block(-15, 60, 30, 40)), decks: new Float32Array(0) });
    const sim = new Sim(roamTrack(g));
    const v = sim.addVehicle(0);
    placeVehicle(v, sim.track, 0, 0, 0, 0); // heading +z, towards the wall
    const input = { ...makeInput(), throttle: 1 };
    let maxZ = -Infinity;
    for (let t = 0; t < 60 * 8; t++) {
      sim.step([input]);
      maxZ = Math.max(maxZ, v.z);
    }
    expect(maxZ).toBeLessThan(60 - 0.5); // the body circle (r 0.78) is kept outside the face
    expect(v.u).toBeLessThan(5); // stopped or crawling along it
  });

  it('does not follow a race line: progress and lateral offset stay put however far the car goes', () => {
    const g = new FreeGround(flat());
    const sim = new Sim(roamTrack(g));
    const v = sim.addVehicle(0);
    placeVehicle(v, sim.track, 0, 0, Math.PI / 2, 0);
    const input = { ...makeInput(), throttle: 1 };
    for (let t = 0; t < 60 * 6; t++) sim.step([input]);
    expect(v.x).toBeGreaterThan(60); // far outside the stub loop's corridor
    expect(v.progress).toBe(0);
    expect(v.lat).toBe(0);
  });

  it('feels a hill: the same throttle gets a slower car uphill than downhill', () => {
    const run = (rise: number): number => {
      const nx = 101;
      const f = HeightField.flat(-500, -500, 10, nx, nx);
      for (let iz = 0; iz < nx; iz++) for (let ix = 0; ix < nx; ix++) f.heights[iz * nx + ix] = rise * (iz * 10 - 500);
      const g = new FreeGround(f);
      const sim = new Sim(roamTrack(g));
      const v = sim.addVehicle(0);
      placeVehicle(v, sim.track, -450, -450, 0, 0); // well clear of the stub loop's own walls
      const input = { ...makeInput(), throttle: 1 };
      for (let t = 0; t < 60 * 10; t++) sim.step([input]);
      return v.u;
    };
    expect(run(0.12)).toBeLessThan(run(0));
    expect(run(-0.12)).toBeGreaterThan(run(0) - 0.01);
  });

  it('a roam race starts racing at once, has no rivals and never ends', () => {
    const g = new FreeGround(flat());
    const race = new Race(roamTrack(g), { laps: 9999, difficulty: 'normal', seed: 1, rivals: 0, combat: false, roam: true });
    expect(race.phase).toBe('racing');
    expect(race.racers).toHaveLength(1);
    const input = { ...makeInput(), throttle: 1 };
    for (let t = 0; t < 600; t++) race.step(input);
    expect(race.player.u).toBeGreaterThan(5);
    expect(race.phase).toBe('racing');
    expect(race.playerFinished).toBe(false);
    expect(SIM_DT).toBeGreaterThan(0);
  });
});
