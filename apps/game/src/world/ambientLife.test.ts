import { describe, expect, it } from 'vitest';
import { Centerline, makeSample, Rng } from '@paname/shared';
import { planAmbient } from './ambientLife';

/** A closed loop of radius 140 m with a 9 m half-width road, and a ring of trees scattered on both sides of it and far away from it. */
function loop(): Centerline {
  const pts = Array.from({ length: 12 }, (_, i) => {
    const a = (i / 12) * Math.PI * 2;
    return { p: [Math.cos(a) * 140, 0, Math.sin(a) * 140] as const, w: [9, 9] as const };
  });
  return new Centerline(pts, true, 1);
}

/** Distance from a point to the road's centre line, by brute force (every metre of the lap). */
function distToLine(cl: Centerline, x: number, z: number): number {
  const p = makeSample();
  let best = Infinity;
  for (let s = 0; s < cl.length; s += 1) {
    cl.at(s, p);
    best = Math.min(best, Math.hypot(p.x - x, p.z - z));
  }
  return best;
}

function trees(n: number, seed: number): Array<[number, number, number, number]> {
  const rng = new Rng(seed);
  return Array.from({ length: n }, () => {
    const a = rng.range(0, Math.PI * 2);
    const r = rng.range(40, 260);
    return [Math.cos(a) * r, Math.sin(a) * r, rng.range(0.8, 1.3), rng.range(0, 6)] as [number, number, number, number];
  });
}

describe('planAmbient', () => {
  const cl = loop();
  const all = trees(900, 4);
  const plan = planAmbient({ centerline: cl, trees: all, seed: 123, low: false });

  it('is the same every time for the same district', () => {
    const again = planAmbient({ centerline: cl, trees: all, seed: 123, low: false });
    expect(again).toEqual(plan);
    const other = planAmbient({ centerline: cl, trees: all, seed: 124, low: false });
    expect(other.manholes[0]).not.toEqual(plan.manholes[0]);
  });

  it('only gives leaves to trees near the road', () => {
    expect(plan.leafTrees.length).toBeGreaterThan(20);
    for (const t of plan.leafTrees) expect(distToLine(cl, t[0], t[1])).toBeLessThan(28);
  });

  it('sets the manholes into the road, never on the pavement', () => {
    expect(plan.manholes.length).toBeGreaterThanOrEqual(4);
    for (const m of plan.manholes) expect(distToLine(cl, m.x, m.z)).toBeLessThan(9 * 0.7);
    // roughly every other one lets off steam
    const steaming = plan.manholes.filter((m) => m.steams).length;
    expect(steaming).toBeGreaterThanOrEqual(Math.floor(plan.manholes.length / 2));
    expect(steaming).toBeLessThanOrEqual(Math.ceil(plan.manholes.length / 2));
  });

  it('keeps the pigeon flocks apart, and close enough to the road for a car to put them up', () => {
    expect(plan.flocks.length).toBe(7);
    for (let i = 0; i < plan.flocks.length; i++) {
      const f = plan.flocks[i]!;
      expect(f.birds).toBeGreaterThanOrEqual(4);
      expect(f.birds).toBeLessThanOrEqual(6);
      for (let j = i + 1; j < plan.flocks.length; j++) expect(Math.hypot(f.x - plan.flocks[j]!.x, f.z - plan.flocks[j]!.z)).toBeGreaterThan(40);
    }
    for (const f of plan.flocks) expect(distToLine(cl, f.x, f.z)).toBeLessThan(26);
  });

  it('plans less for a phone', () => {
    const lo = planAmbient({ centerline: cl, trees: all, seed: 123, low: true });
    expect(lo.flocks.length).toBeLessThan(plan.flocks.length);
    expect(lo.leafTrees.length).toBeLessThanOrEqual(110);
    expect(lo.manholes.length).toBeLessThanOrEqual(plan.manholes.length);
  });

  it('copes with a district without trees', () => {
    const bare = planAmbient({ centerline: cl, trees: [], seed: 1, low: false });
    expect(bare.leafTrees).toHaveLength(0);
    expect(bare.flocks).toHaveLength(0);
    expect(bare.manholes.length).toBeGreaterThan(0);
  });
});
