/**
 * Builds a race route through the real streets of a baked Paris world: a directed graph of the IGN road segments (one-way streets respected,
 * bridges included, paths, stairs, tunnels and the ring road left out), a shortest path between landmark waypoints with a penalty for sharp
 * turns, smoothed and resampled into the game's track format. The route is a loop; the existing race, rivals, police, pedestrians, weapons
 * and shouts all run on it unchanged, while the car drives on the world's own ground and is stopped by its real buildings.
 *
 *   npx tsx tools/world/route.ts --world paris --route gp        (writes data/world/paris-gp/track.json)
 *
 * `npm run assets:sync` serves it as the hidden track `world-paris-gp`.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FreeGround, HeightField, TRACK_SCHEMA_ID, WorldManifestSchema, decodeChunk, parseTrack } from '@paname/shared';
import { DATA, ROOT, proj } from '../city/config';
import type { Feature } from '../city/wfs';

type Pt = [number, number];

interface RouteDef {
  id: string;
  names: { en: string; fr: string };
  /** Waypoints in driving order; the first is the start/finish line. The route closes back to the first. */
  via: Array<[string, number, number]>;
}

const ROUTES: Record<string, RouteDef> = {
  gp: {
    id: 'paris-gp',
    names: { en: 'Paris Grand Tour', fr: 'Grand Tour de Paris' },
    via: [
      ['Champs-Élysées', 48.8693, 2.3098],
      ['Concorde', 48.8656, 2.3212],
      ['Rue de Rivoli', 48.8627, 2.3358],
      ['Pont Royal', 48.859, 2.3274],
      ['Invalides', 48.8566, 2.3126],
      ['Pont d’Iéna', 48.8601, 2.2932],
      ['Trocadéro', 48.8636, 2.2877],
      ['Étoile', 48.8738, 2.295],
    ],
  },
  seine: {
    id: 'paris-seine',
    names: { en: 'Seine Loop', fr: 'Boucle de la Seine' },
    via: [
      ['Pont Neuf', 48.8575, 2.3413],
      ['Rue de Rivoli', 48.8584, 2.3475],
      ['Pont d’Arcole', 48.8553, 2.35],
      ['Notre-Dame', 48.8535, 2.3487],
      ['Pont Saint-Michel', 48.8535, 2.3436],
    ],
  },
};

const args = process.argv.slice(2);
const opt = (n: string, d: string): string => (args.includes(n) ? args[args.indexOf(n) + 1]! : d);
const worldName = opt('--world', 'paris');
const def = ROUTES[opt('--route', 'gp')];
if (!def) throw new Error(`unknown route; known: ${Object.keys(ROUTES).join(', ')}`);

// ---- the baked world: the height of the ground (bridge decks included) under every point of the route
const worldDir = join(ROOT, 'data/world', worldName);
const manifest = WorldManifestSchema.parse(JSON.parse(readFileSync(join(worldDir, 'world.manifest.json'), 'utf8')));
const { file: terrainFile, ...terrainMeta } = manifest.terrain!;
const tb = readFileSync(join(worldDir, terrainFile));
const ground = new FreeGround(HeightField.decode(terrainMeta, tb.buffer.slice(tb.byteOffset, tb.byteOffset + tb.byteLength)));
for (const c of manifest.chunks) {
  const b = readFileSync(join(worldDir, c.file));
  const col = decodeChunk(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)).collision;
  if (col) ground.addChunk(`${c.x}_${c.z}`, c.x, c.z, col);
}
const worldTrack = JSON.parse(readFileSync(join(worldDir, 'track.json'), 'utf8')) as { origin: { lat: number; lon: number; elevM: number }; landmarks: unknown[]; provenance: { attribution: string } };

// ---- the street graph
const DRIVABLE = new Set(['Route à 1 chaussée', 'Route à 2 chaussées', 'Rond-point', 'Bretelle']);
const IMPORTANCE_COST: Record<string, number> = { '1': 0.55, '2': 0.65, '3': 0.8, '4': 1, '5': 1.35, '6': 1.9 };

interface Edge {
  a: number;
  b: number;
  pts: Pt[];
  len: number;
  width: number;
  cost: number;
}
const nodeId = new Map<string, number>();
const nodeXY: Pt[] = [];
const edges: Edge[] = [];
const twin: number[] = [];
const outOf: number[][] = [];
/** Street pieces the route may not use (a road that runs through a building, an arcade, a gate): found by testing the route against the baked walls. */
const blocked = new Set<number>();
const nodeOf = (lon: number, lat: number): number => {
  const k = `${lon},${lat}`;
  let n = nodeId.get(k);
  if (n === undefined) {
    n = nodeXY.length;
    nodeId.set(k, n);
    nodeXY.push(proj.toLocal(lat, lon) as Pt);
    outOf.push([]);
  }
  return n;
};
const seen = new Set<string>();
const dir = join(DATA, 'raw/troncon_de_route');
for (const f of readdirSync(dir)) {
  for (const feat of JSON.parse(readFileSync(join(dir, f), 'utf8')) as Feature[]) {
    if (seen.has(feat.id)) continue;
    seen.add(feat.id);
    const p = feat.props;
    if (!DRIVABLE.has(String(p['nature'])) || !['0', '1'].includes(String(p['position_par_rapport_au_sol']))) continue;
    const lines = feat.type === 'MultiLineString' ? (feat.coords as number[][][]) : feat.type === 'LineString' ? [feat.coords as number[][]] : [];
    const sens = String(p['sens_de_circulation']);
    const width = Number(p['largeur_de_chaussee']) > 2 ? Number(p['largeur_de_chaussee']) : Number(p['nombre_de_voies']) > 0 ? Number(p['nombre_de_voies']) * 3.3 : 6;
    const wcost = width >= 12 ? 0.8 : width >= 8 ? 0.95 : 1.15;
    for (const line of lines) {
      if (line.length < 2) continue;
      const pts = line.map((c) => proj.toLocal(c[1]!, c[0]!) as Pt);
      let len = 0;
      for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]);
      if (len < 0.5) continue;
      const a = nodeOf(line[0]![0]!, line[0]![1]!);
      const b = nodeOf(line[line.length - 1]![0]!, line[line.length - 1]![1]!);
      if (a === b) continue;
      const cost = len * (IMPORTANCE_COST[String(p['importance'])] ?? 1.2) * wcost;
      const fwd = sens !== 'Sens inverse' ? edges.length : -1;
      if (fwd >= 0) {
        outOf[a]!.push(edges.length);
        twin[edges.length] = -1;
        edges.push({ a, b, pts, len, width, cost });
      }
      if (sens !== 'Sens direct') {
        outOf[b]!.push(edges.length);
        twin[edges.length] = fwd;
        if (fwd >= 0) twin[fwd] = edges.length;
        edges.push({ a: b, b: a, pts: [...pts].reverse(), len, width, cost });
      }
    }
  }
}
const inCount = new Int32Array(nodeXY.length);
for (const e of edges) inCount[e.b]!++;
console.log(`street graph: ${nodeXY.length} junctions, ${edges.length} directed street pieces`);

const unit = (a: Pt, b: Pt): Pt => {
  const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [(b[0] - a[0]) / d, (b[1] - a[1]) / d];
};
const lastDir = (e: Edge): Pt => unit(e.pts[e.pts.length - 2]!, e.pts[e.pts.length - 1]!);
const firstDir = (e: Edge): Pt => unit(e.pts[0]!, e.pts[1]!);
/** The cost of going from one street piece onto the next: sharp turns cost metres, a U-turn is not allowed. */
const turnCost = (e1: Edge, e2: Edge): number => {
  if (e2.b === e1.a && e2.a === e1.b) return Infinity;
  const d1 = lastDir(e1);
  const d2 = firstDir(e2);
  const ang = Math.acos(Math.max(-1, Math.min(1, d1[0] * d2[0] + d1[1] * d2[1])));
  return ang > 2.1 ? 140 : ang > 1.3 ? 45 : ang > 0.7 ? 12 : 0;
};

/** Junctions of the biggest strongly connected part of the street graph (every one can reach every other), without the blocked pieces. */
let inMain: Uint8Array = new Uint8Array(0);
function findMain(): void {
  const n = nodeXY.length;
  const index = new Int32Array(n).fill(-1);
  const low = new Int32Array(n);
  const comp = new Int32Array(n).fill(-1);
  const onStack = new Uint8Array(n);
  const stack: number[] = [];
  let counter = 0;
  let comps = 0;
  const sizes: number[] = [];
  for (let root = 0; root < n; root++) {
    if (index[root] !== -1) continue;
    const work: Array<[number, number]> = [[root, 0]];
    index[root] = low[root] = counter++;
    stack.push(root);
    onStack[root] = 1;
    while (work.length > 0) {
      const top = work[work.length - 1]!;
      const v = top[0];
      const outs = outOf[v]!;
      if (top[1] < outs.length) {
        const e = outs[top[1]++]!;
        if (blocked.has(e)) continue;
        const w = edges[e]!.b;
        if (index[w] === -1) {
          index[w] = low[w] = counter++;
          stack.push(w);
          onStack[w] = 1;
          work.push([w, 0]);
        } else if (onStack[w]) low[v] = Math.min(low[v]!, index[w]!);
      } else {
        work.pop();
        if (work.length > 0) low[work[work.length - 1]![0]] = Math.min(low[work[work.length - 1]![0]]!, low[v]!);
        if (low[v] === index[v]) {
          let size = 0;
          for (;;) {
            const w = stack.pop()!;
            onStack[w] = 0;
            comp[w] = comps;
            size++;
            if (w === v) break;
          }
          sizes.push(size);
          comps++;
        }
      }
    }
  }
  let best = 0;
  sizes.forEach((sz, c) => {
    if (sz > sizes[best]!) best = c;
  });
  inMain = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (comp[i] === best) inMain[i] = 1;
}

const nearestNode = (x: number, z: number): number => {
  let best = -1;
  let bd = Infinity;
  for (let i = 0; i < nodeXY.length; i++) {
    if (!inMain[i]) continue;
    const d = Math.hypot(nodeXY[i]![0] - x, nodeXY[i]![1] - z);
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  return best;
};

/** Cheapest chain of street pieces from `from` to `to`; `prev` is the piece the previous leg arrived on (so the legs join without a U-turn). */
function shortest(from: number, to: number, prev: number | null): number[] | null {
  const dist = new Float64Array(edges.length).fill(Infinity);
  const via = new Int32Array(edges.length).fill(-1);
  const heap: Array<[number, number]> = []; // [cost, edge]
  const push = (c: number, e: number): void => {
    heap.push([c, e]);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p]![0] <= heap[i]![0]) break;
      [heap[p], heap[i]] = [heap[i]!, heap[p]!];
      i = p;
    }
  };
  const pop = (): [number, number] => {
    const top = heap[0]!;
    const last = heap.pop()!;
    if (heap.length > 0) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < heap.length && heap[l]![0] < heap[m]![0]) m = l;
        if (r < heap.length && heap[r]![0] < heap[m]![0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i]!, heap[m]!];
        i = m;
      }
    }
    return top;
  };
  for (const e of outOf[from]!) {
    if (blocked.has(e) || !inMain[edges[e]!.b]) continue;
    const c = edges[e]!.cost + (prev !== null ? turnCost(edges[prev]!, edges[e]!) : 0);
    if (c < dist[e]!) {
      dist[e] = c;
      push(c, e);
    }
  }
  while (heap.length > 0) {
    const [c, e] = pop();
    if (c > dist[e]!) continue;
    const cur = edges[e]!;
    if (cur.b === to) {
      const chain: number[] = [];
      for (let k = e; k >= 0; k = via[k]!) chain.push(k);
      return chain.reverse();
    }
    for (const n of outOf[cur.b]!) {
      if (blocked.has(n) || !inMain[edges[n]!.b]) continue;
      const t = turnCost(cur, edges[n]!);
      if (!Number.isFinite(t)) continue;
      const nc = c + edges[n]!.cost + t;
      if (nc < dist[n]!) {
        dist[n] = nc;
        via[n] = e;
        push(nc, n);
      }
    }
  }
  return null;
}

// ---- the route: through every waypoint in turn and back to the first
let stops: number[] = [];

/** Plans the route over the street pieces that are not blocked: the chain of pieces and the smoothed line along it. */
function plan(): { chain: number[]; pts: Array<{ p: Pt; w: number }> } {
  findMain();
  stops = def.via.map(([, lat, lon]) => {
    const [x, z] = proj.toLocal(lat, lon);
    return nearestNode(x, z);
  });
  let chain: number[] = [];
  for (let i = 0; i < stops.length; i++) {
    const from = stops[i]!;
    const j = (i + 1) % stops.length;
    if (from === stops[j]) continue;
    const prev = chain.length > 0 ? chain[chain.length - 1]! : null;
    const leg = shortest(from, stops[j]!, prev) ?? shortest(from, stops[j]!, null); // a dead end at the waypoint: allow the turn back
    if (!leg) throw new Error(`no way from ${def.via[i]![0]} to ${def.via[j]![0]}`);
    chain = chain.concat(leg);
  }
  console.log(`  ${chain.length} pieces before loop erasing`);
  // erase short loops only: a U-turn at a waypoint or a lap round one block. A route that crosses itself at a junction (a figure of eight) is fine
  {
    const out: number[] = [];
    const at = new Map<number, number>();
    const lenOf = (list: number[]): number => list.reduce((t, e) => t + edges[e]!.len, 0);
    for (const e of chain) {
      const a = edges[e]!.a;
      const k = at.get(a);
      if (k !== undefined && lenOf(out.slice(k)) < 160) {
        for (const dropped of out.splice(k)) at.delete(edges[dropped]!.a);
      }
      at.set(a, out.length);
      out.push(e);
    }
    chain = out;
  }
  // the loop must close on a piece that leads back to where it began
  if (edges[chain[chain.length - 1]!]!.b !== edges[chain[0]!]!.a) console.warn('warning: the route does not close exactly; the last piece is joined to the first by a straight line');

  // ---- polyline with the width of the street under each point
  let poly: Array<{ p: Pt; w: number }> = [];
  for (const e of chain) {
    const ed = edges[e]!;
    ed.pts.forEach((p, i) => {
      if (i === 0 && poly.length > 0) return;
      poly.push({ p, w: ed.width });
    });
  }
  // resample every 8 m
  const STEP = 8;
  const resampled: Array<{ p: Pt; w: number }> = [];
  {
    let carry = 0;
    resampled.push(poly[0]!);
    for (let i = 1; i < poly.length; i++) {
      const a = poly[i - 1]!;
      const b = poly[i]!;
      const len = Math.hypot(b.p[0] - a.p[0], b.p[1] - a.p[1]);
      let d = STEP - carry;
      while (d <= len) {
        const t = d / len;
        resampled.push({ p: [a.p[0] + (b.p[0] - a.p[0]) * t, a.p[1] + (b.p[1] - a.p[1]) * t], w: a.w + (b.w - a.w) * t });
        d += STEP;
      }
      carry = len - (d - STEP);
    }
  }
  poly = resampled;
  // one pass of corner cutting (closed): rounds the sharp turns at junctions a little so the line is drivable
  const smooth: typeof poly = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    smooth.push({ p: [a.p[0] * 0.75 + b.p[0] * 0.25, a.p[1] * 0.75 + b.p[1] * 0.25], w: a.w });
    smooth.push({ p: [a.p[0] * 0.25 + b.p[0] * 0.75, a.p[1] * 0.25 + b.p[1] * 0.75], w: b.w });
  }
  // thin out again so the points are about 6 m apart
  const pts: typeof poly = [];
  for (const q of smooth) if (pts.length === 0 || Math.hypot(q.p[0] - pts[pts.length - 1]!.p[0], q.p[1] - pts[pts.length - 1]!.p[1]) >= 5) pts.push(q);


  return { chain, pts };
}

// ---- test the planned route against the baked walls, block the street pieces that run through buildings, plan again
const probe = { nx: 0, nz: 0, depth: 0 };
const CLEAR = 1.25; // a car and a little room: the body circles are 0.78 m and the front and rear ones are 0.9 m along
const blockedHere = (x: number, z: number): boolean => ground.queryCircle(x, z, CLEAR, probe);
let planned = plan();
for (let round = 1; round <= 80; round++) {
  const bad = new Set<number>();
  for (const e of planned.chain) {
    const ed = edges[e]!;
    for (let i = 0; i + 1 < ed.pts.length && !bad.has(e); i++) {
      const [ax, az] = ed.pts[i]!;
      const [bx, bz] = ed.pts[i + 1]!;
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 2.5));
      for (let k = 0; k <= n; k++) {
        if (blockedHere(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n)) {
          bad.add(e);
          break;
        }
      }
    }
  }
  // the smoothed line too: a corner cut through a building's corner is blocked at the piece it belongs to
  for (const q of planned.pts) {
    if (!blockedHere(q.p[0], q.p[1])) continue;
    let best = -1;
    let bd = Infinity;
    for (const e of planned.chain) {
      for (const pp of edges[e]!.pts) {
        const d = Math.hypot(pp[0] - q.p[0], pp[1] - q.p[1]);
        if (d < bd) {
          bd = d;
          best = e;
        }
      }
    }
    if (best >= 0) bad.add(best);
  }
  if (bad.size === 0) {
    console.log(`  clear of every wall after ${round - 1} re-plans (${blocked.size} street pieces blocked)`);
    break;
  }
  if (round % 5 === 1 || round < 4) console.log(`  round ${round}: ${bad.size} pieces touch a wall (${blocked.size} blocked so far)` + [...bad].slice(0, 3).map((e) => { const m = edges[e]!.pts[Math.floor(edges[e]!.pts.length / 2)]!; return ` [${m[0].toFixed(0)},${m[1].toFixed(0)} w${edges[e]!.width} len${edges[e]!.len.toFixed(0)}]`; }).join(''));
  for (const e of bad) {
    blocked.add(e);
    if (twin[e]! >= 0) blocked.add(twin[e]!);
  }
  planned = plan();
  if (round === 80) console.warn(`warning: still ${bad.size} pieces touching walls after 80 re-plans`);
}
const { chain, pts } = planned;
void chain;

// start the lap at the first waypoint
const [sx, sz] = proj.toLocal(def.via[0]![1], def.via[0]![2]);
let startAt = 0;
let bestD = Infinity;
pts.forEach((q, i) => {
  const d = Math.hypot(q.p[0] - sx, q.p[1] - sz);
  if (d < bestD) {
    bestD = d;
    startAt = i;
  }
});
const ordered = [...pts.slice(startAt), ...pts.slice(0, startAt)];
let length = 0;
for (let i = 0; i < ordered.length; i++) {
  const a = ordered[i]!.p;
  const b = ordered[(i + 1) % ordered.length]!.p;
  length += Math.hypot(b[0] - a[0], b[1] - a[1]);
}

const half = (w: number): number => Math.max(3.4, Math.min(9, w / 2 + 0.8));
const splinePoints = ordered.map((q) => ({
  p: [Math.round(q.p[0] * 100) / 100, Math.round((ground.heightAt(q.p[0], q.p[1]) + 0.02) * 100) / 100, Math.round(q.p[1] * 100) / 100] as [number, number, number],
  w: [Math.round(half(q.w) * 10) / 10, Math.round(half(q.w) * 10) / 10] as [number, number],
}));
const nCheck = Math.max(3, Math.round(length / 1800));
const checkpoints = Array.from({ length: nCheck }, (_, i) => ({ s: Math.round(((i + 1) * length) / (nCheck + 1)) }));
const pickups = Array.from({ length: Math.floor(length / 450) }, (_, i) => ({ kind: 'nitro' as const, s: Math.round(300 + i * 450), lat: i % 2 === 0 ? -2.2 : 2.2 }));

const out = {
  schema: TRACK_SCHEMA_ID,
  id: `world-${def.id}`,
  arrondissement: 0,
  name: def.names.en,
  names: def.names,
  mode: 'loop' as const,
  lengthM: Math.round(length),
  origin: worldTrack.origin,
  spline: { type: 'catmull-rom-centripetal' as const, closed: true, points: splinePoints },
  surfaces: [],
  finish: { s: 0 },
  grid: { slots: 8, rowSpacingM: 8, lateralOffsetsM: [-3, 3] },
  checkpoints,
  pickups,
  collision: { walls: [], circles: [] }, // the world's own walls (its buildings) stop the cars
  ai: { hints: [] },
  landmarks: worldTrack.landmarks,
  environment: { weather: ['clear' as const], time: ['morning' as const, 'sunset' as const, 'night' as const] },
  assets: { world: `../world-${worldName}/world.manifest.json` },
  provenance: { generator: 'tools/world/route.ts', attribution: worldTrack.provenance.attribution, route: def.via.map((v) => v[0]).join(' > ') },
};
parseTrack(out); // the schema check
const dest = join(ROOT, 'data/world', def.id);
mkdirSync(dest, { recursive: true });
writeFileSync(join(dest, 'track.json'), JSON.stringify(out));
console.log(`${def.id}: ${(length / 1000).toFixed(1)} km, ${splinePoints.length} points, ${checkpoints.length} checkpoints, ${pickups.length} nitro pickups -> ${existsSync(dest) ? dest : ''}`);
