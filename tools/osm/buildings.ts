import polygonClipping from 'polygon-clipping';
import { hashSeed, Rng } from '@paname/shared';
import type { RouteIndex } from './corridor';
import { bboxOf, pointInRing, ringArea, type Pt } from './geo';
import type { Poly } from './rings';
import type { RGB, WorldBuilder } from './world';

export interface LandmarkSpot {
  id: string;
  x: number;
  z: number;
}

export interface LandmarkFootprint {
  id: string;
  x: number;
  z: number;
  rotY: number;
  size: [number, number, number];
  fromOsm: boolean;
  /** Centre of the footprint's oriented bounding box. */
  cx: number;
  cz: number;
}

export interface BuildingStats {
  total: number;
  built: number;
  clipped: number;
  dropped: number;
  mansard: number;
  flat: number;
  triangles: number;
}

const FLOOR_H = 3.2;
const MANSARD_H = 3.4;
const MANSARD_INSET = 2.6;
const TINT_HAUSSMANN: RGB[] = [
  [255, 252, 244],
  [250, 244, 228],
  [246, 238, 218],
  [252, 247, 236],
  [240, 232, 212],
];
const TINT_PLAIN: RGB[] = [
  [226, 228, 230],
  [236, 234, 228],
  [214, 222, 230],
];
const ZINC: RGB[] = [
  [98, 108, 122],
  [88, 98, 112],
  [108, 116, 128],
];
const FLAT_ROOF: RGB = [126, 128, 130];

interface Info {
  wallH: number;
  levels: number;
  haussmann: boolean;
  tint: RGB;
  zinc: RGB;
}

function describe(tags: Record<string, string>, area: number, rng: Rng, hasHoles: boolean, mansardMaxArea = 1800, mansardMinHeight = 15): Info {
  let total = parseFloat((tags['height'] ?? '').replace(',', '.'));
  let levels = parseFloat(tags['building:levels'] ?? '');
  if (!Number.isFinite(total) || total <= 0) {
    if (Number.isFinite(levels) && levels > 0) total = levels * FLOOR_H + (parseFloat(tags['roof:levels'] ?? '') || 0) * 2;
    else {
      levels = 5 + rng.int(0, 3);
      total = levels * FLOOR_H;
    }
  } else if (!Number.isFinite(levels)) levels = Math.round(total / FLOOR_H);
  total = Math.min(Math.max(total, 3), 70);
  const kind = tags['building'] ?? 'yes';
  const commercial = ['commercial', 'retail', 'office', 'industrial', 'warehouse', 'garage', 'garages', 'service', 'kiosk', 'shed', 'hut'].includes(kind);
  const haussmann = !commercial && !hasHoles && levels >= (mansardMinHeight >= 15 ? 5 : 3) && area >= 60 && area <= mansardMaxArea && total >= mansardMinHeight;
  const wallH = haussmann ? Math.max(total - MANSARD_H, Math.min(12, mansardMinHeight * 0.8)) : total;
  const palette = haussmann || kind === 'apartments' || kind === 'residential' || kind === 'house' || kind === 'yes' ? TINT_HAUSSMANN : TINT_PLAIN;
  return { wallH, levels, haussmann, tint: rng.pick(palette), zinc: rng.pick(ZINC) };
}

type Geom = polygonClipping.Polygon | polygonClipping.MultiPolygon;

const closeRing = (r: Pt[]): Pt[] => [...r, r[0]!];
const open = (r: polygonClipping.Ring): Pt[] => r.slice(0, -1).map((p) => [p[0], p[1]] as Pt);

/** Subtracts the playable corridor from a footprint; returns the remaining pieces (outer ring + holes). */
function clipToCorridor(poly: Poly, route: RouteIndex): Poly[] | 'unchanged' {
  const bb = bboxOf(poly.outer);
  const quads = route.quadsNear(bb.minX, bb.minZ, bb.maxX, bb.maxZ);
  if (quads.length === 0) return 'unchanged';
  const subject: Geom = [[closeRing(poly.outer), ...poly.holes.map(closeRing)]];
  const result = polygonClipping.difference(subject, ...quads.map((q) => [closeRing(q)] as Geom));
  const pieces: Poly[] = [];
  for (const [outerRing, ...holeRings] of result) {
    if (!outerRing) continue;
    const outer = open(outerRing);
    if (outer.length < 3) continue;
    if (ringArea(outer) < 0) outer.reverse();
    const holes = holeRings.map(open).map((h) => (ringArea(h) > 0 ? h.slice().reverse() : h));
    pieces.push({ id: poly.id, tags: poly.tags, outer, holes });
  }
  return pieces;
}

function insetRing(ring: Pt[], d: number): Pt[] | null {
  const n = ring.length;
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const p = ring[(i + n - 1) % n]!;
    const c = ring[i]!;
    const q = ring[(i + 1) % n]!;
    const l1 = Math.hypot(c[0] - p[0], c[1] - p[1]);
    const l2 = Math.hypot(q[0] - c[0], q[1] - c[1]);
    if (l1 < 1e-6 || l2 < 1e-6) return null;
    // inward (left) normals for a positive-area ring
    const n1: Pt = [-(c[1] - p[1]) / l1, (c[0] - p[0]) / l1];
    const n2: Pt = [-(q[1] - c[1]) / l2, (q[0] - c[0]) / l2];
    const k = 1 + n1[0] * n2[0] + n1[1] * n2[1];
    if (k < 0.25) return null; // too sharp for a clean miter
    out.push([c[0] + ((n1[0] + n2[0]) * d) / k, c[1] + ((n1[1] + n2[1]) * d) / k]);
  }
  const a0 = ringArea(ring);
  const a1 = ringArea(out);
  if (a1 < a0 * 0.3 || a1 > a0 * 0.97) return null;
  if (!out.every((p) => pointInRing(p, ring))) return null;
  return out;
}

/** Walls reach this far below the footprint's lowest ground so a sloping street never shows a gap under them. */
const SKIRT = 0.8;

/** Facade kit variants (shopfront styles); the integer part of the wall UV's v carries it, 16 apart (see districtWorld.ts). */
const FACADE_VARIANTS = 8;

function addWalls(wb: WorldBuilder, ring: Pt[], hole: boolean, h: number, tint: RGB, variant: number): number {
  let tris = 0;
  let u = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (len < 0.15) continue;
    // outward normal: right-hand side of travel for outer rings, left-hand side for holes (they face into the void)
    const nx = hole ? -dz / len : dz / len;
    const nz = hole ? dx / len : -dx / len;
    const acc = wb.acc('facade', (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    const u1 = u + len / 3.6;
    wb.quad(
      acc,
      [
        [a[0], -SKIRT, a[1]],
        [b[0], -SKIRT, b[1]],
        [b[0], h, b[1]],
        [a[0], h, a[1]],
      ],
      [
        [u, variant * 16 + 1 - SKIRT / 6.4], // v: variant * 16 + 1 + height / 6.4 (the +1 keeps encoded UVs positive)
        [u1, variant * 16 + 1 - SKIRT / 6.4],
        [u1, variant * 16 + 1 + h / 6.4],
        [u, variant * 16 + 1 + h / 6.4],
      ],
      tint,
      [nx, 0, nz],
    );
    u = u1;
    tris += 2;
  }
  return tris;
}

/**
 * Extrudes every footprint near the route into Haussmann-style masses (cream walls with window tiles, zinc mansard
 * roofs or flat roofs), clipped so nothing intrudes into the playable corridor.
 */
/** Options for the whole-city bake. The district bake passes none, so its output does not change. */
export interface BuildOptions {
  /** Courtyards smaller than this share of the footprint are filled in, so a city block gets a mansard like a single building (default: keep them). */
  solidCourtyards?: number;
  /** Largest footprint that still gets a mansard (default 1800 m2). */
  mansardMaxArea?: number;
  /** Lowest building that still gets a mansard (default 15 m). */
  mansardMinHeight?: number;
  /** Brick chimneys on mansard roofs. */
  chimneys?: boolean;
  /** Narrow or irregular footprints retry the mansard with a smaller inset (a steeper roof) instead of falling back to a flat one. */
  softInset?: boolean;
}

const BRICK: RGB = [188, 96, 66];
const BRICK_DK: RGB = [128, 70, 52];
const CAP: RGB = [78, 74, 72];

/** A square brick chimney with a dark cap: four walls and a top (the bottom is never seen). */
function chimney(wb: WorldBuilder, acc: ReturnType<WorldBuilder['acc']>, x: number, y: number, z: number, h: number): number {
  const r = 0.45;
  const c: Array<[number, number]> = [[-r, -r], [r, -r], [r, r], [-r, r]];
  for (let i = 0; i < 4; i++) {
    const a = c[i]!;
    const b = c[(i + 1) % 4]!;
    const nx = (a[1] + b[1]) / 2;
    const nz = -(a[0] + b[0]) / 2;
    wb.quad(acc, [[x + a[0], y, z + a[1]], [x + b[0], y, z + b[1]], [x + b[0], y + h, z + b[1]], [x + a[0], y + h, z + a[1]]], null, i % 2 ? BRICK_DK : BRICK, [nz * -1, 0, nx * -1]);
  }
  wb.quad(acc, [[x - r - 0.08, y + h, z - r - 0.08], [x + r + 0.08, y + h, z - r - 0.08], [x + r + 0.08, y + h + 0.12, z + r + 0.08], [x - r - 0.08, y + h + 0.12, z + r + 0.08]], null, CAP, [0, 1, 0]);
  return 10;
}

export function buildBuildings(
  polys: Poly[],
  route: RouteIndex,
  spots: LandmarkSpot[],
  wb: WorldBuilder,
  maxDistance: number,
  opts: BuildOptions = {},
): { stats: BuildingStats; landmarks: Map<string, LandmarkFootprint> } {
  const stats: BuildingStats = { total: 0, built: 0, clipped: 0, dropped: 0, mansard: 0, flat: 0, triangles: 0 };
  const landmarks = new Map<string, LandmarkFootprint>();

  for (const poly of polys) {
    stats.total++;
    const c = poly.outer[0]!;
    const near = route.nearest(c[0], c[1], maxDistance + 80);
    if (!near) continue;

    const spot = spots.find((s) => pointInRing([s.x, s.z], poly.outer));
    if (spot) {
      // orientation: local X (width) along the longest edge, local Z (depth) across it
      let best = 0;
      let ex = 1;
      let ez = 0;
      for (let i = 0; i < poly.outer.length; i++) {
        const a = poly.outer[i]!;
        const b = poly.outer[(i + 1) % poly.outer.length]!;
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (l > best) {
          best = l;
          ex = (b[0] - a[0]) / l;
          ez = (b[1] - a[1]) / l;
        }
      }
      const rot = Math.atan2(-ez, ex);
      let w0 = Infinity;
      let w1 = -Infinity;
      let d0 = Infinity;
      let d1 = -Infinity;
      for (const [x, z] of poly.outer) {
        const along = x * ex + z * ez;
        const across = -x * ez + z * ex;
        w0 = Math.min(w0, along);
        w1 = Math.max(w1, along);
        d0 = Math.min(d0, across);
        d1 = Math.max(d1, across);
      }
      const prev = landmarks.get(spot.id);
      const area = (w1 - w0) * (d1 - d0);
      if (!prev || area > prev.size[0] * prev.size[1]) {
        const h = parseFloat(poly.tags['height'] ?? '') || 0;
        const ac = (w0 + w1) / 2;
        const bc = (d0 + d1) / 2;
        landmarks.set(spot.id, { id: spot.id, x: spot.x, z: spot.z, rotY: rot, size: [Math.round(w1 - w0), Math.round(d1 - d0), h], fromOsm: true, cx: ac * ex - bc * ez, cz: ac * ez + bc * ex });
      }
      continue; // the landmark slot draws it
    }

    let pieces: Poly[];
    try {
      const r = clipToCorridor(poly, route);
      if (r === 'unchanged') pieces = [poly];
      else {
        pieces = r;
        stats.clipped++;
      }
    } catch {
      stats.dropped++;
      continue;
    }

    const rng = new Rng(hashSeed(`b${poly.id}`));
    if (opts.solidCourtyards !== undefined) {
      pieces = pieces.map((pc) => {
        const outerArea = ringArea(pc.outer);
        const holesArea = pc.holes.reduce((a, h) => a + Math.abs(ringArea(h)), 0);
        return holesArea < opts.solidCourtyards! * outerArea ? { ...pc, holes: [] } : pc;
      });
    }
    for (const piece of pieces) {
      const area = ringArea(piece.outer) + piece.holes.reduce((a, h) => a + ringArea(h), 0);
      if (area < 14 || piece.outer.length < 3) {
        stats.dropped++;
        continue;
      }
      const info = describe(poly.tags, area, rng, piece.holes.length > 0, opts.mansardMaxArea, opts.mansardMinHeight);
      // a building stands on the lowest ground under its footprint; the higher side sinks into the slope
      wb.yBase = wb.terrain ? Math.min(...piece.outer.map(([x, z]) => wb.terrain!(x, z))) : 0;
      const variant = rng.int(0, FACADE_VARIANTS);
      let tris = addWalls(wb, piece.outer, false, info.wallH, info.tint, variant);
      for (const h of piece.holes) tris += addWalls(wb, h, true, info.wallH, info.tint, variant);

      const cx = piece.outer[0]![0];
      const cz = piece.outer[0]![1];
      const roofAcc = wb.acc('roof', cx, cz);
      let inset = info.haussmann ? insetRing(piece.outer, MANSARD_INSET) : null;
      if (!inset && info.haussmann && opts.softInset) for (const d of [1.7, 1.1, 0.6]) inset ??= insetRing(piece.outer, d);
      if (inset) {
        // sloped zinc band from the wall top to the inset ring, then a flat cap
        const bandColor: RGB = [info.zinc[0] * 0.85, info.zinc[1] * 0.85, info.zinc[2] * 0.85];
        const n = piece.outer.length;
        for (let i = 0; i < n; i++) {
          const a = piece.outer[i]!;
          const b = piece.outer[(i + 1) % n]!;
          const a2 = inset[i]!;
          const b2 = inset[(i + 1) % n]!;
          const dx = b[0] - a[0];
          const dz = b[1] - a[1];
          const len = Math.hypot(dx, dz) || 1;
          wb.quad(
            roofAcc,
            [
              [a[0], info.wallH, a[1]],
              [b[0], info.wallH, b[1]],
              [b2[0], info.wallH + MANSARD_H, b2[1]],
              [a2[0], info.wallH + MANSARD_H, a2[1]],
            ],
            null,
            bandColor,
            [dz / len, 0.8, -dx / len],
          );
          stats.triangles += 2;
        }
        wb.polygon(roofAcc, inset, [], info.wallH + MANSARD_H, info.zinc);
        tris += 2 * n + (inset.length - 2);
        if (opts.chimneys) {
          // one or two chimneys, set well in from the edge of the cap
          const gx = inset.reduce((a, q) => a + q[0], 0) / inset.length;
          const gz = inset.reduce((a, q) => a + q[1], 0) / inset.length;
          const count = 1 + rng.int(0, 2);
          for (let k = 0; k < count; k++) {
            const q = inset[(k * Math.max(1, Math.floor(inset.length / (count + 1))) + 1) % inset.length]!;
            tris += chimney(wb, roofAcc, q[0] + (gx - q[0]) * 0.18, info.wallH + MANSARD_H, q[1] + (gz - q[1]) * 0.18, 1.5 + rng.next() * 0.9);
          }
        }
        stats.mansard++;
      } else {
        wb.polygon(roofAcc, piece.outer, piece.holes, info.wallH, FLAT_ROOF);
        tris += piece.outer.length - 2;
        stats.flat++;
      }
      stats.triangles += tris;
      stats.built++;
    }
    wb.yBase = 0;
  }
  return { stats, landmarks };
}
