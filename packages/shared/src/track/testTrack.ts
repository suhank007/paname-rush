import { Centerline, makeSample, type ControlPointInput } from './centerline';
import { TRACK_SCHEMA_ID, type TrackData } from './schema';

/**
 * Hand-authored test circuit, written through the REAL track.json format so Phase 3 swaps data, not code.
 * A Paris-style street grid: long start straight, eight right-angle corners (radius 15 m), a notch that forms a
 * hairpin-like block and a cobbled stretch. About 1.2 km.
 */
const CORNER_RADIUS = 15;

/** [x, z, halfWidth] of each corner vertex, clockwise on the map (x east, z south). */
const VERTICES: Array<[number, number, number]> = [
  [-40, 0, 8.5],
  [280, 0, 8.5],
  [280, 150, 8],
  [190, 150, 7],
  [190, 80, 6.5],
  [110, 80, 6.5],
  [110, 220, 7.5],
  [-40, 220, 8],
];

function roundedLoop(vertices: Array<[number, number, number]>, radius: number): ControlPointInput[] {
  const n = vertices.length;
  const pts: Pt[] = [];
  const unit = (ax: number, az: number, bx: number, bz: number): [number, number] => {
    const d = Math.hypot(bx - ax, bz - az);
    return [(bx - ax) / d, (bz - az) / d];
  };
  for (let i = 0; i < n; i++) {
    const prev = vertices[(i + n - 1) % n]!;
    const cur = vertices[i]!;
    const next = vertices[(i + 1) % n]!;
    const d1 = unit(prev[0], prev[1], cur[0], cur[1]);
    const d2 = unit(cur[0], cur[1], next[0], next[1]);
    const cx = cur[0] + (d2[0] - d1[0]) * radius;
    const cz = cur[1] + (d2[1] - d1[1]) * radius;
    const a: [number, number] = [-d2[0], -d2[1]];
    const b: [number, number] = d1;
    for (let k = 0; k <= 4; k++) {
      const th = (k / 4) * (Math.PI / 2);
      const vx = a[0] * Math.cos(th) + b[0] * Math.sin(th);
      const vz = a[1] * Math.cos(th) + b[1] * Math.sin(th);
      pts.push({ x: cx + vx * radius, z: cz + vz * radius, w: cur[2] });
    }
    // guide points along the straight that follows this corner
    const nextCorner = vertices[(i + 1) % n]!;
    const len = Math.hypot(nextCorner[0] - cur[0], nextCorner[1] - cur[1]) - 2 * radius;
    const subs = Math.max(0, Math.ceil(len / 55) - 1);
    for (let k = 1; k <= subs; k++) {
      const t = k / (subs + 1);
      const sx = cur[0] + d2[0] * radius + d2[0] * len * t;
      const sz = cur[1] + d2[1] * radius + d2[1] * len * t;
      pts.push({ x: sx, z: sz, w: cur[2] + (nextCorner[2] - cur[2]) * t });
    }
  }
  // insert the start/finish point (0, 0) in loop order on the top straight: it becomes the first point, so s = 0
  return insertStart(pts, { x: 0, z: 0, w: 8.5 }).map((q) => ({ p: [round(q.x), 0, round(q.z)], w: [q.w, q.w] }));
}

type Pt = { x: number; z: number; w: number };

/** Returns the loop rotated so that `start` comes first, inserted between the two consecutive points it lies between. */
function insertStart(loop: Pt[], start: Pt): Pt[] {
  let bestI = 0;
  let bestD = Infinity;
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i]!;
    const b = loop[(i + 1) % loop.length]!;
    const d = Math.hypot((a.x + b.x) / 2 - start.x, (a.z + b.z) / 2 - start.z);
    if (d < bestD) {
      bestD = d;
      bestI = i;
    }
  }
  return [start, ...loop.slice(bestI + 1), ...loop.slice(0, bestI + 1)];
}

export const TEST_TRACK_POINTS: ControlPointInput[] = roundedLoop(VERTICES, CORNER_RADIUS);

const WALL_OFFSET = 1.2;

export function buildTestTrack(): TrackData {
  const cl = new Centerline(TEST_TRACK_POINTS, true, 1);
  const L = cl.length;
  const tmp = makeSample();

  const left: Array<[number, number]> = [];
  const right: Array<[number, number]> = [];
  for (let s = 0; s < L; s += 3) {
    cl.at(s, tmp);
    left.push([round(tmp.x + Math.cos(tmp.h) * (tmp.halfL + WALL_OFFSET)), round(tmp.z - Math.sin(tmp.h) * (tmp.halfL + WALL_OFFSET))]);
    right.push([round(tmp.x - Math.cos(tmp.h) * (tmp.halfR + WALL_OFFSET)), round(tmp.z + Math.sin(tmp.h) * (tmp.halfR + WALL_OFFSET))]);
  }

  const frac = (f: number): number => round(L * f);
  return {
    schema: TRACK_SCHEMA_ID,
    id: 'test-circuit',
    arrondissement: 0,
    name: 'Test Circuit',
    mode: 'loop',
    lengthM: round(L),
    origin: { lat: 48.8738, lon: 2.295, elevM: 35 },
    spline: {
      type: 'catmull-rom-centripetal',
      closed: true,
      points: TEST_TRACK_POINTS.map((c) => ({ p: [c.p[0], c.p[1], c.p[2]], w: [c.w[0], c.w[1]] })),
    },
    surfaces: [{ s0: frac(0.37), s1: frac(0.45), type: 'cobble' }],
    finish: { s: 0 },
    grid: { slots: 8, rowSpacingM: 7, lateralOffsetsM: [-2.6, 2.6] },
    checkpoints: [{ s: frac(0.25) }, { s: frac(0.5) }, { s: frac(0.75) }],
    pickups: [
      { kind: 'nitro', s: frac(0.1), lat: 3 },
      { kind: 'nitro', s: frac(0.28), lat: -3 },
      { kind: 'nitro', s: frac(0.47), lat: 3 },
      { kind: 'nitro', s: frac(0.66), lat: -3 },
      { kind: 'nitro', s: frac(0.85), lat: 3 },
    ],
    collision: {
      walls: [
        { pts: left, closed: true },
        { pts: right, closed: true },
      ],
      circles: [],
    },
    ai: { hints: [] },
    landmarks: [],
    environment: { weather: ['clear'], time: ['morning', 'sunset', 'night'] },
    assets: {},
    provenance: {
      generator: 'packages/shared/src/track/testTrack.ts',
      attribution: 'Hand-authored test data (no OSM data).',
    },
  };
}

function round(v: number): number {
  return Math.round(v * 100) / 100;
}
