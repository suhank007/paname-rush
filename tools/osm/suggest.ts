/**
 * Route suggester. Searches the cached street network of one area (tools/recipes/areas.json) for closed loops of
 * about 1.3-2.2 km that stay on real, named streets, avoid hairpins and pass close to the area's anchor, and writes the
 * best ones as draft recipes. Deterministic (seeded), so a re-run gives the same drafts.
 *
 *   npx tsx tools/osm/fetch-areas.ts 9           # download once
 *   npx tsx tools/osm/suggest.ts 9               # print the three best loops and write tools/recipes/drafts/09-*.json
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { dist, Projection, type Pt } from './geo';
import { RoadGraph } from './graph';
import { fetchCached, HIGHWAY_QUERY, type BBox } from './overpass';
import type { Recipe } from './route';
import { trimSpurs } from './smooth';

interface Area {
  arrondissement: number;
  id: string;
  names: { en: string; fr: string };
  anchor: { lat: number; lon: number; radiusM: number };
  bbox: BBox;
}

const key = process.argv[2] ?? '';
const num = Number(key.replace(/\D.*$/, ''));
const iterations = Number(process.argv[3] ?? 6000);
const areas = JSON.parse(readFileSync(resolve('tools/recipes/areas.json'), 'utf8')) as Area[];
const area = areas.find((a) => a.id === key || a.id.startsWith(`${key}-`)) ?? areas.find((a) => a.arrondissement === num);
if (!area) {
  console.error(`no area for arrondissement ${num}`);
  process.exit(2);
}

const data = await fetchCached(resolve('data/raw/areas', area.id), 'highways', HIGHWAY_QUERY(area.bbox), true);
const origin = { lat: (area.bbox.south + area.bbox.north) / 2, lon: (area.bbox.west + area.bbox.east) / 2 };
const proj = new Projection(origin.lat, origin.lon);
const graph = RoadGraph.build(data.elements, proj);
const anchor: Pt = proj.toLocal(area.anchor.lat, area.anchor.lon);

// keep the largest connected component only
const comp = new Map<number, number>();
let best = { id: -1, size: 0 };
for (const id of [...graph.nodes.keys()].sort((a, b) => a - b)) {
  if (comp.has(id) || !graph.adj.has(id)) continue;
  const stack = [id];
  comp.set(id, id);
  let size = 0;
  while (stack.length) {
    const c = stack.pop()!;
    size++;
    for (const e of graph.adj.get(c) ?? []) {
      if (comp.has(e.to)) continue;
      comp.set(e.to, id);
      stack.push(e.to);
    }
  }
  if (size > best.size) best = { id, size };
}
const inMain = (id: number): boolean => comp.get(id) === best.id;
const junctions = [...graph.nodes.values()].filter((n) => inMain(n.id) && (graph.adj.get(n.id)?.length ?? 0) >= 3).sort((a, b) => a.id - b.id);

// seeded PRNG (mulberry32)
let seed = 0x9e3779b1 ^ (num * 7919);
const rnd = (): number => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const edgeKey = (a: number, b: number): string => (a < b ? `${a}-${b}` : `${b}-${a}`);
const nearestJunction = (p: Pt, maxD: number): number | null => {
  let pick: number | null = null;
  let bd = maxD;
  for (const n of junctions) {
    const d = dist(n.p, p);
    if (d < bd) {
      bd = d;
      pick = n.id;
    }
  }
  return pick;
};

const CLASS_BONUS: Record<string, number> = { primary: 1, trunk: 1, secondary: 0.9, tertiary: 0.7, unclassified: 0.35, residential: 0.3, primary_link: 0.5, secondary_link: 0.5, tertiary_link: 0.5, living_street: 0 };

interface Candidate {
  path: number[];
  length: number;
  corners: Array<{ at: number; angle: number }>;
  anchorD: number;
  score: number;
}

function resample(poly: Pt[], step: number): Pt[] {
  const out: Pt[] = [poly[0]!];
  let carry = 0;
  for (let i = 0; i + 1 < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[i + 1]!;
    const len = dist(a, b);
    let t = step - carry;
    while (t <= len) {
      out.push([a[0] + ((b[0] - a[0]) * t) / len, a[1] + ((b[1] - a[1]) * t) / len]);
      t += step;
    }
    carry = len - (t - step);
  }
  return out;
}

function evaluate(path: number[]): Candidate | null {
  const n = path.length;
  const seen = new Set<string>();
  let length = 0;
  let quality = 0;
  const poly: Pt[] = path.map((id) => graph.nodes.get(id)!.p);
  for (let i = 0; i < n; i++) {
    const a = path[i]!;
    const b = path[(i + 1) % n]!;
    const k = edgeKey(a, b);
    if (seen.has(k)) return null;
    seen.add(k);
    const e = graph.adj.get(a)?.find((x) => x.to === b);
    if (!e) return null;
    length += e.len;
    const w = graph.ways[e.way]!;
    if (w.deck === 'tunnel') return null; // the road is underground: nothing to see and the terrain would hide it
    quality += e.len * (CLASS_BONUS[w.highway] ?? 0.2) * (w.name === w.highway ? 0.5 : 1);
  }
  if (length < 1300 || length > 2300) return null;
  const closed = [...poly, poly[0]!];
  const pts = resample(closed, 4);
  pts.pop();
  const m = pts.length;
  const W = 6; // +-24 m window
  const turn: number[] = [];
  for (let i = 0; i < m; i++) {
    const p = pts[i]!;
    const a = pts[(i - W + m) % m]!;
    const b = pts[(i + W) % m]!;
    const h1 = Math.atan2(p[0] - a[0], p[1] - a[1]);
    const h2 = Math.atan2(b[0] - p[0], b[1] - p[1]);
    let d = h2 - h1;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    turn.push((d * 180) / Math.PI);
  }
  const corners: Candidate['corners'] = [];
  for (let i = 0; i < m; ) {
    if (Math.abs(turn[i]!) <= 55) {
      i++;
      continue;
    }
    let j = i;
    let bi = i;
    while (j < m && Math.abs(turn[j % m]!) > 55) {
      if (Math.abs(turn[j % m]!) > Math.abs(turn[bi % m]!)) bi = j;
      j++;
    }
    corners.push({ at: bi % m, angle: Math.abs(turn[bi % m]!) });
    i = j + 6;
  }
  let anchorD = Infinity;
  for (const p of pts) anchorD = Math.min(anchorD, dist(p, anchor));
  const q = quality / length;
  const hard = corners.filter((c) => c.angle > 100).length;
  const hairpin = corners.filter((c) => c.angle > 140).length;
  const anchorScore = anchorD < 25 ? -2 : anchorD <= area!.anchor.radiusM ? 5 : 5 - (anchorD - area!.anchor.radiusM) / 40;
  const score = q * 5 - corners.length * 0.9 - hard * 0.8 - hairpin * 6 + anchorScore - Math.abs(length - 1650) / 450 - Math.max(0, length - 2000) / 220;
  return { path, length, corners, anchorD, score };
}

const found: Candidate[] = [];
for (let it = 0; it < iterations; it++) {
  const cAng = rnd() * Math.PI * 2;
  const centre: Pt = [anchor[0] + Math.cos(cAng) * rnd() * 220, anchor[1] + Math.sin(cAng) * rnd() * 220];
  const k = 3 + Math.floor(rnd() * 3);
  const rho = 200 + rnd() * 190;
  const a0 = rnd() * Math.PI * 2;
  const vias: number[] = [];
  for (let i = 0; i < k; i++) {
    const ang = a0 + ((i + (rnd() - 0.5) * 0.35) * Math.PI * 2) / k;
    const jn = nearestJunction([centre[0] + Math.cos(ang) * rho, centre[1] + Math.sin(ang) * rho], 80);
    if (jn === null || vias.includes(jn)) continue;
    vias.push(jn);
  }
  if (vias.length < 3) continue;
  const used = new Set<string>();
  let path: number[] = [];
  let ok = true;
  for (let i = 0; i < vias.length && ok; i++) {
    const a = vias[i]!;
    const b = vias[(i + 1) % vias.length]!;
    const leg = graph.route(a, b, (x, y) => (used.has(edgeKey(x, y)) ? 900 : 0));
    if (!leg) {
      ok = false;
      break;
    }
    for (let j = 0; j + 1 < leg.length; j++) used.add(edgeKey(leg[j]!, leg[j + 1]!));
    path = path.concat(path.length ? leg.slice(1) : leg);
  }
  if (!ok) continue;
  if (path.length > 1 && path[0] === path[path.length - 1]) path.pop();
  path = trimSpurs(path);
  const cand = evaluate(path);
  if (cand) found.push(cand);
}
found.sort((a, b) => b.score - a.score);

// pick the three best that share little road
const picks: Candidate[] = [];
for (const c of found) {
  const edges = new Set(c.path.map((id, i) => edgeKey(id, c.path[(i + 1) % c.path.length]!)));
  const similar = picks.some((p) => {
    let shared = 0;
    p.path.forEach((id, i) => edges.has(edgeKey(id, p.path[(i + 1) % p.path.length]!)) && shared++);
    return shared > p.path.length * 0.5;
  });
  if (!similar) picks.push(c);
  if (picks.length === 3) break;
}
console.log(`${area.id}: ${found.length} valid loops out of ${iterations} tries, graph ${graph.nodes.size} nodes`);

mkdirSync(resolve('tools/recipes/drafts'), { recursive: true });
picks.forEach((c, idx) => {
  // waypoints: every corner, rotated so the start sits mid-way along the longest straight
  const pts = c.path.map((id) => graph.nodes.get(id)!.p);
  const cum: number[] = [0];
  for (let i = 0; i < pts.length; i++) cum.push(cum[i]! + dist(pts[i]!, pts[(i + 1) % pts.length]!));
  const cornerNodes: number[] = [];
  for (const k of c.corners) {
    // map the 4 m sample index to the nearest path node
    const s = k.at * 4;
    let bi = 0;
    for (let i = 0; i < pts.length; i++) if (Math.abs(cum[i]! - s) < Math.abs(cum[bi]! - s)) bi = i;
    if (!cornerNodes.includes(bi)) cornerNodes.push(bi);
  }
  cornerNodes.sort((a, b) => a - b);
  let startIdx = 0;
  let longest = -1;
  for (let i = 0; i < cornerNodes.length; i++) {
    const a = cornerNodes[i]!;
    const b = cornerNodes[(i + 1) % cornerNodes.length]!;
    const len = (cum[b]! - cum[a]! + cum[pts.length]!) % cum[pts.length]! || cum[pts.length]!;
    if (len > longest) {
      longest = len;
      // node nearest the 55% point of the straight (leaves room for the grid behind and the first corner ahead)
      const target = (cum[a]! + len * 0.55) % cum[pts.length]!;
      let bn = a;
      for (let j = 0; j < pts.length; j++) if (Math.abs(cum[j]! - target) < Math.abs(cum[bn]! - target)) bn = j;
      startIdx = bn;
    }
  }
  const wpIdx = [startIdx, ...cornerNodes.filter((x) => x !== startIdx)];
  wpIdx.sort((a, b) => ((a - startIdx + pts.length) % pts.length) - ((b - startIdx + pts.length) % pts.length));
  const nameAt = (idx: number): string => {
    const prev = c.path[(idx + pts.length - 1) % pts.length]!;
    const here = c.path[idx]!;
    const next = c.path[(idx + 1) % pts.length]!;
    const inN = graph.wayBetween(prev, here)?.name ?? '?';
    const outN = graph.wayBetween(here, next)?.name ?? '?';
    return inN === outN ? inN : `${inN} / ${outN}`;
  };
  const recipe: Recipe = {
    id: area.id,
    arrondissement: area.arrondissement,
    names: area.names,
    bbox: area.bbox,
    mode: 'loop',
    waypoints: wpIdx.map((i, w) => {
      const g = proj.toGeo(pts[i]![0], pts[i]![1]);
      return { lat: Math.round(g.lat * 1e6) / 1e6, lon: Math.round(g.lon * 1e6) / 1e6, note: (w === 0 ? 'START/FINISH: ' : '') + nameAt(i) };
    }),
  };
  writeFileSync(resolve('tools/recipes/drafts', `${String(num).padStart(2, '0')}-${idx + 1}.json`), JSON.stringify(recipe, null, 2) + '\n');
  const runs: Array<{ name: string; len: number }> = [];
  c.path.forEach((id, i) => {
    const nx = c.path[(i + 1) % c.path.length]!;
    const w = graph.wayBetween(id, nx);
    const l = dist(graph.nodes.get(id)!.p, graph.nodes.get(nx)!.p);
    const last = runs[runs.length - 1];
    if (last && last.name === (w?.name ?? '?')) last.len += l;
    else runs.push({ name: w?.name ?? '?', len: l });
  });
  console.log(`\n#${idx + 1} score ${c.score.toFixed(1)}  ${c.length.toFixed(0)} m  corners>55°: ${c.corners.length} (>100°: ${c.corners.filter((k) => k.angle > 100).length})  anchor ${c.anchorD.toFixed(0)} m`);
  console.log('   ' + runs.filter((r) => r.len > 25).map((r) => `${r.name} ${r.len.toFixed(0)}`).join(' > '));
});
