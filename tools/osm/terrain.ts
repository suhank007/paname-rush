import { HeightField } from '@paname/shared';
import { dist, type Projection, type Pt } from './geo';
import type { GeoPoint } from './elevation';

/** Grid spacing of the baked terrain in metres. Every ground layer is cut along this lattice so its seams never open. */
export const TERRAIN_STEP = 20;

export interface TerrainLayout {
  x0: number;
  z0: number;
  step: number;
  nx: number;
  nz: number;
}

/** The lattice covering `samples` plus `radius` metres on every side, snapped outwards to multiples of the step. */
export function terrainLayout(samples: Pt[], radius: number, step = TERRAIN_STEP): TerrainLayout {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const [x, z] of samples) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z);
    maxZ = Math.max(maxZ, z);
  }
  const x0 = Math.floor((minX - radius) / step) * step;
  const z0 = Math.floor((minZ - radius) / step) * step;
  const x1 = Math.ceil((maxX + radius) / step) * step;
  const z1 = Math.ceil((maxZ + radius) / step) * step;
  return { x0, z0, step, nx: Math.round((x1 - x0) / step) + 1, nz: Math.round((z1 - z0) / step) + 1 };
}

/** Geographic coordinates of every lattice node, row-major (x fastest). */
export function layoutPoints(l: TerrainLayout, proj: Projection): GeoPoint[] {
  const out: GeoPoint[] = [];
  for (let iz = 0; iz < l.nz; iz++) {
    for (let ix = 0; ix < l.nx; ix++) out.push(proj.toGeo(l.x0 + ix * l.step, l.z0 + iz * l.step));
  }
  return out;
}

export interface Profile {
  /** Smoothed road elevation at each control point (same unit as the input). */
  y: number[];
  /** Steepest grade between neighbouring control points after smoothing, as rise over run. */
  maxGrade: number;
  /** How many control points the grade limit had to move. */
  limited: number;
}

/**
 * Turns raw DEM samples along the route into a drivable height profile for a CLOSED loop: bridge/tunnel stretches are
 * bridged by a straight line between their ends (the DEM there is the river or the ground above), noise is smoothed
 * along the arc length, and the grade is capped.
 */
export function routeProfile(pts: Pt[], deck: string[], elev: number[], opts: { sigma?: number; maxGrade?: number } = {}): Profile {
  const n = pts.length;
  const sigma = opts.sigma ?? 12;
  const gradeCap = opts.maxGrade ?? 0.18;
  const c = [0];
  for (let i = 0; i < n; i++) c.push(c[i]! + dist(pts[i]!, pts[(i + 1) % n]!));
  const total = c[n]!;
  const fwd = (a: number, b: number): number => (((c[b]! - c[a]!) % total) + total) % total;
  const e = elev.slice();

  const flagged = deck.map((d) => d !== '');
  if (flagged.some((f) => !f)) {
    for (let i = 0; i < n; i++) {
      if (!flagged[i]) continue;
      let a = i;
      while (flagged[a]) a = (a + n - 1) % n;
      let b = i;
      while (flagged[b]) b = (b + 1) % n;
      const span = fwd(a, b) || total;
      const t = fwd(a, i) / span;
      e[i] = elev[a]! + (elev[b]! - elev[a]!) * t;
    }
  }

  const sm = e.map((_, i) => {
    let sw = 0;
    let sv = 0;
    for (let j = 0; j < n; j++) {
      const d = Math.min(fwd(i, j), fwd(j, i));
      if (d > 3 * sigma) continue;
      const w = Math.exp(-(d * d) / (2 * sigma * sigma));
      sw += w;
      sv += w * e[j]!;
    }
    return sv / sw;
  });

  // keep the bridge decks straight after smoothing
  if (flagged.some((f) => !f)) {
    for (let i = 0; i < n; i++) {
      if (!flagged[i]) continue;
      let a = i;
      while (flagged[a]) a = (a + n - 1) % n;
      let b = i;
      while (flagged[b]) b = (b + 1) % n;
      const span = fwd(a, b) || total;
      sm[i] = sm[a]! + (sm[b]! - sm[a]!) * (fwd(a, i) / span);
    }
  }

  // grade cap: two sweeps in each direction around the loop
  const moved = new Set<number>();
  const seg = (i: number): number => dist(pts[i]!, pts[(i + 1) % n]!) || 1e-6;
  for (let pass = 0; pass < 2; pass++) {
    for (let k = 0; k < 2 * n; k++) {
      const i = k % n;
      const j = (i + 1) % n;
      const lim = gradeCap * seg(i);
      const d = sm[j]! - sm[i]!;
      if (Math.abs(d) > lim) {
        sm[j] = sm[i]! + Math.sign(d) * lim;
        moved.add(j);
      }
    }
    for (let k = 2 * n; k > 0; k--) {
      const j = k % n;
      const i = (j + n - 1) % n;
      const lim = gradeCap * seg(i);
      const d = sm[i]! - sm[j]!;
      if (Math.abs(d) > lim) {
        sm[i] = sm[j]! + Math.sign(d) * lim;
        moved.add(i);
      }
    }
  }
  let maxGrade = 0;
  for (let i = 0; i < n; i++) maxGrade = Math.max(maxGrade, Math.abs(sm[(i + 1) % n]! - sm[i]!) / seg(i));
  return { y: sm, maxGrade, limited: moved.size };
}

export interface RouteForCarving {
  x: ArrayLike<number>;
  z: ArrayLike<number>;
  y: ArrayLike<number>;
  half: ArrayLike<number>;
  /** True where the road is on a bridge or in a tunnel: the terrain is left alone there. */
  deck: boolean[];
}

/**
 * Pulls the terrain under and around the road up/down to the road's own height, so the road sits on solid ground with a
 * smooth embankment. Heights are relative to the district base already.
 */
export function carveTerrain(field: HeightField, route: RouteForCarving, ramp = CARVE_RAMP): HeightField {
  const { nx, nz, x0, z0, step } = field.meta;
  const out = Float32Array.from(field.heights);
  const m = route.x.length;
  for (let iz = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++) {
      const px = x0 + ix * step;
      const pz = z0 + iz * step;
      let best = Infinity;
      let bi = -1;
      for (let i = 0; i < m; i += 2) {
        const dx = route.x[i]! - px;
        const dz = route.z[i]! - pz;
        const d2 = dx * dx + dz * dz;
        if (d2 < best) {
          best = d2;
          bi = i;
        }
      }
      if (bi < 0) continue;
      const w = carveWeight(Math.sqrt(best), route.half[bi]!, ramp);
      if (w === 0) continue;
      const k = iz * nx + ix;
      // on a bridge or in a tunnel the ground is left alone where it is BELOW the deck (the river), but ground ABOVE the road
      // (a tunnel's roof, a bridge approach) is cut down to it, or it would bury the road and the car
      if (route.deck[bi] && out[k]! <= route.y[bi]!) continue;
      out[k] = out[k]! + (route.y[bi]! - out[k]!) * w;
    }
  }
  return new HeightField(field.meta, out.map((v) => HeightField.quantise(v)));
}

/** Embankment ramp used by both the lattice carve and the per-vertex height function. */
export const CARVE_RAMP = 26;

/** Blend weight of the road height at distance `d` from a road with the given half-width: 1 on the road, easing to 0. */
export function carveWeight(d: number, half: number, ramp = CARVE_RAMP): number {
  const flat = half + 1.5;
  if (d >= flat + ramp) return 0;
  const t = Math.max(0, (d - flat) / ramp);
  return 1 - t * t * (3 - 2 * t);
}
