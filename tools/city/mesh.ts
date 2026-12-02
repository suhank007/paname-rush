/** Geometry for one city tile from BD TOPO features: terrain, buildings (walls + roofs), water, bridge decks. Local frame: x east, y up, z south. */
import earcut from 'earcut';
import { hashSeed, Rng } from '@paname/shared';
import { BASE_M, TILE, proj } from './config';
import type { Feature } from './wfs';
import type { Prim } from './glbwrite';

type P2 = [number, number];

export const srgbToLinear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

/** Growing vertex buffers. */
class Buf {
  pos: number[] = [];
  nor: number[] = [];
  uv: number[] = [];
  col: number[] = [];
  idx: number[] = [];
  get count(): number {
    return this.pos.length / 3;
  }
  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, u = 0, v = 0, c: [number, number, number] = [1, 1, 1]): number {
    this.pos.push(x, y, z);
    this.nor.push(nx, ny, nz);
    this.uv.push(u, v);
    this.col.push(c[0], c[1], c[2]);
    return this.count - 1;
  }
  prim(name: string, image: number, withUv: boolean, extra: Partial<Prim> = {}): Prim {
    return {
      name,
      positions: new Float32Array(this.pos),
      normals: new Float32Array(this.nor),
      ...(withUv ? { uvs: new Float32Array(this.uv) } : {}),
      colors: new Float32Array(this.col),
      indices: new Uint32Array(this.idx),
      image,
      ...extra,
    };
  }
}

/** Rings of one polygon in the local frame, closing duplicate removed. */
export function polygonsOf(f: Feature): P2[][][] {
  const toRing = (r: number[][]): P2[] => {
    const out = r.map((c) => proj.toLocal(c[1]!, c[0]!));
    if (out.length > 1 && out[0]![0] === out[out.length - 1]![0] && out[0]![1] === out[out.length - 1]![1]) out.pop();
    return out;
  };
  const c = f.coords as number[][][][] | number[][][];
  const polys = f.type === 'MultiPolygon' ? (c as number[][][][]) : f.type === 'Polygon' ? [c as number[][][]] : [];
  return polys.map((poly) => poly.map(toRing));
}

const area = (r: P2[]): number => {
  let a = 0;
  for (let i = 0; i < r.length; i++) {
    const p = r[i]!;
    const q = r[(i + 1) % r.length]!;
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
};

const centroid = (r: P2[]): P2 => {
  let x = 0;
  let z = 0;
  for (const p of r) {
    x += p[0];
    z += p[1];
  }
  return [x / r.length, z / r.length];
};

export const tileOf = (x: number, z: number): [number, number] => [Math.floor(x / TILE), Math.floor(z / TILE)];

export interface Ground {
  /** World height (y) of the ground at x, z. */
  at(x: number, z: number): number;
}

/** The terrain of one tile: a 25 m grid. UVs cover the aerial-photo texture of the tile. */
export function terrainPrim(tx: number, tz: number, ground: Ground, step = 25): Prim {
  const x0 = tx * TILE;
  const z0 = tz * TILE;
  const n = TILE / step;
  const b = new Buf();
  const H = (i: number, j: number): number => ground.at(x0 + i * step, z0 + j * step);
  for (let j = 0; j <= n; j++) {
    for (let i = 0; i <= n; i++) {
      const hl = H(Math.max(0, i - 1), j);
      const hr = H(Math.min(n, i + 1), j);
      const hu = H(i, Math.max(0, j - 1));
      const hd = H(i, Math.min(n, j + 1));
      const nx = hl - hr;
      const nz = hu - hd;
      const l = Math.hypot(nx, 2 * step, nz) || 1;
      b.vert(i * step, H(i, j), j * step, nx / l, (2 * step) / l, nz / l, i / n, j / n);
    }
  }
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const a = j * (n + 1) + i;
      b.idx.push(a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2); // up-facing (counter-clockwise seen from above)
    }
  }
  return b.prim('terrain', 0, true, { roughness: 0.95 });
}

export interface BuildingOptions {
  /** Aerial colour (sRGB bytes) near a point, or null. */
  roofColour(p: P2): [number, number, number] | null;
  /** Drape the tile's aerial photograph over the roofs instead of one flat colour per building. */
  photoRoofs?: boolean;
}

const WALL = [0.93, 0.87, 0.74]; // limestone cream, sRGB
const DEFAULT_ROOF = [0.42, 0.45, 0.5]; // zinc grey-blue, sRGB

export interface BuildingStats {
  buildings: number;
  tris: number;
  noHeight: number;
}

/** Extruded buildings of one tile: a walls primitive (textured, tinted per building) and a roofs primitive (coloured from the aerial photo). */
export function buildingPrims(tx: number, tz: number, feats: Feature[], ground: Ground, opt: BuildingOptions): { walls: Prim; roofs: Prim; stats: BuildingStats } {
  const x0 = tx * TILE;
  const z0 = tz * TILE;
  const walls = new Buf();
  const roofs = new Buf();
  const stats: BuildingStats = { buildings: 0, tris: 0, noHeight: 0 };
  for (const f of feats) {
    const rng = new Rng(hashSeed(f.id));
    const tint = 0.9 + rng.next() * 0.14;
    const wallCol: [number, number, number] = [srgbToLinear(Math.min(1, WALL[0]! * tint)), srgbToLinear(Math.min(1, WALL[1]! * tint)), srgbToLinear(Math.min(1, WALL[2]! * tint))];
    const polys = polygonsOf(f);
    for (const poly of polys) {
      const outer = poly[0];
      if (!outer || outer.length < 3 || Math.abs(area(outer)) < 4) continue;
      const c = centroid(outer);
      const lowGround = Math.min(...outer.map((p) => ground.at(p[0], p[1])));
      const given = Number(f.props['altitude_minimale_sol']);
      const base = (Number.isFinite(given) && given > 0 ? given - BASE_M : lowGround) - 0.0;
      let h = Number(f.props['hauteur']);
      if (!(h > 0)) {
        const floors = Number(f.props['nombre_d_etages']);
        h = floors > 0 ? floors * 3 + 1 : 9;
        stats.noHeight++;
      }
      const top = base + h;
      const bottom = base - 1.2; // a skirt so a building never floats over sloping ground
      // roof colour from the photograph (median of five samples inside the footprint), else zinc grey
      let rc = DEFAULT_ROOF as [number, number, number];
      const samples: Array<[number, number, number]> = [];
      for (const p of [c, ...outer.slice(0, 4).map((q): P2 => [c[0] + (q[0] - c[0]) * 0.55, c[1] + (q[1] - c[1]) * 0.55])]) {
        const s = opt.roofColour(p);
        if (s) samples.push([s[0] / 255, s[1] / 255, s[2] / 255]);
      }
      if (samples.length > 0) {
        samples.sort((a, b) => a[0] + a[1] + a[2] - (b[0] + b[1] + b[2]));
        rc = samples[Math.floor(samples.length / 2)]!;
      }
      const roofCol: [number, number, number] = [srgbToLinear(rc[0]), srgbToLinear(rc[1]), srgbToLinear(rc[2])];

      // walls: outer ring and holes (courtyards), faces pointing away from the solid
      poly.forEach((ring, ri) => {
        if (ring.length < 3) return;
        const s = area(ring) > 0 ? 1 : -1;
        let u = 0;
        for (let i = 0; i < ring.length; i++) {
          const p = ring[i]!;
          const q = ring[(i + 1) % ring.length]!;
          const dx = q[0] - p[0];
          const dz = q[1] - p[1];
          const len = Math.hypot(dx, dz);
          if (len < 0.05) continue;
          const o = ri === 0 ? s : -s;
          const nx = (o * dz) / len;
          const nz = (-o * dx) / len;
          const u1 = u + len / 3.6;
          const v1 = (top - base) / 3.2;
          const a = walls.vert(p[0] - x0, bottom, p[1] - z0, nx, 0, nz, u, (bottom - base) / 3.2, wallCol);
          const b = walls.vert(q[0] - x0, bottom, q[1] - z0, nx, 0, nz, u1, (bottom - base) / 3.2, wallCol);
          const cc = walls.vert(q[0] - x0, top, q[1] - z0, nx, 0, nz, u1, v1, wallCol);
          const d = walls.vert(p[0] - x0, top, p[1] - z0, nx, 0, nz, u, v1, wallCol);
          // choose the winding whose geometric normal agrees with (nx, nz)
          const gx = -(dz); // (q - p) x up = (-dz, 0, dx)
          const gz = dx;
          if (gx * nx + gz * nz > 0) walls.idx.push(a, b, cc, a, cc, d);
          else walls.idx.push(a, cc, b, a, d, cc);
          u = u1;
          stats.tris += 2;
        }
      });
      // roof: earcut over the outer ring and its holes
      const flat: number[] = [];
      const holes: number[] = [];
      poly.forEach((ring, ri) => {
        if (ri > 0) holes.push(flat.length / 2);
        for (const p of ring) flat.push(p[0] - x0, p[1] - z0);
      });
      const tri = earcut(flat, holes);
      const first = roofs.count;
      // photo roofs: the aerial photograph of the tile, projected straight down (UV from position); flat colour otherwise
      for (let i = 0; i < flat.length; i += 2) {
        if (opt.photoRoofs) roofs.vert(flat[i]!, top, flat[i + 1]!, 0, 1, 0, flat[i]! / TILE, flat[i + 1]! / TILE, [1, 1, 1]);
        else roofs.vert(flat[i]!, top, flat[i + 1]!, 0, 1, 0, 0, 0, roofCol);
      }
      for (let i = 0; i < tri.length; i += 3) {
        const ia = tri[i]!;
        const ib = tri[i + 1]!;
        const ic = tri[i + 2]!;
        // up-facing: the triangle's normal y = (b - a) x (c - a) -> dz1*dx2 - dx1*dz2 must be negative for +y in this handedness; flip when needed
        const cross = (flat[ib * 2]! - flat[ia * 2]!) * (flat[ic * 2 + 1]! - flat[ia * 2 + 1]!) - (flat[ib * 2 + 1]! - flat[ia * 2 + 1]!) * (flat[ic * 2]! - flat[ia * 2]!);
        if (cross < 0) roofs.idx.push(first + ia, first + ib, first + ic);
        else roofs.idx.push(first + ia, first + ic, first + ib);
      }
      stats.tris += tri.length / 3;
      stats.buildings++;
    }
  }
  return { walls: walls.prim('walls', 0, true, { roughness: 0.92 }), roofs: roofs.prim('roofs', opt.photoRoofs ? 0 : -1, !!opt.photoRoofs, { roughness: 0.85 }), stats };
}

/** River and canal surfaces: a flat polygon just below the surrounding bank. */
export function waterPrim(tx: number, tz: number, feats: Feature[], ground: Ground): Prim | null {
  const x0 = tx * TILE;
  const z0 = tz * TILE;
  const b = new Buf();
  for (const f of feats) {
    for (const poly of polygonsOf(f)) {
      const outer = poly[0];
      if (!outer || outer.length < 3) continue;
      const level = Math.min(...outer.map((p) => ground.at(p[0], p[1]))) - 0.15;
      const flat: number[] = [];
      const holes: number[] = [];
      poly.forEach((ring, ri) => {
        if (ri > 0) holes.push(flat.length / 2);
        for (const p of ring) flat.push(p[0] - x0, p[1] - z0);
      });
      const tri = earcut(flat, holes);
      const first = b.count;
      for (let i = 0; i < flat.length; i += 2) b.vert(flat[i]!, level, flat[i + 1]!, 0, 1, 0, 0, 0, [srgbToLinear(0.2), srgbToLinear(0.36), srgbToLinear(0.42)]);
      for (let i = 0; i < tri.length; i += 3) {
        const ia = tri[i]!;
        const ib = tri[i + 1]!;
        const ic = tri[i + 2]!;
        const cross = (flat[ib * 2]! - flat[ia * 2]!) * (flat[ic * 2 + 1]! - flat[ia * 2 + 1]!) - (flat[ib * 2 + 1]! - flat[ia * 2 + 1]!) * (flat[ic * 2]! - flat[ia * 2]!);
        if (cross < 0) b.idx.push(first + ia, first + ib, first + ic);
        else b.idx.push(first + ia, first + ic, first + ib);
      }
    }
  }
  return b.idx.length > 0 ? b.prim('water', -1, false, { roughness: 0.15 }) : null;
}

/** Bridge decks: elevated road segments (position_par_rapport_au_sol = 1), a slab as wide as the carriageway plus pavements. */
export function bridgePrim(tx: number, tz: number, feats: Feature[], ground: Ground): Prim | null {
  const x0 = tx * TILE;
  const z0 = tz * TILE;
  const b = new Buf();
  const stone: [number, number, number] = [srgbToLinear(0.62), srgbToLinear(0.58), srgbToLinear(0.5)];
  for (const f of feats) {
    const lines = f.type === 'MultiLineString' ? (f.coords as number[][][]) : f.type === 'LineString' ? [f.coords as number[][]] : [];
    const w = Math.max(Number(f.props['largeur_de_chaussee']) || 0, (Number(f.props['nombre_de_voies']) || 2) * 3) + 4;
    for (const line of lines) {
      const pts = line.map((c) => proj.toLocal(c[1]!, c[0]!));
      if (pts.length < 2) continue;
      const total = pts.reduce((s, p, i) => (i === 0 ? 0 : s + Math.hypot(p[0] - pts[i - 1]![0], p[1] - pts[i - 1]![1])), 0);
      if (total < 8) continue;
      const yA = ground.at(pts[0]![0], pts[0]![1]);
      const yB = ground.at(pts[pts.length - 1]![0], pts[pts.length - 1]![1]);
      let run = 0;
      for (let i = 0; i + 1 < pts.length; i++) {
        const p = pts[i]!;
        const q = pts[i + 1]!;
        const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (len < 0.05) continue;
        const dx = (q[0] - p[0]) / len;
        const dz = (q[1] - p[1]) / len;
        const nx = -dz;
        const nz = dx;
        const ya = yA + ((yB - yA) * run) / total + 0.4;
        const yb = yA + ((yB - yA) * (run + len)) / total + 0.4;
        run += len;
        const h = w / 2;
        const corner = (pt: P2, sy: number, side: number, y: number): number => b.vert(pt[0] + nx * h * side - x0, y + sy, pt[1] + nz * h * side - z0, 0, 1, 0, 0, 0, stone);
        const a0 = corner(p, 0, -1, ya);
        const a1 = corner(p, 0, 1, ya);
        const b0 = corner(q, 0, -1, yb);
        const b1 = corner(q, 0, 1, yb);
        b.idx.push(a0, a1, b1, a0, b1, b0); // the top (up-facing for the usual left-to-right direction; double-sided is not needed: slab sides below)
        // the two sides and the underside, 1.1 m deep
        for (const side of [-1, 1]) {
          const s0 = b.vert(p[0] + nx * h * side - x0, ya, p[1] + nz * h * side - z0, nx * side, 0, nz * side, 0, 0, stone);
          const s1 = b.vert(q[0] + nx * h * side - x0, yb, q[1] + nz * h * side - z0, nx * side, 0, nz * side, 0, 0, stone);
          const s2 = b.vert(q[0] + nx * h * side - x0, yb - 1.1, q[1] + nz * h * side - z0, nx * side, 0, nz * side, 0, 0, stone);
          const s3 = b.vert(p[0] + nx * h * side - x0, ya - 1.1, p[1] + nz * h * side - z0, nx * side, 0, nz * side, 0, 0, stone);
          if (side > 0) b.idx.push(s0, s3, s2, s0, s2, s1);
          else b.idx.push(s0, s1, s2, s0, s2, s3);
        }
      }
    }
  }
  return b.idx.length > 0 ? b.prim('bridges', -1, false, { roughness: 0.9 }) : null;
}
