import { Centerline, makeProjection, type ControlPointInput } from '@paname/shared';
import { dist, Projection, type Pt } from './geo';
import { RoadGraph } from './graph';
import type { OsmElement } from './overpass';
import { minOf, radii, resampleClosed, smoothClosed, smoothValues, trimSpurs } from './smooth';

/**
 * A waypoint is one of: `{ lat, lon }` (snapped to the nearest road node within 80 m), `{ streets: [A, B] }` (the node where
 * two named streets cross, nearest to `near` or to the recipe's bbox centre) or `{ street: A, near: {lat, lon} }`
 * (the node on a named street nearest to `near`). Named waypoints are far more robust than hand-typed coordinates.
 */
export interface RecipeWaypoint {
  lat?: number;
  lon?: number;
  streets?: [string, string];
  street?: string;
  near?: { lat: number; lon: number };
  note?: string;
}

export interface RecipeLandmark {
  id: string;
  model: string;
  lat: number;
  lon: number;
  /** Footprint width, depth, height in metres when no matching OSM building is found. */
  size?: [number, number, number];
  /** Rotation about Y (radians) when no matching OSM building is found. */
  rotY?: number;
  /** The model carries a bridge deck/road: it stands at the height of the nearest route sample instead of the terrain. */
  onRoute?: boolean;
  /** An add-on standing in open ground (a pyramid in a courtyard, a column on a square, a tower): no OSM building is swallowed by its slot. */
  keepBuilding?: boolean;
  /**
   * `footprint`: the model's long axis is its depth (local Z); take its centre and axis from the OSM building outline and
   * use `rotY` only to pick which end is the front.
   */
  fit?: 'footprint';
  note?: string;
}

export interface Recipe {
  id: string;
  arrondissement: number;
  names: { en: string; fr: string };
  /** Defaults to the centre of `bbox`. */
  origin?: { lat: number; lon: number };
  /** Area the street data is downloaded for; required when waypoints are named. */
  bbox?: { south: number; west: number; north: number; east: number };
  mode: 'loop' | 'p2p';
  waypoints: RecipeWaypoint[];
  landmarks?: RecipeLandmark[];
  gameplay?: { halfWidth?: [number, number]; minRadiusM?: number; sigmaM?: number };
}

export interface RoutePlan {
  proj: Projection;
  origin: { lat: number; lon: number };
  /** Smoothed centreline, 1 m spacing, closed (first point = start/finish). */
  samples: Pt[];
  half: number[];
  surface: string[];
  /** `bridge` / `tunnel` / '' per sample. */
  deck: string[];
  streets: Array<{ name: string; len: number }>;
  length: number;
  minRadius: number;
  controlPoints: ControlPointInput[];
  /** Index into `samples` of each control point (used to attach elevation). */
  controlIdx: number[];
  snapped: Array<{ note: string; offM: number }>;
}

const COBBLE = new Set(['cobblestone', 'sett', 'unhewn_cobblestone', 'paving_stones', 'paved_cobblestone']);
/** The projection origin: the recipe's, else the centre of its bbox. */
export function recipeOrigin(recipe: Recipe): { lat: number; lon: number } {
  if (recipe.origin) return recipe.origin;
  if (recipe.bbox) return { lat: (recipe.bbox.south + recipe.bbox.north) / 2, lon: (recipe.bbox.west + recipe.bbox.east) / 2 };
  throw new Error('recipe needs an origin or a bbox');
}

export const isCobble = (surface: string): boolean => COBBLE.has(surface);

/** Snaps every recipe waypoint (coordinate, street pair or street + hint) to a graph node. Throws a readable error when one cannot be found. */
export function resolveWaypoints(recipe: Recipe, graph: RoadGraph, proj: Projection): { ids: number[]; snapped: RoutePlan['snapped'] } {
  const centre: Pt = recipe.bbox ? proj.toLocal((recipe.bbox.south + recipe.bbox.north) / 2, (recipe.bbox.west + recipe.bbox.east) / 2) : [0, 0];
  const snapped: RoutePlan['snapped'] = [];
  const ids = recipe.waypoints.map((w, i) => {
    const label = w.note ?? (w.streets ? w.streets.join(' x ') : w.street ?? `waypoint ${i}`);
    const hint: Pt = w.near ? proj.toLocal(w.near.lat, w.near.lon) : w.lat !== undefined && w.lon !== undefined ? proj.toLocal(w.lat, w.lon) : centre;
    let id: number | null;
    if (w.streets) {
      id = graph.findIntersection(w.streets[0], w.streets[1], hint);
      if (id === null) throw new Error(`waypoint ${i}: streets "${w.streets[0]}" and "${w.streets[1]}" do not meet in the downloaded data`);
    } else if (w.street) {
      id = graph.nearestOnStreet(w.street, hint);
      if (id === null) throw new Error(`waypoint ${i}: street "${w.street}" not found in the downloaded data`);
    } else {
      id = graph.nearestNode(hint, 80);
      if (id === null) throw new Error(`waypoint ${i} (${label}) has no road within 80 m`);
    }
    snapped.push({ note: label, offM: dist(graph.nodes.get(id)!.p, hint) });
    return id;
  });
  return { ids, snapped };
}

/** Snaps the recipe waypoints to the road graph, routes between them, smooths the result into a drivable closed curve. */
export function planRoute(recipe: Recipe, highways: OsmElement[]): RoutePlan {
  const origin = recipeOrigin(recipe);
  const proj = new Projection(origin.lat, origin.lon);
  const graph = RoadGraph.build(highways, proj);
  const { ids, snapped } = resolveWaypoints(recipe, graph, proj);

  // route every leg (and the closing leg back to the start)
  let path: number[] = [];
  for (let i = 0; i < ids.length; i++) {
    const a = ids[i]!;
    const b = ids[(i + 1) % ids.length]!;
    const leg = a === b ? [a] : graph.route(a, b);
    if (!leg) throw new Error(`no route between waypoint ${i} and ${(i + 1) % ids.length}`);
    path = path.concat(path.length ? leg.slice(1) : leg);
  }
  if (path.length > 1 && path[0] === path[path.length - 1]) path.pop();
  path = trimSpurs(path);

  const poly: Pt[] = path.map((id) => graph.nodes.get(id)!.p);
  const wayOfVertex: number[] = path.map((id, i) => {
    const prev = path[(i + path.length - 1) % path.length]!;
    const e = graph.adj.get(prev)?.find((x) => x.to === id);
    return e ? e.way : 0;
  });

  const STEP = 1;
  const base = resampleClosed(poly, STEP);
  const half0 = base.src.map((s) => Math.min(Math.max((graph.ways[wayOfVertex[s]!]!.width / 2) * 0.9, recipe.gameplay?.halfWidth?.[0] ?? 6.5), recipe.gameplay?.halfWidth?.[1] ?? 10.5));
  const halfS = smoothValues(half0, STEP, 40);
  const maxHalf = Math.max(...halfS);
  void maxHalf;
  const wantR = recipe.gameplay?.minRadiusM ?? 9;

  // smooth until every corner is drivable (the walls sit half-width + 1.2 m out, so the inside radius must exceed that)
  let sigma = recipe.gameplay?.sigmaM ?? 8;
  let pts = smoothClosed(base.pts, STEP, sigma);
  let minR = minOf(radii(pts, STEP));
  for (let pass = 0; pass < 5 && minR < wantR; pass++) {
    sigma += 2.5;
    pts = smoothClosed(base.pts, STEP, sigma);
    minR = minOf(radii(pts, STEP));
  }

  // re-sample to exact 1 m spacing after smoothing and carry per-sample attributes across by index
  const fine = resampleClosed(pts, STEP);
  const n = fine.pts.length;
  const mapIdx = (j: number): number => Math.min(base.pts.length - 1, Math.round((j / n) * base.pts.length));
  const halfRaw = smoothValues(
    fine.pts.map((_, j) => half0[mapIdx(j)]!),
    STEP,
    40,
  );
  // narrow the corridor where the road turns tightly, so the inside barrier (half-width + 1.2 m) never crosses itself
  const R = radii(fine.pts, STEP, 3);
  const cap0 = R.map((r) => Math.max(4.8, r * 0.85 - 1.2 - 1.5));
  const spread = 12;
  const cap = cap0.map((_, j) => {
    let m = Infinity;
    for (let k = -spread; k <= spread; k++) m = Math.min(m, cap0[(((j + k) % n) + n) % n]! + Math.abs(k) * 0.12);
    return m;
  });
  const smoothed = smoothValues(halfRaw.map((h, j) => Math.min(h, cap[j]!)), STEP, 14);
  const half = smoothed.map((h, j) => Math.min(h, cap[j]!));
  const surface = fine.pts.map((_, j) => graph.ways[wayOfVertex[base.src[mapIdx(j)]!]!]!.surface);
  const deck = fine.pts.map((_, j) => graph.ways[wayOfVertex[base.src[mapIdx(j)]!]!]!.deck);

  // street names with distances, for the report
  const streets: RoutePlan['streets'] = [];
  for (let j = 0; j < n; j++) {
    const name = graph.ways[wayOfVertex[base.src[mapIdx(j)]!]!]!.name;
    const last = streets[streets.length - 1];
    if (last && last.name === name) last.len += STEP;
    else streets.push({ name, len: STEP });
  }

  const controlPoints: ControlPointInput[] = [];
  const controlIdx: number[] = [];
  for (let j = 0; j < n; ) {
    const h = Math.round(half[j]! * 100) / 100;
    controlPoints.push({ p: [Math.round(fine.pts[j]![0] * 100) / 100, 0, Math.round(fine.pts[j]![1] * 100) / 100], w: [h, h] });
    controlIdx.push(j);
    j += R[j]! < 15 ? 2 : R[j]! < 30 ? 4 : 10; // denser where the road bends so the spline follows the smoothed line closely
  }

  // Measure the REAL spline (what the game and the validator use) and narrow the corridor wherever it is tighter than
  // the smoothed polyline suggested, then repeat: the planner and the validator then agree by construction.
  const probe = makeProjection();
  for (let iter = 0; iter < 4; iter++) {
    const cl = new Centerline(controlPoints, true, 1);
    const capAt = new Float64Array(cl.count);
    for (let i = 0; i < cl.count; i++) {
      const r = Math.abs(cl.curv[i]!) > 1e-6 ? 1 / Math.abs(cl.curv[i]!) : 1e6;
      capAt[i] = Math.max(4.8, r * 0.9 - 1.2 - 1.6);
    }
    let hint = 0;
    let changed = false;
    for (const cp of controlPoints) {
      cl.project(cp.p[0], cp.p[2], hint, probe);
      hint = probe.index;
      let m = Infinity;
      for (let k = -10; k <= 10; k++) m = Math.min(m, capAt[(((probe.index + k) % cl.count) + cl.count) % cl.count]!);
      if (cp.w[0] > m + 0.005) {
        const w = Math.round(m * 100) / 100;
        (cp as { w: readonly [number, number] }).w = [w, w];
        changed = true;
      }
    }
    if (!changed) break;
  }

  return { proj, origin, samples: fine.pts, half, surface, deck, streets, length: n * STEP, minRadius: minOf(radii(fine.pts, STEP)), controlPoints, controlIdx, snapped };
}
