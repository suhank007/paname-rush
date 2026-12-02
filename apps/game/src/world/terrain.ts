import * as THREE from 'three';
import type { HeightField } from '@paname/shared';

/** The ground mesh sits this far below the height field so every baked ground layer (road, park, water) stays above it. */
export const TERRAIN_DROP = 0.35;
/** The terrain continues flat to this distance past the baked grid, so no cliff or void shows at the horizon. */
const EXTENT = 2600;
/** Metres per repeat of the paving texture. */
const TILE = 8;

/** The road the ground must never cover (the race centreline, with its half widths). */
export interface RoadCorridor {
  count: number;
  x: ArrayLike<number>;
  z: ArrayLike<number>;
  y: ArrayLike<number>;
  halfL: ArrayLike<number>;
  halfR: ArrayLike<number>;
}

/** Lattice cells next to the road are split into REFINE x REFINE sub-cells, so the cut below is as narrow as the road. */
const REFINE = 4;
/** The ground is cut down to the road height this far beyond the road edge... */
export const CORRIDOR_FLAT = 8;
/** ... and eases back to the natural ground over this distance. */
export const CORRIDOR_RAMP = 10;
const HASH = 16;

/** Weight of the cut at distance `d` from the centreline of a road with half-width `half`: 1 beside the road, easing to 0. */
export function corridorWeight(d: number, half: number): number {
  const flat = half + CORRIDOR_FLAT;
  if (d <= flat) return 1;
  if (d >= flat + CORRIDOR_RAMP) return 0;
  const t = (d - flat) / CORRIDOR_RAMP;
  return 1 - t * t * (3 - 2 * t);
}

/** Nearest centreline sample to a point, through a coarse hash (the centreline has about 2000 samples, the mesh tens of thousands of vertices). */
class RoadIndex {
  private readonly cells = new Map<number, number[]>();
  readonly half: Float32Array;
  readonly reach: number;
  constructor(private readonly r: RoadCorridor) {
    this.half = new Float32Array(r.count);
    let maxHalf = 0;
    for (let i = 0; i < r.count; i++) {
      this.half[i] = Math.max(r.halfL[i]!, r.halfR[i]!);
      maxHalf = Math.max(maxHalf, this.half[i]!);
      const k = this.key(Math.floor(r.x[i]! / HASH), Math.floor(r.z[i]! / HASH));
      const l = this.cells.get(k);
      if (l) l.push(i);
      else this.cells.set(k, [i]);
    }
    this.reach = maxHalf + CORRIDOR_FLAT + CORRIDOR_RAMP;
  }
  private key(cx: number, cz: number): number {
    return (cx + 32768) * 65536 + (cz + 32768);
  }
  /** Index and distance of the nearest sample within `reach`, else null. */
  nearest(x: number, z: number): { i: number; d: number } | null {
    const cx = Math.floor(x / HASH);
    const cz = Math.floor(z / HASH);
    const n = Math.ceil(this.reach / HASH);
    let best = this.reach * this.reach;
    let bi = -1;
    for (let dz = -n; dz <= n; dz++) {
      for (let dx = -n; dx <= n; dx++) {
        const l = this.cells.get(this.key(cx + dx, cz + dz));
        if (!l) continue;
        for (const i of l) {
          const ex = this.r.x[i]! - x;
          const ez = this.r.z[i]! - z;
          const d2 = ex * ex + ez * ez;
          if (d2 < best) {
            best = d2;
            bi = i;
          }
        }
      }
    }
    return bi < 0 ? null : { i: bi, d: Math.sqrt(best) };
  }
}

/**
 * One grid mesh over the height field plus a flat apron around it.
 *
 * With a `road`, the ground beside the race track is cut down so it can never rise above the road ribbon (the car and the ribbon
 * are drawn at the centreline height): on hillsides, in tunnels and on bridge approaches the baked lattice can be a metre or more
 * higher than the road, which buried the car under grey paving. The cut only ever lowers the ground, so bridges over water keep
 * their river below. Cells near the road are refined to a 5 m grid and joined to their coarser neighbours without cracks.
 */
export function buildTerrainGeometry(f: HeightField, road?: RoadCorridor): THREE.BufferGeometry {
  const { x0, z0, step, nx, nz } = f.meta;
  const index = road && road.count > 1 ? new RoadIndex(road) : null;
  const heightAt = (x: number, z: number): number => {
    let h = f.at(x, z) - TERRAIN_DROP;
    if (index && road) {
      const n = index.nearest(x, z);
      if (n) {
        const w = corridorWeight(n.d, index.half[n.i]!);
        const target = road.y[n.i]! - TERRAIN_DROP;
        if (w > 0 && target < h) h += (target - h) * w;
      }
    }
    return h;
  };

  // which interior cells are refined: every cell touched by the disc around each road sample
  const refined = new Uint8Array(Math.max(0, nx - 1) * Math.max(0, nz - 1));
  if (index && road) {
    for (let i = 0; i < road.count; i++) {
      const r = index.half[i]! + CORRIDOR_FLAT + CORRIDOR_RAMP;
      // never the outermost ring of cells: those border the flat apron, which has no mid-edge points to join
      const cx0 = Math.max(1, Math.floor((road.x[i]! - r - x0) / step));
      const cx1 = Math.min(nx - 3, Math.floor((road.x[i]! + r - x0) / step));
      const cz0 = Math.max(1, Math.floor((road.z[i]! - r - z0) / step));
      const cz1 = Math.min(nz - 3, Math.floor((road.z[i]! + r - z0) / step));
      for (let cz = cz0; cz <= cz1; cz++) for (let cx = cx0; cx <= cx1; cx++) refined[cz * (nx - 1) + cx] = 1;
    }
  }
  const isRefined = (cx: number, cz: number): boolean => cx >= 0 && cz >= 0 && cx < nx - 1 && cz < nz - 1 && refined[cz * (nx - 1) + cx] === 1;

  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const cache = new Map<string, number>();
  const vertex = (x: number, z: number, h: number): number => {
    const key = `${Math.round(x * 16)}_${Math.round(z * 16)}`;
    let v = cache.get(key);
    if (v === undefined) {
      v = pos.length / 3;
      pos.push(x, h, z);
      uv.push(x / TILE, z / TILE);
      cache.set(key, v);
    }
    return v;
  };
  const inner = (x: number, z: number): number => vertex(x, z, heightAt(x, z));
  const clampI = (v: number, hi: number): number => Math.max(0, Math.min(hi, v));
  /** Lattice vertex of the padded grid (jx, jz in 0..nx+1): the outer ring is the flat apron. */
  const lattice = (jx: number, jz: number): number => {
    const ix = clampI(jx - 1, nx - 1);
    const iz = clampI(jz - 1, nz - 1);
    const x = jx === 0 ? x0 - EXTENT : jx === nx + 1 ? x0 + (nx - 1) * step + EXTENT : x0 + ix * step;
    const z = jz === 0 ? z0 - EXTENT : jz === nz + 1 ? z0 + (nz - 1) * step + EXTENT : z0 + iz * step;
    const outer = jx === 0 || jz === 0 || jx === nx + 1 || jz === nz + 1;
    return outer ? vertex(x, z, f.node(ix, iz) - TERRAIN_DROP) : inner(x, z);
  };

  for (let jz = 0; jz + 1 < nz + 2; jz++) {
    for (let jx = 0; jx + 1 < nx + 2; jx++) {
      const cx = jx - 1; // interior cell coordinates (-1 and nx-1 are the apron strips)
      const cz = jz - 1;
      if (isRefined(cx, cz)) {
        const sub = step / REFINE;
        const bx = x0 + cx * step;
        const bz = z0 + cz * step;
        for (let sz = 0; sz < REFINE; sz++) {
          for (let sx = 0; sx < REFINE; sx++) {
            const a = inner(bx + sx * sub, bz + sz * sub);
            const b = inner(bx + sx * sub, bz + (sz + 1) * sub);
            const c = inner(bx + (sx + 1) * sub, bz + sz * sub);
            const d = inner(bx + (sx + 1) * sub, bz + (sz + 1) * sub);
            idx.push(a, b, c, c, b, d); // both triangles face up (+y)
          }
        }
        continue;
      }
      const a = lattice(jx, jz); // (x, z)
      const b = lattice(jx, jz + 1); // (x, z + 1)
      const c = lattice(jx + 1, jz); // (x + 1, z)
      const d = lattice(jx + 1, jz + 1);
      const interiorCell = cx >= 0 && cz >= 0 && cx < nx - 1 && cz < nz - 1;
      const toward = [isRefined(cx - 1, cz), isRefined(cx, cz + 1), isRefined(cx + 1, cz), isRefined(cx, cz - 1)]; // -x, +z, +x, -z neighbours
      if (!interiorCell || !toward.some(Boolean)) {
        idx.push(a, b, c, c, b, d);
        continue;
      }
      // a coarse cell beside a refined one: add the neighbour's edge points so no crack opens, then fan from the centre
      const bx = x0 + cx * step;
      const bz = z0 + cz * step;
      const sub = step / REFINE;
      const ring: number[] = [a];
      if (toward[0]) for (let k = 1; k < REFINE; k++) ring.push(inner(bx, bz + k * sub)); // along x = bx, a -> b
      ring.push(b);
      if (toward[1]) for (let k = 1; k < REFINE; k++) ring.push(inner(bx + k * sub, bz + step)); // along z = bz + step, b -> d
      ring.push(d);
      if (toward[2]) for (let k = REFINE - 1; k >= 1; k--) ring.push(inner(bx + step, bz + k * sub)); // along x = bx + step, d -> c
      ring.push(c);
      if (toward[3]) for (let k = REFINE - 1; k >= 1; k--) ring.push(inner(bx + k * sub, bz)); // along z = bz, c -> a
      const m = inner(bx + step / 2, bz + step / 2);
      for (let k = 0; k < ring.length; k++) idx.push(m, ring[k]!, ring[(k + 1) % ring.length]!);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// ------------------------------------------------------------------------------------------------ streamed ground

/** Normal of the height field at a node, by central differences: the same on both sides of a tile edge, so tiles shade without seams. */
function nodeNormal(f: HeightField, ix: number, iz: number, out: [number, number, number]): void {
  const { nx, nz, step } = f.meta;
  const ax = Math.max(0, ix - 1);
  const bx = Math.min(nx - 1, ix + 1);
  const az = Math.max(0, iz - 1);
  const bz = Math.min(nz - 1, iz + 1);
  const dx = (f.node(bx, iz) - f.node(ax, iz)) / ((bx - ax) * step);
  const dz = (f.node(ix, bz) - f.node(ix, az)) / ((bz - az) * step);
  const inv = 1 / Math.hypot(dx, 1, dz);
  out[0] = -dx * inv;
  out[1] = inv;
  out[2] = -dz * inv;
}

/**
 * The ground of one streamed tile: every lattice cell whose centre lies in [minX, maxX) x [minZ, maxZ). Tiles that share an edge share the
 * lattice nodes on it (same heights, same normals), so they join without a crack. Returns null when the tile holds no cell.
 */
export function buildTerrainTile(f: HeightField, minX: number, minZ: number, maxX: number, maxZ: number): THREE.BufferGeometry | null {
  const { x0, z0, step, nx, nz } = f.meta;
  const ix0 = Math.max(0, Math.ceil((minX - x0) / step - 0.5));
  const ix1 = Math.min(nx - 2, Math.ceil((maxX - x0) / step - 0.5) - 1);
  const iz0 = Math.max(0, Math.ceil((minZ - z0) / step - 0.5));
  const iz1 = Math.min(nz - 2, Math.ceil((maxZ - z0) / step - 0.5) - 1);
  if (ix1 < ix0 || iz1 < iz0) return null;
  const w = ix1 - ix0 + 2;
  const h = iz1 - iz0 + 2;
  const pos = new Float32Array(w * h * 3);
  const nor = new Float32Array(w * h * 3);
  const uv = new Float32Array(w * h * 2);
  const n: [number, number, number] = [0, 1, 0];
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const ix = ix0 + i;
      const iz = iz0 + j;
      const k = j * w + i;
      const x = x0 + ix * step;
      const z = z0 + iz * step;
      pos.set([x, f.node(ix, iz) - TERRAIN_DROP, z], k * 3);
      nodeNormal(f, ix, iz, n);
      nor.set(n, k * 3);
      uv.set([x / TILE, z / TILE], k * 2);
    }
  }
  const idx = new Uint32Array((w - 1) * (h - 1) * 6);
  let o = 0;
  for (let j = 0; j + 1 < h; j++) {
    for (let i = 0; i + 1 < w; i++) {
      const a = j * w + i;
      const b = (j + 1) * w + i;
      const c = a + 1;
      const d = b + 1;
      idx.set([a, b, c, c, b, d], o); // both triangles face up (+y), like the single-mesh ground
      o += 6;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

/** The flat apron round the baked grid (so no cliff or void shows at the edge of the map): one mesh, drawn once. */
export function buildTerrainApron(f: HeightField): THREE.BufferGeometry {
  const { x0, z0, step, nx, nz } = f.meta;
  const xs = (j: number): number => (j === 0 ? x0 - EXTENT : j === nx + 1 ? x0 + (nx - 1) * step + EXTENT : x0 + (j - 1) * step);
  const zs = (j: number): number => (j === 0 ? z0 - EXTENT : j === nz + 1 ? z0 + (nz - 1) * step + EXTENT : z0 + (j - 1) * step);
  const clampI = (v: number, hi: number): number => Math.max(0, Math.min(hi, v));
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const cache = new Map<number, number>();
  const vertex = (jx: number, jz: number): number => {
    const key = jz * (nx + 2) + jx;
    let v = cache.get(key);
    if (v === undefined) {
      v = pos.length / 3;
      const x = xs(jx);
      const z = zs(jz);
      pos.push(x, f.node(clampI(jx - 1, nx - 1), clampI(jz - 1, nz - 1)) - TERRAIN_DROP, z);
      uv.push(x / TILE, z / TILE);
      cache.set(key, v);
    }
    return v;
  };
  for (let jz = 0; jz < nz + 1; jz++) {
    for (let jx = 0; jx < nx + 1; jx++) {
      const interior = jx >= 1 && jx <= nx - 1 && jz >= 1 && jz <= nz - 1; // the cells the tiles draw
      if (interior) continue;
      const a = vertex(jx, jz);
      const b = vertex(jx, jz + 1);
      const c = vertex(jx + 1, jz);
      const d = vertex(jx + 1, jz + 1);
      idx.push(a, b, c, c, b, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
