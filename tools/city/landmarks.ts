/**
 * Hero landmarks inside the city model. BD TOPO only knows footprints and heights, so the Eiffel Tower is four stacked boxes and the
 * Arc de Triomphe a plain block; here those boxes are dropped and the game's Blender models (assets/generated/landmarks) are placed
 * instead, with the same recipe values the district bake uses (tools/recipes). Positions go into manifest.json.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, TILE, proj } from './config';
import { polygonsOf, type Ground } from './mesh';
import type { Feature } from './wfs';

export interface LandmarkSpec {
  id: string;
  model: string;
  lat: number;
  lon: number;
  rotY: number;
  /** Centre and orient on the BD TOPO outline that contains the point. */
  fit?: 'footprint';
  keepBuilding?: boolean;
  /** Extra buildings to drop besides the ones containing the point. */
  suppress?: { within?: number; natures?: string[] };
  /** Stand on the nearest bridge deck instead of the ground. */
  onBridge?: boolean;
}

export interface PlacedLandmark {
  id: string;
  model: string;
  /** City frame: x east, y world height (altitude minus BASE_M), z south. */
  pos: [number, number, number];
  rotY: number;
  suppressed: string[];
}

export const loadLandmarkSpecs = (): LandmarkSpec[] => JSON.parse(readFileSync(join(ROOT, 'tools/city/landmarks.json'), 'utf8')) as LandmarkSpec[];

type P2 = [number, number];

function inside(x: number, z: number, ring: P2[]): boolean {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i]!;
    const [xj, zj] = ring[j]!;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}

const centroid = (r: P2[]): P2 => [r.reduce((s, p) => s + p[0], 0) / r.length, r.reduce((s, p) => s + p[1], 0) / r.length];
const areaOf = (r: P2[]): number => Math.abs(r.reduce((s, p, i) => s + (r[(i + 1) % r.length]![0] - p[0]) * (r[(i + 1) % r.length]![1] + p[1]), 0)) / 2;

/** Smallest rectangle round a ring: centre and the angle of its long side (from +x towards +z). */
function orientedBox(r: P2[]): { cx: number; cz: number; alpha: number } {
  let best = { area: Infinity, cx: 0, cz: 0, alpha: 0 };
  for (let deg = 0; deg < 180; deg++) {
    const a = (deg * Math.PI) / 180;
    const c = Math.cos(a);
    const s = Math.sin(a);
    let u0 = Infinity;
    let u1 = -Infinity;
    let v0 = Infinity;
    let v1 = -Infinity;
    for (const p of r) {
      const u = p[0] * c + p[1] * s;
      const v = -p[0] * s + p[1] * c;
      u0 = Math.min(u0, u);
      u1 = Math.max(u1, u);
      v0 = Math.min(v0, v);
      v1 = Math.max(v1, v);
    }
    const area = (u1 - u0) * (v1 - v0);
    if (area < best.area) {
      const um = (u0 + u1) / 2;
      const vm = (v0 + v1) / 2;
      best = { area, cx: um * c - vm * s, cz: um * s + vm * c, alpha: u1 - u0 >= v1 - v0 ? a : a + Math.PI / 2 };
    }
  }
  return best;
}

const turn = (v: number): number => Math.atan2(Math.sin(v), Math.cos(v));

export function placeLandmarks(specs: LandmarkSpec[], buildings: Feature[], bridges: Feature[], ground: Ground): PlacedLandmark[] {
  return specs.map((spec) => {
    let [x, z] = proj.toLocal(spec.lat, spec.lon) as P2;
    let rotY = spec.rotY;
    const containing: Array<{ f: Feature; ring: P2[] }> = [];
    const suppressed = new Set<string>();
    for (const f of buildings) {
      for (const poly of polygonsOf(f)) {
        const outer = poly[0] as P2[] | undefined;
        if (!outer || outer.length < 3) continue;
        const [cx, cz] = centroid(outer);
        if (Math.hypot(cx - x, cz - z) > 400) continue;
        if (inside(x, z, outer)) containing.push({ f, ring: outer });
        const within = spec.suppress?.within;
        if (within !== undefined && Math.hypot(cx - x, cz - z) <= within && spec.suppress?.natures?.includes(String(f.props['nature']))) suppressed.add(f.id);
      }
    }
    if (!spec.keepBuilding) for (const c of containing) suppressed.add(c.f.id);
    if (spec.fit === 'footprint' && containing.length > 0) {
      const main = containing.reduce((a, b) => (areaOf(b.ring) > areaOf(a.ring) ? b : a));
      const box = orientedBox(main.ring);
      x = box.cx;
      z = box.cz;
      // the model's long axis is its local z: pick the half turn closest to the recipe's front
      const a = Math.PI / 2 - box.alpha;
      rotY = Math.abs(turn(a - spec.rotY)) <= Math.abs(turn(a + Math.PI - spec.rotY)) ? turn(a) : turn(a + Math.PI);
    }
    let y = ground.at(x, z);
    if (spec.onBridge) {
      let bestD = Infinity;
      for (const f of bridges) {
        const lines = f.type === 'MultiLineString' ? (f.coords as number[][][]) : f.type === 'LineString' ? [f.coords as number[][]] : [];
        for (const line of lines) {
          const pts = line.map((c) => proj.toLocal(c[1]!, c[0]!) as P2);
          if (pts.length < 2) continue;
          const total = pts.reduce((s, p, i) => (i === 0 ? 0 : s + Math.hypot(p[0] - pts[i - 1]![0], p[1] - pts[i - 1]![1])), 0);
          const yA = ground.at(pts[0]![0], pts[0]![1]);
          const yB = ground.at(pts[pts.length - 1]![0], pts[pts.length - 1]![1]);
          let run = 0;
          for (let i = 0; i + 1 < pts.length; i++) {
            const p = pts[i]!;
            const q = pts[i + 1]!;
            const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
            if (len < 0.05) continue;
            const t = Math.max(0, Math.min(1, ((x - p[0]) * (q[0] - p[0]) + (z - p[1]) * (q[1] - p[1])) / (len * len)));
            const d = Math.hypot(p[0] + (q[0] - p[0]) * t - x, p[1] + (q[1] - p[1]) * t - z);
            if (d < bestD) {
              bestD = d;
              y = yA + ((yB - yA) * (run + len * t)) / Math.max(total, 1) + 0.4;
            }
            run += len;
          }
        }
      }
    }
    return { id: spec.id, model: spec.model, pos: [Math.round(x * 100) / 100, Math.round(y * 100) / 100, Math.round(z * 100) / 100], rotY: Math.round(rotY * 1000) / 1000, suppressed: [...suppressed] };
  });
}

/** The model tile a point falls in. */
export const tileOfPoint = (x: number, z: number): [number, number] => [Math.floor(x / TILE), Math.floor(z / TILE)];
