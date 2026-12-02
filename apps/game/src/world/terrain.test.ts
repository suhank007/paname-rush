import { describe, expect, it } from 'vitest';
import { HeightField } from '@paname/shared';
import { buildTerrainGeometry, corridorWeight, TERRAIN_DROP, type RoadCorridor } from './terrain';

const N = 21;
const STEP = 20;
const X0 = -200;

/** A lattice whose height is `f(x, z)`. */
function field(f: (x: number, z: number) => number): HeightField {
  const h = new Float32Array(N * N);
  for (let iz = 0; iz < N; iz++) for (let ix = 0; ix < N; ix++) h[iz * N + ix] = f(X0 + ix * STEP, X0 + iz * STEP);
  return new HeightField({ x0: X0, z0: X0, step: STEP, nx: N, nz: N, baseM: 0 }, h);
}

/** A straight road along +x at z = 0, `y` metres high, 6 m half width, a sample every 2 m. */
function road(y: number, from = -150, to = 150): RoadCorridor {
  const n = Math.round((to - from) / 2) + 1;
  return {
    count: n,
    x: Array.from({ length: n }, (_, i) => from + i * 2),
    z: new Array<number>(n).fill(0),
    y: new Array<number>(n).fill(y),
    halfL: new Array<number>(n).fill(6),
    halfR: new Array<number>(n).fill(6),
  };
}

/** Height of the triangle mesh at (x, z), by barycentric interpolation; null where no triangle covers the point. */
function meshY(g: ReturnType<typeof buildTerrainGeometry>, x: number, z: number): number | null {
  const p = g.getAttribute('position');
  const ix = g.getIndex()!;
  for (let t = 0; t < ix.count; t += 3) {
    const a = ix.getX(t);
    const b = ix.getX(t + 1);
    const c = ix.getX(t + 2);
    const ax = p.getX(a);
    const az = p.getZ(a);
    const bx = p.getX(b);
    const bz = p.getZ(b);
    const cx = p.getX(c);
    const cz = p.getZ(c);
    const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(d) < 1e-9) continue;
    const l1 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d;
    const l2 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
    const l3 = 1 - l1 - l2;
    if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
    return l1 * p.getY(a) + l2 * p.getY(b) + l3 * p.getY(c);
  }
  return null;
}

describe('terrain mesh beside the road', () => {
  it('stays below the road ribbon across the whole road width, even on a steep cross-slope 3 m above the road', () => {
    // natural ground: 3 m above the road at its centre, rising 0.08 m per metre away from it on one side
    const g = buildTerrainGeometry(field((_x, z) => 3 + 0.08 * z), road(0));
    for (let x = -140; x <= 140; x += 7) {
      for (let z = -6; z <= 6; z += 1.5) {
        const y = meshY(g, x + 0.31, z + 0.17)!;
        expect(y, `at ${x}, ${z}`).not.toBeNull();
        expect(y).toBeLessThanOrEqual(0.14 - 0.05); // below the ribbon (road y + 0.14) with margin
      }
    }
  });

  it('is the old coarse mesh away from the road', () => {
    const f = field((_x, z) => 3 + 0.08 * z);
    const g = buildTerrainGeometry(f, road(0));
    for (const [x, z] of [[-60, 120], [90, -150], [10, 80]] as const) {
      expect(meshY(g, x, z)!).toBeCloseTo(f.at(x, z) - TERRAIN_DROP, 1);
    }
  });

  it('never raises the ground: a bridge over a valley keeps the river below', () => {
    // ground 10 m under the deck
    const g = buildTerrainGeometry(field(() => -10), road(0));
    expect(meshY(g, 0, 0)!).toBeCloseTo(-10 - TERRAIN_DROP, 3);
    expect(meshY(g, 30, 3)!).toBeCloseTo(-10 - TERRAIN_DROP, 3);
  });

  it('is unchanged without a road', () => {
    const f = field((x, z) => 0.02 * x + 0.03 * z);
    const g = buildTerrainGeometry(f);
    expect(meshY(g, 0, 0)!).toBeCloseTo(f.at(0, 0) - TERRAIN_DROP, 3);
    expect(meshY(g, 55, -33)!).toBeCloseTo(f.at(55, -33) - TERRAIN_DROP, 1);
  });

  it('has no cracks: every edge is shared by two triangles except on the outer border', () => {
    const g = buildTerrainGeometry(field((x, z) => 3 + 0.08 * z + 0.01 * x), road(0));
    const p = g.getAttribute('position');
    const ix = g.getIndex()!;
    const edges = new Map<string, number>();
    const key = (a: number, b: number): string => (a < b ? `${a}_${b}` : `${b}_${a}`);
    for (let t = 0; t < ix.count; t += 3) {
      for (let k = 0; k < 3; k++) {
        const e = key(ix.getX(t + k), ix.getX(t + ((k + 1) % 3)));
        edges.set(e, (edges.get(e) ?? 0) + 1);
      }
    }
    for (const [e, n] of edges) {
      if (n === 2) continue;
      // a single-use edge must lie on the border of the padded grid (the far apron)
      const [a, b] = e.split('_').map(Number) as [number, number];
      const far = (i: number): boolean => Math.abs(p.getX(i)) > 1000 || Math.abs(p.getZ(i)) > 1000;
      expect(n === 1 && far(a) && far(b), `open edge ${e}: ${[a, b].map((i) => `(${p.getX(i).toFixed(1)}, ${p.getZ(i).toFixed(1)})`).join(' - ')}`).toBe(true);
    }
  });
});

describe('corridorWeight', () => {
  it('is 1 beside the road and 0 far away, easing in between', () => {
    expect(corridorWeight(0, 6)).toBe(1);
    expect(corridorWeight(6 + 8, 6)).toBe(1);
    expect(corridorWeight(6 + 8 + 10, 6)).toBe(0);
    const mid = corridorWeight(6 + 8 + 5, 6);
    expect(mid).toBeGreaterThan(0.4);
    expect(mid).toBeLessThan(0.6);
  });
});
