/**
 * Dressing for Paname World: trees, lamps, tiny crowds and bouquiniste stalls, baked into the chunk geometry as flat-shaded low-poly
 * shapes (a tree is 34 triangles), so the streamed city needs no extra draw calls. Everything is deterministic: the same data gives the
 * same trees. Placement keeps clear of buildings and of every road other than the one a tree belongs to.
 */
import { Rng, hashSeed } from '@paname/shared';
import { pointInRing, type Pt } from '../osm/geo';
import type { Poly } from '../osm/rings';
import type { RGB, WorldBuilder } from '../osm/world';

type V3 = [number, number, number];
type Acc = ReturnType<WorldBuilder['acc']>;

/** A cell grid for point queries against polygons and road segments. */
class Grid<T> {
  private readonly cells = new Map<string, T[]>();
  constructor(private readonly size: number) {}
  private key(i: number, j: number): string {
    return `${i}_${j}`;
  }
  add(minX: number, minZ: number, maxX: number, maxZ: number, item: T): void {
    for (let i = Math.floor(minX / this.size); i <= Math.floor(maxX / this.size); i++) {
      for (let j = Math.floor(minZ / this.size); j <= Math.floor(maxZ / this.size); j++) {
        const k = this.key(i, j);
        const l = this.cells.get(k);
        if (l) l.push(item);
        else this.cells.set(k, [item]);
      }
    }
  }
  at(x: number, z: number): T[] {
    return this.cells.get(this.key(Math.floor(x / this.size), Math.floor(z / this.size))) ?? [];
  }
}

export interface RoadLine {
  pts: Pt[];
  width: number;
  id: number;
}

/** Answers "is this spot inside a building, or on a road?" */
export class Obstacles {
  private readonly buildings = new Grid<Poly>(40);
  private readonly roads = new Grid<{ a: Pt; b: Pt; half: number; id: number }>(24);
  constructor(buildings: Poly[], roads: RoadLine[]) {
    for (const p of buildings) {
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (const [x, z] of p.outer) {
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minZ = Math.min(minZ, z);
        maxZ = Math.max(maxZ, z);
      }
      this.buildings.add(minX, minZ, maxX, maxZ, p);
    }
    for (const r of roads) {
      for (let i = 0; i + 1 < r.pts.length; i++) {
        const a = r.pts[i]!;
        const b = r.pts[i + 1]!;
        const half = r.width / 2 + 0.6;
        this.roads.add(Math.min(a[0], b[0]) - half, Math.min(a[1], b[1]) - half, Math.max(a[0], b[0]) + half, Math.max(a[1], b[1]) + half, { a, b, half, id: r.id });
      }
    }
  }
  inBuilding(x: number, z: number): boolean {
    for (const p of this.buildings.at(x, z)) if (pointInRing([x, z], p.outer) && !p.holes.some((h) => pointInRing([x, z], h))) return true;
    return false;
  }
  /** True when (x, z) is on a road other than `except` (a tree line belongs to its own road). */
  onRoad(x: number, z: number, except = -1, pad = 0): boolean {
    for (const s of this.roads.at(x, z)) {
      if (s.id === except) continue;
      const dx = s.b[0] - s.a[0];
      const dz = s.b[1] - s.a[1];
      const len2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - s.a[0]) * dx + (z - s.a[1]) * dz) / len2));
      if (Math.hypot(s.a[0] + dx * t - x, s.a[1] + dz * t - z) < s.half + pad) return true;
    }
    return false;
  }
}

// ---------------------------------------------------------------------------------------------------- shapes

function tri(wb: WorldBuilder, acc: Acc, a: V3, b: V3, c: V3, col: RGB, hint: V3): void {
  const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const n = [e1[1]! * e2[2]! - e1[2]! * e2[1]!, e1[2]! * e2[0]! - e1[0]! * e2[2]!, e1[0]! * e2[1]! - e1[1]! * e2[0]!];
  const flip = n[0]! * hint[0] + n[1]! * hint[1] + n[2]! * hint[2] < 0;
  const i0 = wb.vertex(acc, a[0], a[1], a[2], col);
  const i1 = wb.vertex(acc, b[0], b[1], b[2], col);
  const i2 = wb.vertex(acc, c[0], c[1], c[2], col);
  if (flip) acc.idx.push(i0, i2, i1);
  else acc.idx.push(i0, i1, i2);
}

/** A box on a local frame: r = its right axis, f = its front axis (both horizontal unit vectors). Four sides and a top. */
function box(wb: WorldBuilder, acc: Acc, cx: number, y0: number, cz: number, sx: number, sy: number, sz: number, r: Pt, f: Pt, col: RGB, top: RGB = col): void {
  const p = (lx: number, ly: number, lz: number): V3 => [cx + r[0] * lx + f[0] * lz, y0 + ly, cz + r[1] * lx + f[1] * lz];
  const hx = sx / 2;
  const hz = sz / 2;
  const sides: Array<[V3, V3, V3, V3, V3]> = [
    [p(-hx, 0, hz), p(hx, 0, hz), p(hx, sy, hz), p(-hx, sy, hz), [f[0], 0, f[1]]], // front
    [p(hx, 0, -hz), p(-hx, 0, -hz), p(-hx, sy, -hz), p(hx, sy, -hz), [-f[0], 0, -f[1]]], // back
    [p(hx, 0, hz), p(hx, 0, -hz), p(hx, sy, -hz), p(hx, sy, hz), [r[0], 0, r[1]]], // right
    [p(-hx, 0, -hz), p(-hx, 0, hz), p(-hx, sy, hz), p(-hx, sy, -hz), [-r[0], 0, -r[1]]], // left
  ];
  for (const [a, b, c, d, hint] of sides) {
    tri(wb, acc, a, b, c, col, hint);
    tri(wb, acc, a, c, d, col, hint);
  }
  tri(wb, acc, p(-hx, sy, -hz), p(-hx, sy, hz), p(hx, sy, hz), top, [0, 1, 0]);
  tri(wb, acc, p(-hx, sy, -hz), p(hx, sy, hz), p(hx, sy, -hz), top, [0, 1, 0]);
}

const shade = (c: RGB, k: number): RGB => [Math.min(255, c[0] * k), Math.min(255, c[1] * k), Math.min(255, c[2] * k)];

/** A hexagonal bipyramid: the low-poly crown of a tree (12 triangles). */
function crown(wb: WorldBuilder, acc: Acc, cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, col: RGB, spin: number): void {
  const ring: V3[] = [];
  for (let i = 0; i < 6; i++) {
    const a = spin + (i / 6) * Math.PI * 2;
    ring.push([cx + Math.cos(a) * rx, cy, cz + Math.sin(a) * rz]);
  }
  const top: V3 = [cx, cy + ry, cz];
  const bottom: V3 = [cx, cy - ry * 0.72, cz];
  for (let i = 0; i < 6; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % 6]!;
    const mid: V3 = [(a[0] + b[0]) / 2 - cx, 0.4, (a[2] + b[2]) / 2 - cz];
    tri(wb, acc, a, b, top, shade(col, 1.08), mid);
    tri(wb, acc, b, a, bottom, shade(col, 0.62), [mid[0], -0.5, mid[2]]);
  }
}

const LEAVES: RGB[] = [[106, 152, 76], [124, 160, 72], [92, 140, 74], [140, 162, 70], [112, 148, 88], [196, 166, 72], [214, 150, 64]];
const TRUNK: RGB = [104, 88, 70];

/** A plane tree: a short trunk and two overlapping crowns. 34 triangles. */
export function addTree(wb: WorldBuilder, x: number, y: number, z: number, rng: Rng): void {
  const acc = wb.acc('roof', x, z);
  const h = 5.4 + rng.next() * 2.6;
  const r = 2.1 + rng.next() * 1.2;
  const col = rng.next() < 0.14 ? LEAVES[5 + rng.int(0, 2)]! : LEAVES[rng.int(0, 5)]!;
  box(wb, acc, x, y, z, 0.5, h * 0.55, 0.5, [1, 0], [0, 1], TRUNK);
  const spin = rng.next() * 3;
  crown(wb, acc, x, y + h * 0.78, z, r, r * 0.95, r, col, spin);
  crown(wb, acc, x + (rng.next() - 0.5) * r * 0.8, y + h * 0.58, z + (rng.next() - 0.5) * r * 0.8, r * 0.78, r * 0.7, r * 0.78, shade(col, 0.93), spin + 0.5);
}

const POLE: RGB = [40, 78, 62];
const GLOBE: RGB = [252, 234, 180];

/** A Paris street lamp: a green pole with a cream globe lantern on an arm. 20 triangles. */
export function addLamp(wb: WorldBuilder, x: number, y: number, z: number, toward: Pt): void {
  const acc = wb.acc('roof', x, z);
  const r: Pt = [-toward[1], toward[0]];
  box(wb, acc, x, y, z, 0.2, 4.6, 0.2, r, toward, POLE);
  box(wb, acc, x + toward[0] * 0.45, y + 4.5, z + toward[1] * 0.45, 0.14, 0.14, 0.9, r, toward, POLE);
  box(wb, acc, x + toward[0] * 0.85, y + 4.2, z + toward[1] * 0.85, 0.46, 0.5, 0.46, r, toward, GLOBE);
}

const SHIRTS: RGB[] = [[196, 70, 62], [64, 104, 168], [230, 196, 84], [92, 150, 106], [216, 216, 208], [150, 84, 150], [226, 132, 66], [52, 60, 80]];
const SKIN: RGB[] = [[236, 188, 150], [214, 160, 120], [168, 112, 80], [120, 80, 58]];

/** A small standing person: trousers, shirt, head. 30 triangles. */
export function addPerson(wb: WorldBuilder, x: number, y: number, z: number, rng: Rng): void {
  const acc = wb.acc('roof', x, z);
  const a = rng.next() * Math.PI * 2;
  const f: Pt = [Math.sin(a), Math.cos(a)];
  const r: Pt = [f[1], -f[0]];
  box(wb, acc, x, y, z, 0.34, 0.8, 0.22, r, f, rng.next() < 0.5 ? [44, 52, 74] : [88, 76, 64]);
  box(wb, acc, x, y + 0.8, z, 0.44, 0.62, 0.28, r, f, SHIRTS[rng.int(0, SHIRTS.length)]!);
  box(wb, acc, x, y + 1.42, z, 0.26, 0.26, 0.26, r, f, SKIN[rng.int(0, SKIN.length)]!);
}

const BOX_GREEN: RGB = [52, 104, 82];
const BOX_DARK: RGB = [36, 78, 62];
const BOOKS: RGB[] = [[168, 58, 50], [48, 80, 138], [225, 196, 122], [74, 107, 74], [122, 63, 107], [217, 209, 189]];

/** A bouquiniste's box: green, lid propped up against the parapet, a row of books. `f` points away from the wall. About 90 triangles. */
export function addStall(wb: WorldBuilder, x: number, y: number, z: number, f: Pt, rng: Rng): void {
  const acc = wb.acc('roof', x, z);
  const r: Pt = [f[1], -f[0]];
  box(wb, acc, x, y, z, 1.9, 0.55, 0.74, r, f, BOX_GREEN, BOX_DARK);
  // the lid, standing open behind the box (a thin tall box, leaning would need a tilt: a slightly set-back panel reads the same)
  box(wb, acc, x - f[0] * 0.42, y + 0.55, z - f[1] * 0.42, 1.94, 0.92, 0.05, r, f, BOX_GREEN);
  for (let i = 0; i < 5; i++) {
    const w = 0.28;
    const bx = x + r[0] * (-0.76 + i * 0.38) + f[0] * 0.05;
    const bz = z + r[1] * (-0.76 + i * 0.38) + f[1] * 0.05;
    box(wb, acc, bx, y + 0.55, bz, w, 0.3 + rng.next() * 0.08, 0.5, r, f, BOOKS[rng.int(0, BOOKS.length)]!);
  }
}

// ---------------------------------------------------------------------------------------------------- placement

export interface WallPiece {
  /** Midpoint of the wall piece. */
  mid: Pt;
  /** Unit vector pointing away from the water, onto the land. */
  land: Pt;
  /** Along the wall. */
  along: Pt;
  /** True for the big rivers; ponds and canal basins do not get stalls. */
  river: boolean;
}

export interface ScatterInput {
  wb: WorldBuilder;
  ground: (x: number, z: number) => number;
  obstacles: Obstacles;
  roads: RoadLine[];
  walls: WallPiece[];
  parks: Poly[];
  bridges: Array<{ mid: Pt; along: Pt; width: number; y: number }>;
  inside: (x: number, z: number, pad?: number) => boolean;
}

export interface ScatterStats {
  /** Where every tree went (for tests). */
  treeSpots: Pt[];
  trees: number;
  lamps: number;
  people: number;
  stalls: number;
}

/** The one pass that dresses the map. */
export function scatter(s: ScatterInput): ScatterStats {
  const stats: ScatterStats = { treeSpots: [], trees: 0, lamps: 0, people: 0, stalls: 0 };
  const lift = 0.09;
  const plant = (x: number, z: number, rng: Rng): void => {
    addTree(s.wb, x, s.ground(x, z) + lift, z, rng);
    stats.trees++;
    stats.treeSpots.push([x, z]);
  };
  const free = (x: number, z: number, roadId = -1, pad = 1.6): boolean => s.inside(x, z) && !s.obstacles.inBuilding(x, z) && !s.obstacles.onRoad(x, z, roadId, pad);

  // avenue trees and lamps: both sides of every wide road, a lamp on one side of the narrower ones
  for (const road of s.roads) {
    const rng = new Rng(hashSeed(`avenue${road.id}`));
    const wide = road.width >= 8.5;
    const lampy = road.width >= 6;
    if (!wide && !lampy) continue;
    let carry = rng.next() * 10;
    let lampCarry = rng.next() * 28;
    for (let i = 0; i + 1 < road.pts.length; i++) {
      const a = road.pts[i]!;
      const b = road.pts[i + 1]!;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 0.5) continue;
      const dx = (b[0] - a[0]) / len;
      const dz = (b[1] - a[1]) / len;
      for (let d = carry; d < len; d += 10) {
        for (const side of [-1, 1]) {
          const off = road.width / 2 + 2.3;
          const x = a[0] + dx * d - dz * off * side;
          const z = a[1] + dz * d + dx * off * side;
          if (wide && free(x, z, road.id, 0.9)) {
            plant(x, z, rng);
          }
        }
        carry = d + 10 - len;
      }
      for (let d = lampCarry; d < len; d += 28) {
        const side = ((Math.floor(d / 28) + i) & 1) === 0 ? 1 : -1;
        const off = road.width / 2 + 0.8;
        const x = a[0] + dx * d - dz * off * side;
        const z = a[1] + dz * d + dx * off * side;
        if (free(x, z, road.id, 0.4)) {
          addLamp(s.wb, x, s.ground(x, z) + lift, z, [dz * side, -dx * side]);
          stats.lamps++;
        }
        lampCarry = d + 28 - len;
      }
    }
  }

  // the quays: a row of trees and lamps behind the wall, the stalls against it, people along it
  const rngQuay = new Rng(hashSeed('quay'));
  s.walls.forEach((w, i) => {
    if (!w.river) return;
    const treeAt: Pt = [w.mid[0] + w.land[0] * 2.6, w.mid[1] + w.land[1] * 2.6];
    if (free(treeAt[0], treeAt[1], -1, 0.8) && i % 1 === 0) {
      plant(treeAt[0], treeAt[1], rngQuay);
    }
    if (i % 3 === 0) {
      const lp: Pt = [w.mid[0] + w.land[0] * 1.2 + w.along[0] * 5, w.mid[1] + w.land[1] * 1.2 + w.along[1] * 5];
      if (free(lp[0], lp[1], -1, 0.3)) {
        addLamp(s.wb, lp[0], s.ground(lp[0], lp[1]) + lift, lp[1], [-w.land[0], -w.land[1]]);
        stats.lamps++;
      }
    }
    // stalls in runs of three pieces, then a gap
    if (Math.floor(i / 3) % 11 === 0) {
      for (let k = 0; k < 4; k++) {
        const t = -4.8 + k * 3.2;
        const px = w.mid[0] + w.along[0] * t + w.land[0] * 0.55;
        const pz = w.mid[1] + w.along[1] * t + w.land[1] * 0.55;
        if (s.inside(px, pz) && !s.obstacles.inBuilding(px, pz)) {
          addStall(s.wb, px, s.ground(px, pz) + lift, pz, w.land, rngQuay);
          stats.stalls++;
        }
      }
    } else if (rngQuay.next() < 0.45) {
      const px = w.mid[0] + w.land[0] * (1.5 + rngQuay.next() * 1.5) + w.along[0] * (rngQuay.next() * 8 - 4);
      const pz = w.mid[1] + w.land[1] * (1.5 + rngQuay.next() * 1.5) + w.along[1] * (rngQuay.next() * 8 - 4);
      if (free(px, pz, -1, 0.2)) {
        addPerson(s.wb, px, s.ground(px, pz) + lift, pz, rngQuay);
        stats.people++;
      }
    }
  });

  // people on the bridges, at the sides of the deck
  const rngBridge = new Rng(hashSeed('bridges'));
  for (const b of s.bridges) {
    if (rngBridge.next() < 0.5) continue;
    const side = rngBridge.next() < 0.5 ? -1 : 1;
    const nx = -b.along[1];
    const nz = b.along[0];
    const off = (b.width / 2 - 1.1) * side;
    addPerson(s.wb, b.mid[0] + nx * off, b.y + 0.1, b.mid[1] + nz * off, rngBridge);
    stats.people++;
  }

  // park trees: a jittered grid inside every park and wood
  for (const park of s.parks) {
    const rng = new Rng(hashSeed(`park${park.id}`));
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const [x, z] of park.outer) {
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z);
      maxZ = Math.max(maxZ, z);
    }
    const step = park.tags['natural'] === 'wood' ? 7 : 9.5;
    let planted = 0;
    for (let x = minX; x <= maxX && planted < 400; x += step) {
      for (let z = minZ; z <= maxZ && planted < 400; z += step) {
        const px = x + (rng.next() - 0.5) * step * 0.7;
        const pz = z + (rng.next() - 0.5) * step * 0.7;
        if (!pointInRing([px, pz], park.outer) || park.holes.some((h) => pointInRing([px, pz], h))) continue;
        if (!free(px, pz, -1, 0.6)) continue;
        plant(px, pz, rng);
        planted++;
      }
    }
  }
  return stats;
}
