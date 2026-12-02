import polygonClipping from 'polygon-clipping';
import type { RouteIndex } from './corridor';
import { drawnWidth } from './graph';
import { bboxOf, dist, pointInRing, type Pt, type Projection } from './geo';
import type { OsmElement } from './overpass';
import type { Poly } from './rings';
import type { RGB, WorldBuilder } from './world';

const ROAD_COLOR: Record<string, RGB> = {
  motorway: [62, 65, 70],
  trunk: [62, 65, 70],
  primary: [62, 65, 70],
  secondary: [64, 67, 72],
  tertiary: [68, 71, 76],
  unclassified: [70, 73, 78],
  residential: [72, 75, 80],
  living_street: [96, 96, 98],
  service: [84, 86, 90],
  pedestrian: [176, 170, 156],
};
const AREA_COLOR = {
  park: [112, 150, 88] as RGB,
  wood: [92, 130, 74] as RGB,
  water: [79, 134, 168] as RGB,
  plaza: [176, 170, 156] as RGB,
};

/** Height of a water surface: a low percentile of the ground under it, so the Seine is one flat sheet and the banks rise above it. */
function waterLevel(terrain: (x: number, z: number) => number, ring: Pt[]): number {
  const b = bboxOf(ring);
  const hs: number[] = [];
  for (let x = b.minX; x <= b.maxX; x += 12) {
    for (let z = b.minZ; z <= b.maxZ; z += 12) if (pointInRing([x, z], ring)) hs.push(terrain(x, z));
  }
  if (hs.length < 3) return terrain(ring[0]![0], ring[0]![1]);
  hs.sort((p, q) => p - q);
  return hs[Math.floor(hs.length * 0.15)]!;
}

export interface GroundStats {
  roadSegments: number;
  areas: number;
}

/** A strip is split in two where the ground at its middle is further than this from the straight line between its ends. */
const STRIP_TOLERANCE = 0.04;
const STRIP_MIN_LENGTH = 6;
const STRIP_MAX_DEPTH = 5;

/**
 * One street segment as a flat strip draped on the ground. A segment is one quad, so its four corners are the only height samples:
 * over a dip or a crest in the road (an underpass, a hump) that quad is a straight chord and can float well above the real surface,
 * burying the race car. The strip is therefore halved wherever the ground at its middle departs from the chord, down to 6 m pieces.
 */
function emitStrip(wb: WorldBuilder, a: Pt, b: Pt, width: number, y: number, color: RGB, depth: number): number {
  const len = dist(a, b);
  if (len < 0.05) return 0;
  const ground = wb.terrain;
  if (ground && depth < STRIP_MAX_DEPTH && len > STRIP_MIN_LENGTH) {
    const m: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const chord = (ground(a[0], a[1]) + ground(b[0], b[1])) / 2;
    if (Math.abs(ground(m[0], m[1]) - chord) > STRIP_TOLERANCE) return emitStrip(wb, a, m, width, y, color, depth + 1) + emitStrip(wb, m, b, width, y, color, depth + 1);
  }
  const dx = (b[0] - a[0]) / len;
  const dz = (b[1] - a[1]) / len;
  const ex = dx * 0.4; // slight overlap hides gaps at joints
  const ez = dz * 0.4;
  const hx = (-dz * width) / 2;
  const hz = (dx * width) / 2;
  wb.quad(
    wb.acc('ground', (a[0] + b[0]) / 2, (a[1] + b[1]) / 2),
    [
      [a[0] - ex + hx, y, a[1] - ez + hz],
      [b[0] + ex + hx, y, b[1] + ez + hz],
      [b[0] + ex - hx, y, b[1] + ez - hz],
      [a[0] - ex - hx, y, a[1] - ez - hz],
    ],
    null,
    color,
    [0, 1, 0],
    true,
  );
  return 1;
}

/** Streets other than the race route, drawn as flat vertex-coloured strips just above the ground plane. */
export function buildRoads(wb: WorldBuilder, highways: OsmElement[], proj: Projection, route: RouteIndex, maxDistance: number): number {
  let segs = 0;
  const sorted = [...highways].filter((e) => e.type === 'way' && e.geometry).sort((a, b) => a.id - b.id);
  for (const w of sorted) {
    const hw = w.tags?.['highway'] ?? '';
    const color = ROAD_COLOR[hw] ?? ROAD_COLOR[hw.replace('_link', '')];
    if (!color || w.tags?.['area'] === 'yes') continue;
    const width = Math.min(drawnWidth(w.tags ?? {}), 40);
    const y = hw === 'pedestrian' ? 0.04 : 0.02;
    const pts = w.geometry!.map((g) => proj.toLocal(g.lat, g.lon));
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i]!;
      const b = pts[i + 1]!;
      const mx = (a[0] + b[0]) / 2;
      const mz = (a[1] + b[1]) / 2;
      if (!route.nearest(mx, mz, maxDistance)) continue;
      segs += emitStrip(wb, a, b, width, y, color, 0);
    }
  }
  return segs;
}

function areaKind(tags: Record<string, string>): { color: RGB; y: number; water?: boolean } | null {
  if (tags['natural'] === 'water' || tags['waterway'] === 'riverbank') return { color: AREA_COLOR.water, y: 0.09, water: true };
  if (tags['natural'] === 'wood' || tags['landuse'] === 'forest') return { color: AREA_COLOR.wood, y: 0.08 };
  if (tags['leisure'] === 'park' || tags['leisure'] === 'garden' || tags['leisure'] === 'playground' || tags['leisure'] === 'pitch' || tags['landuse'] === 'grass' || tags['landuse'] === 'recreation_ground' || tags['landuse'] === 'village_green' || tags['landuse'] === 'cemetery') {
    return { color: AREA_COLOR.park, y: 0.07 };
  }
  if (tags['highway'] === 'pedestrian') return { color: AREA_COLOR.plaza, y: 0.055 };
  return null;
}

/** Parks, water and plazas, clipped to a box around the route so huge polygons (the Seine) stay small. */
export function buildAreas(wb: WorldBuilder, polys: Poly[], clipBox: { minX: number; minZ: number; maxX: number; maxZ: number }): number {
  let count = 0;
  const rect: polygonClipping.Polygon = [
    [
      [clipBox.minX, clipBox.minZ],
      [clipBox.maxX, clipBox.minZ],
      [clipBox.maxX, clipBox.maxZ],
      [clipBox.minX, clipBox.maxZ],
      [clipBox.minX, clipBox.minZ],
    ],
  ];
  for (const poly of polys) {
    const kind = areaKind(poly.tags);
    if (!kind) continue;
    let result: polygonClipping.MultiPolygon;
    try {
      const subject: polygonClipping.Polygon = [[...poly.outer, poly.outer[0]!].map((p) => [p[0], p[1]] as [number, number]), ...poly.holes.map((h) => [...h, h[0]!].map((p) => [p[0], p[1]] as [number, number]))];
      result = polygonClipping.intersection(subject, rect);
    } catch {
      continue;
    }
    for (const [outerRing, ...holeRings] of result) {
      if (!outerRing || outerRing.length < 4) continue;
      const outer: Pt[] = outerRing.slice(0, -1).map((p) => [p[0], p[1]]);
      const holes: Pt[][] = holeRings.map((h) => h.slice(0, -1).map((p) => [p[0], p[1]] as Pt));
      // earcut wants the outer ring first with consistent winding; chunk by the polygon's first vertex
      const acc = wb.acc(kind.water ? 'water' : 'ground', outer[0]![0], outer[0]![1]);
      if (!wb.terrain) wb.polygon(acc, outer, holes, kind.y, kind.color);
      else if (kind.water) wb.polygon(acc, outer, holes, kind.y + waterLevel(wb.terrain, outer), kind.color); // water is level, never draped
      else wb.drapedPolygon(acc, outer, holes, kind.y, kind.color, 20);
      count++;
    }
  }
  return count;
}

export { pointInRing };
