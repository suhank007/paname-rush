/**
 * Paname World: bakes a stretch of Paris into the game's own compact chunk format, from the IGN open data that tools/city already downloaded
 * (data/city/raw: BD TOPO buildings, roads, water and vegetation; data/city/elevation_paris.json: RGE ALTI). Same Haussmann building generator
 * as the district bake (cream walls with window tiles, zinc mansard roofs, flat roofs), drawn in the game's facade atlas: no aerial photographs,
 * so the world is small enough to stream and has the miniature look instead of a photo.
 *
 *   npx tsx tools/world/bake-world.ts --name centre --tiles -2,-2,1,1
 *
 * --tiles tx0,tz0,tx1,tz1 are 500 m model tiles (the city frame of tools/city: origin Notre-Dame, x east, z south). Output goes to
 * data/world/<name>/ (chunks, terrain.bin, world.manifest.json, track.json, report.json); `npm run assets:sync` serves it.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { HeightField, Rng, TRACK_SCHEMA_ID, WORLD_SCHEMA_ID, hashSeed, parseTrack, type WorldManifest } from '@paname/shared';
import { BASE_M, DATA, ORIGIN, ROOT, TILE, proj } from '../city/config';
import { loadLandmarkSpecs, placeLandmarks } from '../city/landmarks';
import { polygonsOf } from '../city/mesh';
import type { Feature } from '../city/wfs';
import { RouteIndex } from '../osm/corridor';
import { pointInRing, ringArea, type Pt } from '../osm/geo';
import { buildBuildings } from '../osm/buildings';
import { buildAreas, buildRoads } from '../osm/ground';
import type { OsmElement } from '../osm/overpass';
import type { Poly } from '../osm/rings';
import { CHUNK, WorldBuilder, encodeChunks } from '../osm/world';
import { Obstacles, scatter, type RoadLine, type WallPiece } from './scatter';

const args = process.argv.slice(2);
const opt = (n: string, d: string): string => (args.includes(n) ? args[args.indexOf(n) + 1]! : d);
const name = opt('--name', 'centre');
const [tx0, tz0, tx1, tz1] = opt('--tiles', '-2,-2,1,1').split(',').map(Number) as [number, number, number, number];
const box = { minX: tx0 * TILE, minZ: tz0 * TILE, maxX: (tx1 + 1) * TILE, maxZ: (tz1 + 1) * TILE };
const outDir = join(ROOT, 'data/world', name);
mkdirSync(join(outDir, 'chunks'), { recursive: true });

// ---- the open data, de-duplicated (cells overlap at their borders)
function load(layer: string): Feature[] {
  const dir = join(DATA, 'raw', layer);
  const byId = new Map<string, Feature>();
  for (const f of readdirSync(dir)) for (const feat of JSON.parse(readFileSync(join(dir, f), 'utf8')) as Feature[]) byId.set(feat.id, feat);
  return [...byId.values()];
}
const inside = (x: number, z: number, pad = 0): boolean => x >= box.minX - pad && x <= box.maxX + pad && z >= box.minZ - pad && z <= box.maxZ + pad;
const centroidOf = (f: Feature): Pt | null => {
  const ring = polygonsOf(f)[0]?.[0];
  if (!ring || ring.length === 0) return null;
  return [ring.reduce((s, p) => s + p[0], 0) / ring.length, ring.reduce((s, p) => s + p[1], 0) / ring.length];
};

// ---- ground heights: the city's 25 m elevation grid, resampled to a 10 m lattice for this area and kept relative to BASE_M
const elev = JSON.parse(readFileSync(join(DATA, 'elevation_paris.json'), 'utf8')) as { values: number[]; attribution: string };
const meta = JSON.parse(readFileSync(join(DATA, 'elevation_paris.meta.json'), 'utf8')) as { x0: number; z0: number; nx: number; nz: number; step: number };
const dem = (x: number, z: number): number => {
  const fx = Math.min(meta.nx - 1.001, Math.max(0, (x - meta.x0) / meta.step));
  const fz = Math.min(meta.nz - 1.001, Math.max(0, (z - meta.z0) / meta.step));
  const i = Math.floor(fx);
  const j = Math.floor(fz);
  const tx = fx - i;
  const tz = fz - j;
  const v = (a: number, c: number): number => elev.values[c * meta.nx + a]!;
  return (v(i, j) * (1 - tx) + v(i + 1, j) * tx) * (1 - tz) + (v(i, j + 1) * (1 - tx) + v(i + 1, j + 1) * tx) * tz;
};
const STEP = 10;
const MARGIN = 150;
const lx0 = Math.floor((box.minX - MARGIN) / STEP) * STEP;
const lz0 = Math.floor((box.minZ - MARGIN) / STEP) * STEP;
const nx = Math.ceil((box.maxX + MARGIN - lx0) / STEP) + 1;
const nz = Math.ceil((box.maxZ + MARGIN - lz0) / STEP) + 1;
const heights = new Float32Array(nx * nz);
for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) heights[j * nx + i] = HeightField.quantise(dem(lx0 + i * STEP, lz0 + j * STEP) - BASE_M);
const field = new HeightField({ x0: lx0, z0: lz0, step: STEP, nx, nz, baseM: BASE_M }, heights);
console.log(`terrain: ${nx} x ${nz} nodes of ${STEP} m`);

// ---- water. The elevation service has no data over water (the wide north arm of the Seine reads as street level), so the river beds are
// carved from the water outlines: each polygon gets a level from its lowest real readings (the Seine is capped at 27 m above sea level),
// the lattice inside it is lowered well below, and the land beside it becomes a flat quay terrace a few metres above the water that
// eases back up to the natural ground. The edge of the water then gets a stone quay wall (below), as in the real city.
const QUAY = 3.4;
const water: Poly[] = [];
for (const f of load('surface_hydrographique')) {
  if (String(f.props['position_par_rapport_au_sol'] ?? '0') !== '0') continue;
  for (const poly of polygonsOf(f)) {
    const outer = poly[0]!.slice() as Pt[];
    if (outer.length < 3) continue;
    if (ringArea(outer) < 0) outer.reverse();
    water.push({ id: hashSeed(f.id), tags: { natural: 'water' }, outer, holes: poly.slice(1).map((r) => (ringArea(r) > 0 ? (r.slice().reverse() as Pt[]) : (r.slice() as Pt[]))) });
  }
}
const original = Float32Array.from(heights);
const wetLevel = new Float32Array(nx * nz).fill(NaN); // the water level at a node that is under water
const polyLevel = new Map<Poly, number>();
for (const w of water) {
  let bx0 = Infinity;
  let bx1 = -Infinity;
  let bz0 = Infinity;
  let bz1 = -Infinity;
  for (const [x, z] of w.outer) {
    bx0 = Math.min(bx0, x);
    bx1 = Math.max(bx1, x);
    bz0 = Math.min(bz0, z);
    bz1 = Math.max(bz1, z);
  }
  const i0 = Math.max(0, Math.floor((bx0 - lx0) / STEP));
  const i1 = Math.min(nx - 1, Math.ceil((bx1 - lx0) / STEP));
  const j0 = Math.max(0, Math.floor((bz0 - lz0) / STEP));
  const j1 = Math.min(nz - 1, Math.ceil((bz1 - lz0) / STEP));
  const nodes: number[] = [];
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const x = lx0 + i * STEP;
      const z = lz0 + j * STEP;
      if (pointInRing([x, z], w.outer) && !w.holes.some((h) => pointInRing([x, z], h))) nodes.push(j * nx + i);
    }
  }
  if (nodes.length === 0) continue;
  const sorted = nodes.map((k) => original[k]!).sort((p, q) => p - q);
  const big = ringArea(w.outer) > 20000;
  const low = sorted[Math.floor(sorted.length * (big ? 0.03 : 0.1))]!;
  const level = big ? Math.min(low, 27 - BASE_M) : low; // the surface of the water, relative to BASE_M
  polyLevel.set(w, level);
  for (const k of nodes) {
    heights[k] = HeightField.quantise(level - 0.09); // the water sheet is drawn 0.09 above the lattice, so it lies at `level`
    wetLevel[k] = level;
  }
}
// the quay terrace: up to six rings of nodes round the water, flat for three and then easing back up to the natural ground
let front = new Set<number>();
for (let k = 0; k < wetLevel.length; k++) if (!Number.isNaN(wetLevel[k]!)) front.add(k);
const done = new Set(front);
for (let r = 1; r <= 6; r++) {
  const next = new Set<number>();
  for (const k of front) {
    const i = k % nx;
    const j = (k - i) / nx;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]] as const) {
      const ii = i + di;
      const jj = j + dj;
      if (ii < 0 || jj < 0 || ii >= nx || jj >= nz) continue;
      const n = jj * nx + ii;
      if (done.has(n)) continue;
      done.add(n);
      next.add(n);
      wetLevel[n] = Number.isNaN(wetLevel[n]!) ? wetLevel[k]! : wetLevel[n]!; // remembers the nearest water level (kept separate below)
    }
  }
  for (const n of next) {
    const level = wetLevel[n]!;
    const cap = level + QUAY + Math.max(0, r - 3) * 1.6;
    heights[n] = HeightField.quantise(Math.min(original[n]!, cap));
  }
  front = next;
}
const carved = [...polyLevel.keys()].length;
console.log(`rivers: ${water.length} water polygons, ${carved} carved`);

// ---- landmarks: the Blender models replace BD TOPO's extruded blocks (Eiffel as four boxes, the Arc as one block)
const buildingsAll = load('batiment');
const bridgesAll = load('troncon_de_route').filter((f) => String(f.props['position_par_rapport_au_sol']) === '1');
// landmarks stand on the carved lattice where there is one and on the raw elevation data beyond it, and the ones within 6 km are kept even
// when they are outside the baked square: the Eiffel Tower, Sacre-Coeur and the Arc de Triomphe are the skyline of the picture
const lmGround = { at: (x: number, z: number): number => (x >= lx0 && x <= lx0 + (nx - 1) * STEP && z >= lz0 && z <= lz0 + (nz - 1) * STEP ? field.at(x, z) : dem(x, z) - BASE_M) };
const centreX = (box.minX + box.maxX) / 2;
const centreZ = (box.minZ + box.maxZ) / 2;
const placed = placeLandmarks(loadLandmarkSpecs(), buildingsAll, bridgesAll, lmGround).filter((l) => Math.hypot(l.pos[0] - centreX, l.pos[2] - centreZ) < 6000);
const suppressed = new Set(placed.flatMap((l) => l.suppressed));

// ---- buildings
const kindOf = (f: Feature): string => {
  const nature = String(f.props['nature'] ?? '');
  const usage = String(f.props['usage_1'] ?? '');
  if (nature === 'Eglise' || nature === 'Chapelle') return 'church';
  if (/Industriel/i.test(usage) || /Agricole/i.test(usage)) return 'industrial';
  if (/Résidentiel/i.test(usage)) return 'residential';
  return 'yes';
};
const polys: Poly[] = [];
for (const f of buildingsAll) {
  if (suppressed.has(f.id)) continue;
  const c = centroidOf(f);
  if (!c || !inside(c[0], c[1])) continue;
  const h = Number(f.props['hauteur']);
  const floors = Number(f.props['nombre_d_etages']);
  for (const poly of polygonsOf(f)) {
    const outer = poly[0]!.slice() as Pt[];
    if (outer.length < 3) continue;
    if (ringArea(outer) < 0) outer.reverse();
    const holes = poly.slice(1).map((r) => {
      const hole = r.slice() as Pt[];
      if (ringArea(hole) > 0) hole.reverse();
      return hole;
    });
    const tags: Record<string, string> = { building: kindOf(f) };
    if (h > 0) tags['height'] = String(h);
    if (floors > 0) tags['building:levels'] = String(floors);
    polys.push({ id: hashSeed(f.id), tags, outer, holes });
  }
}

const wb = new WorldBuilder();
wb.terrain = (x, z) => field.at(x, z);
// the whole map is "near the route" and nothing is clipped out of a driving corridor: free roam has no corridor
const everywhere = { nearest: () => ({ d: 0, i: 0 }), quadsNear: () => [] as Pt[][] } as unknown as RouteIndex;
const { stats } = buildBuildings(polys, everywhere, [], wb, 1e9, { solidCourtyards: 0.45, mansardMaxArea: 6500, mansardMinHeight: 9, chimneys: true, softInset: true });
console.log(`buildings: ${stats.built} built (${stats.mansard} mansard, ${stats.flat} flat), ${stats.triangles} triangles`);

// ---- roads as flat strips on the ground (bridges and tunnels are not ground roads)
const HIGHWAY: Record<string, string> = {
  Autoroute: 'motorway',
  'Quasi-autoroute': 'trunk',
  'Route à 2 chaussées': 'primary',
  'Route à 1 chaussée': 'residential',
  'Rond-point': 'tertiary',
  Bretelle: 'trunk',
  'Route empierrée': 'service',
  Chemin: 'service',
  'Type autre': 'residential',
};
const ways: OsmElement[] = [];
const roadLines: RoadLine[] = [];
const DEFAULT_WIDTH: Record<string, number> = { motorway: 16, trunk: 14, primary: 11, tertiary: 7, residential: 5.5, service: 4 };
let wayId = 1;
for (const f of load('troncon_de_route')) {
  const level = Number(f.props['position_par_rapport_au_sol']) || 0;
  const highway = HIGHWAY[String(f.props['nature'])];
  if (level !== 0 || !highway) continue;
  const lines = f.type === 'MultiLineString' ? (f.coords as number[][][]) : f.type === 'LineString' ? [f.coords as number[][]] : [];
  for (const line of lines) {
    const mid = line[Math.floor(line.length / 2)];
    if (!mid) continue;
    const [mx, mz] = proj.toLocal(mid[1]!, mid[0]!);
    if (!inside(mx, mz, 60)) continue;
    const tags: Record<string, string> = { highway };
    const width = Number(f.props['largeur_de_chaussee']);
    const lanes = Number(f.props['nombre_de_voies']);
    if (width > 2) tags['width'] = String(width);
    else if (lanes > 0) tags['lanes'] = String(lanes);
    const drawn = width > 2 ? width : lanes > 0 ? Math.max(5, lanes * 3.3) : (DEFAULT_WIDTH[highway] ?? 5.5);
    roadLines.push({ pts: line.map((c) => proj.toLocal(c[1]!, c[0]!) as Pt), width: Math.min(drawn, 40), id: wayId });
    ways.push({ type: 'way', id: wayId++, tags, geometry: line.map((c) => ({ lat: c[1]!, lon: c[0]! })) } as unknown as OsmElement);
  }
}
const roadSegments = buildRoads(wb, ways, proj, everywhere, 1e9);

// ---- bridges: a raised stone deck with low parapets, straight between the two ends, wide enough for the road plus a pavement
const STONE: [number, number, number] = [166, 154, 132];
const STONE_DK: [number, number, number] = [132, 122, 104];
let bridgeCount = 0;
/** Every bridge piece (centre line p -> q and full width), kept to open the quay walls where a bridge crosses them. */
const bridgeDecks: Array<{ p: Pt; q: Pt; w: number }> = [];
const bridgeSpots: Array<{ mid: Pt; along: Pt; width: number; y: number }> = [];
for (const f of bridgesAll) {
  const lines = f.type === 'MultiLineString' ? (f.coords as number[][][]) : f.type === 'LineString' ? [f.coords as number[][]] : [];
  const w = Math.max(Number(f.props['largeur_de_chaussee']) || 0, (Number(f.props['nombre_de_voies']) || 2) * 3) + 4;
  for (const line of lines) {
    const pts = line.map((c) => proj.toLocal(c[1]!, c[0]!));
    if (pts.length < 2) continue;
    const [cx, cz] = pts[Math.floor(pts.length / 2)]!;
    if (!inside(cx, cz)) continue;
    const total = pts.reduce((s, p, i) => (i === 0 ? 0 : s + Math.hypot(p[0] - pts[i - 1]![0], p[1] - pts[i - 1]![1])), 0);
    if (total < 6) continue;
    const yA = field.at(pts[0]![0], pts[0]![1]);
    const yB = field.at(pts[pts.length - 1]![0], pts[pts.length - 1]![1]);
    let run = 0;
    for (let i = 0; i + 1 < pts.length; i++) {
      const p = pts[i]!;
      const q = pts[i + 1]!;
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (len < 0.05) continue;
      const nx2 = -(q[1] - p[1]) / len;
      const nz2 = (q[0] - p[0]) / len;
      const ya = yA + ((yB - yA) * run) / total + 0.35;
      const yb = yA + ((yB - yA) * (run + len)) / total + 0.35;
      run += len;
      const h = w / 2;
      // free roam: a car drives on the deck (its height ramps from one end to the other) and is held in by the parapets
      wb.deck(p[0], p[1], q[0], q[1], w, ya, yb);
      bridgeDecks.push({ p: [p[0], p[1]], q: [q[0], q[1]], w });
      for (const side of [-1, 1]) wb.wall(p[0] + nx2 * (h - 0.25) * side, p[1] + nz2 * (h - 0.25) * side, q[0] + nx2 * (h - 0.25) * side, q[1] + nz2 * (h - 0.25) * side);
      const acc = wb.acc('ground', (p[0] + q[0]) / 2, (p[1] + q[1]) / 2);
      const corner = (pt: Pt, side: number, y: number): [number, number, number] => [pt[0] + nx2 * h * side, y, pt[1] + nz2 * h * side];
      wb.quad(acc, [corner(p, -1, ya), corner(q, -1, yb), corner(q, 1, yb), corner(p, 1, ya)], null, [72, 75, 80], [0, 1, 0]);
      for (const side of [-1, 1]) {
        // parapet on each side: a vertical strip with a stone cap
        const lo: [number, number, number][] = [corner(p, side, ya), corner(q, side, yb)];
        wb.quad(acc, [lo[0]!, lo[1]!, [lo[1]![0], lo[1]![1] + 0.9, lo[1]![2]], [lo[0]![0], lo[0]![1] + 0.9, lo[0]![2]]], null, STONE, [-nx2 * side, 0, -nz2 * side]);
        wb.quad(acc, [[lo[0]![0], lo[0]![1] + 0.9, lo[0]![2]], [lo[1]![0], lo[1]![1] + 0.9, lo[1]![2]], [lo[1]![0] + nx2 * side * 0.4, lo[1]![1] + 0.9, lo[1]![2] + nz2 * side * 0.4], [lo[0]![0] + nx2 * side * 0.4, lo[0]![1] + 0.9, lo[0]![2] + nz2 * side * 0.4]], null, STONE_DK, [0, 1, 0]);
      }
      bridgeCount++;
      if (len > 5) bridgeSpots.push({ mid: [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], along: [(q[0] - p[0]) / len, (q[1] - p[1]) / len], width: w, y: (ya + yb) / 2 });
    }
  }
}

// ---- water, parks and woods
const areaPolys: Poly[] = [];
const pushArea = (f: Feature, tags: Record<string, string>): void => {
  for (const poly of polygonsOf(f)) {
    const outer = poly[0]!.slice() as Pt[];
    if (outer.length < 3) continue;
    // by overlap with the area, not by the middle of the outline: the Seine is one polygon tens of kilometres long
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const [x, z] of outer) {
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z);
      maxZ = Math.max(maxZ, z);
    }
    if (maxX < box.minX - 400 || minX > box.maxX + 400 || maxZ < box.minZ - 400 || minZ > box.maxZ + 400) continue;
    if (ringArea(outer) < 0) outer.reverse();
    areaPolys.push({ id: hashSeed(f.id), tags, outer, holes: poly.slice(1).map((r) => (ringArea(r) > 0 ? (r.slice().reverse() as Pt[]) : (r.slice() as Pt[]))) });
  }
};
for (const w of water) areaPolys.push(w);
for (const f of load('zone_de_vegetation')) pushArea(f, /For[eê]t/i.test(String(f.props['nature'])) ? { natural: 'wood' } : { leisure: 'park' });
// a polygon is written into the one chunk that holds its first vertex, and chunk coordinates only reach about 1 km: so every area is clipped
// to each 160 m chunk it covers and drawn piece by piece (the Seine alone is longer than the whole map)
let areas = 0;
for (const poly of areaPolys) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const [x, z] of poly.outer) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z);
    maxZ = Math.max(maxZ, z);
  }
  const cx0 = Math.floor(Math.max(minX, box.minX - 300) / CHUNK);
  const cx1 = Math.floor(Math.min(maxX, box.maxX + 300) / CHUNK);
  const cz0 = Math.floor(Math.max(minZ, box.minZ - 300) / CHUNK);
  const cz1 = Math.floor(Math.min(maxZ, box.maxZ + 300) / CHUNK);
  for (let cz = cz0; cz <= cz1; cz++) for (let cx = cx0; cx <= cx1; cx++) areas += buildAreas(wb, [poly], { minX: cx * CHUNK, minZ: cz * CHUNK, maxX: (cx + 1) * CHUNK, maxZ: (cz + 1) * CHUNK });
}

// ---- stone quay walls along the edge of the water, from the water up to the quay terrace (the Seine's walls, as in the real city)
const QUAY_STONE: [number, number, number] = [170, 158, 134];
const QUAY_CAP: [number, number, number] = [196, 186, 160];
let quayPieces = 0;
const wallPieces: WallPiece[] = [];
const boats: Array<{ x: number; z: number; y: number; yaw: number; kind: 'mouche' | 'barge'; speed: number; range: number }> = [];
const rngBoat = new Rng(hashSeed('boats'));
for (const w of water) {
  const level = polyLevel.get(w);
  if (level === undefined) continue;
  for (const ringPts of [w.outer, ...w.holes]) {
    const n = ringPts.length;
    for (let i = 0; i < n; i++) {
      const a = ringPts[i]!;
      const c = ringPts[(i + 1) % n]!;
      const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
      if (len < 0.3) continue;
      const parts = Math.ceil(len / 12);
      for (let k = 0; k < parts; k++) {
        const p: Pt = [a[0] + ((c[0] - a[0]) * k) / parts, a[1] + ((c[1] - a[1]) * k) / parts];
        const q: Pt = [a[0] + ((c[0] - a[0]) * (k + 1)) / parts, a[1] + ((c[1] - a[1]) * (k + 1)) / parts];
        const mx = (p[0] + q[0]) / 2;
        const mz = (p[1] + q[1]) / 2;
        if (!inside(mx, mz, 100)) continue;
        // which side is the water? step a little way off the wall each way and ask the polygon
        const nxv = -(q[1] - p[1]) / (len / parts);
        const nzv = (q[0] - p[0]) / (len / parts);
        const wet = (s: number): boolean => pointInRing([mx + nxv * s, mz + nzv * s], w.outer) && !w.holes.some((h) => pointInRing([mx + nxv * s, mz + nzv * s], h));
        const side = wet(0.6) ? 1 : wet(-0.6) ? -1 : 0;
        if (side === 0) continue;
        const bottom = level - 0.25;
        const top = level + QUAY - 0.05;
        const acc = wb.acc('ground', mx, mz);
        // the wall faces the water; a thin cap sits on top
        wb.quad(acc, [[p[0], bottom, p[1]], [q[0], bottom, q[1]], [q[0], top, q[1]], [p[0], top, p[1]]], null, QUAY_STONE, [nxv * side, 0, nzv * side]);
        wb.quad(acc, [[p[0], top, p[1]], [q[0], top, q[1]], [q[0] - nxv * side * 0.5, top + 0.12, q[1] - nzv * side * 0.5], [p[0] - nxv * side * 0.5, top + 0.12, p[1] - nzv * side * 0.5]], null, QUAY_CAP, [0, 1, 0]);
        quayPieces++;
        if (ringArea(w.outer) > 20000 && rngBoat.next() < 0.28) {
          // a boat out in the stream: step off the wall until there is room for a hull either side, and keep boats apart
          const wetAt = (x: number, z: number): boolean => pointInRing([x, z], w.outer) && !w.holes.some((h) => pointInRing([x, z], h));
          for (const d of [26, 38, 50]) {
            const bx = mx - (-nxv * side) * d;
            const bz = mz - (-nzv * side) * d;
            const ax = (q[0] - p[0]) / (len / parts);
            const az = (q[1] - p[1]) / (len / parts);
            if (wetAt(bx, bz) && wetAt(bx - nxv * 12, bz - nzv * 12) && wetAt(bx + nxv * 12, bz + nzv * 12) && wetAt(bx + ax * 20, bz + az * 20) && wetAt(bx - ax * 20, bz - az * 20) && !boats.some((o) => Math.hypot(o.x - bx, o.z - bz) < 120)) {
              boats.push({ x: Math.round(bx * 10) / 10, z: Math.round(bz * 10) / 10, y: Math.round((level + 0.2) * 100) / 100, yaw: Math.atan2(ax, az) + (rngBoat.next() < 0.5 ? Math.PI : 0), kind: rngBoat.next() < 0.45 ? 'barge' : 'mouche', speed: 1.1 + rngBoat.next() * 1.5, range: 40 + rngBoat.next() * 50 });
              break;
            }
          }
        }
        wallPieces.push({ mid: [mx, mz], land: [-nxv * side, -nzv * side], along: [(q[0] - p[0]) / (len / parts), (q[1] - p[1]) / (len / parts)], river: ringArea(w.outer) > 20000 });
      }
    }
  }
}
console.log(`quay walls: ${quayPieces} pieces, ${boats.length} boats`);

// ---- free-roam collision: building footprints (the landmarks' own blocks included) and the edge of every sheet of water, except where a bridge crosses it
/** Drops vertices closer than `min` metres to the last one kept, so a footprint is a few straight walls and not a hundred tiny ones. */
const thin = (ring: Pt[], min: number): Pt[] => {
  const out: Pt[] = [];
  for (const p of ring) if (out.length === 0 || Math.hypot(p[0] - out[out.length - 1]![0], p[1] - out[out.length - 1]![1]) >= min) out.push(p);
  while (out.length > 3 && Math.hypot(out[0]![0] - out[out.length - 1]![0], out[0]![1] - out[out.length - 1]![1]) < min) out.pop();
  return out;
};
let footprintWalls = 0;
for (const f of buildingsAll) {
  const c = centroidOf(f);
  if (!c || !inside(c[0], c[1])) continue;
  for (const poly of polygonsOf(f)) {
    const ring = thin(poly[0]!.map((p) => [p[0]!, p[1]!] as Pt), 0.4);
    if (ring.length < 3 || Math.abs(ringArea(ring)) < 8) continue; // sheds and street furniture the data calls buildings
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      wb.wall(a[0], a[1], b[0], b[1]);
      footprintWalls++;
    }
  }
}
const onBridge = (x: number, z: number, pad: number): boolean =>
  bridgeDecks.some((d) => {
    const ex = d.q[0] - d.p[0];
    const ez = d.q[1] - d.p[1];
    const len2 = ex * ex + ez * ez;
    const t = ((x - d.p[0]) * ex + (z - d.p[1]) * ez) / len2;
    return t > -0.03 && t < 1.03 && Math.abs((x - d.p[0]) * ez - (z - d.p[1]) * ex) / Math.sqrt(len2) < d.w / 2 + pad;
  });
let waterWalls = 0;
const BANK_SETBACK = 1.2; // the wall stands this far inland of the water outline: the lattice slopes down to the water there
for (const w of water) {
  for (const ringPts of [w.outer, ...w.holes]) {
    const n = ringPts.length;
    for (let i = 0; i < n; i++) {
      const a = ringPts[i]!;
      const c = ringPts[(i + 1) % n]!;
      const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
      if (len < 0.3) continue;
      const parts = Math.ceil(len / 2.5);
      const ux = (c[0] - a[0]) / len;
      const uz = (c[1] - a[1]) / len;
      const nxv = -uz;
      const nzv = ux;
      for (let k = 0; k < parts; k++) {
        const p: Pt = [a[0] + ((c[0] - a[0]) * k) / parts, a[1] + ((c[1] - a[1]) * k) / parts];
        const q: Pt = [a[0] + ((c[0] - a[0]) * (k + 1)) / parts, a[1] + ((c[1] - a[1]) * (k + 1)) / parts];
        const mx = (p[0] + q[0]) / 2;
        const mz = (p[1] + q[1]) / 2;
        if (!inside(mx, mz, 100) || onBridge(mx, mz, 1.5)) continue;
        const wet = (s: number): boolean => pointInRing([mx + nxv * s, mz + nzv * s], w.outer) && !w.holes.some((h) => pointInRing([mx + nxv * s, mz + nzv * s], h));
        const side = wet(0.6) ? 1 : wet(-0.6) ? -1 : 0;
        if (side === 0) continue;
        const ox = -nxv * side * BANK_SETBACK;
        const oz = -nzv * side * BANK_SETBACK;
        wb.wall(p[0] + ox, p[1] + oz, q[0] + ox, q[1] + oz);
        waterWalls++;
      }
    }
  }
}
console.log(`collision: ${footprintWalls} footprint walls, ${waterWalls} water-edge walls, ${bridgeDecks.length} bridge pieces`);


// ---- trees, lamps, people and the booksellers' stalls
const dressing = scatter({
  wb,
  ground: (x, z) => field.at(x, z),
  obstacles: new Obstacles(polys, roadLines),
  roads: roadLines,
  walls: wallPieces,
  parks: areaPolys.filter((p) => p.tags['leisure'] === 'park' || p.tags['natural'] === 'wood'),
  bridges: bridgeSpots,
  inside,
});
console.log(`dressing: ${dressing.trees} trees, ${dressing.lamps} lamps, ${dressing.people} people, ${dressing.stalls} stalls`);

// ---- where a car can start: points on real streets, facing along them (the first is the default start)
const SPAWN_PLACES: Array<[string, number, number]> = [
  ['notre-dame', 48.8530, 2.3499],
  ['louvre', 48.8606, 2.3376],
  ['eiffel', 48.8584, 2.2945],
  ['concorde', 48.8656, 2.3212],
  ['opera', 48.8720, 2.3316],
  ['arc', 48.8738, 2.2950],
  ['sacre-coeur', 48.8867, 2.3431],
  ['pantheon', 48.8462, 2.3464],
  ['luxembourg', 48.8462, 2.3372],
];
const SPAWN_TARGETS: Array<[string, number, number]> = SPAWN_PLACES.map(([label, lat, lon]) => {
  const [x, z] = proj.toLocal(lat, lon);
  return [label, x, z];
}).filter(([, x, z]) => inside(x as number, z as number)) as Array<[string, number, number]>;
if (SPAWN_TARGETS.length === 0 || SPAWN_TARGETS[0]![0] !== 'notre-dame') SPAWN_TARGETS.unshift(['start', Number(opt('--start-x', '0')), Number(opt('--start-z', '40'))]);
const spawns = SPAWN_TARGETS.map(([label, tx, tz]) => {
  let best: { x: number; z: number; h: number; d: number } | null = null;
  for (const line of roadLines) {
    if (line.width < 6) continue;
    for (let i = 0; i + 1 < line.pts.length; i++) {
      const a = line.pts[i]!;
      const b = line.pts[i + 1]!;
      const d = Math.hypot(a[0] - tx, a[1] - tz);
      if (d < (best?.d ?? Infinity) && Math.hypot(b[0] - a[0], b[1] - a[1]) > 3) best = { x: a[0], z: a[1], h: Math.atan2(b[0] - a[0], b[1] - a[1]), d };
    }
  }
  return best ? { label, x: Math.round(best.x * 10) / 10, z: Math.round(best.z * 10) / 10, h: Math.round(best.h * 1000) / 1000 } : { label, x: tx, z: tz, h: 0 };
});
writeFileSync(join(outDir, 'scene.json'), JSON.stringify({ boats, spawns }));

// ---- write the chunks, the terrain and the manifest
const chunks = encodeChunks(wb.finish());
let bytes = 0;
for (const c of chunks) {
  writeFileSync(join(outDir, 'chunks', `c_${c.cx}_${c.cz}.bin`), c.bytes);
  bytes += c.bytes.length;
}
writeFileSync(join(outDir, 'terrain.bin'), field.encode());
const manifest: WorldManifest = {
  schema: WORLD_SCHEMA_ID,
  chunkSize: CHUNK,
  chunks: chunks.map((c) => ({ x: c.x, z: c.z, file: `chunks/c_${c.cx}_${c.cz}.bin`, bytes: c.bytes.length })),
  props: { tree: [], lamp: [], morris: [], metro: [], fountain: [] },
  terrain: { file: 'terrain.bin', x0: field.meta.x0, z0: field.meta.z0, step: field.meta.step, nx, nz, baseM: BASE_M },
  attribution: `Buildings, roads, water, vegetation: IGN BD TOPO. Elevation: IGN RGE ALTI. © IGN, Licence Ouverte 2.0. ${elev.attribution}`,
};
writeFileSync(join(outDir, 'world.manifest.json'), JSON.stringify(manifest));

// ---- a small loop on open ground so the existing game can load this world while the free-roam mode is built (the world itself has no route)
const cx = Number(opt('--start-x', '0'));
const cz = Number(opt('--start-z', '40'));
const R = 60;
const ring = (r: number, n: number): [number, number, number][] => Array.from({ length: n }, (_, i) => [cx + Math.cos((i / n) * Math.PI * 2) * r, field.at(cx, cz), cz + Math.sin((i / n) * Math.PI * 2) * r]);
const trackRaw = {
  schema: TRACK_SCHEMA_ID,
  id: `world-${name}`,
  arrondissement: 0,
  name: `Paris ${name}`,
  names: { en: `Paris (${name})`, fr: `Paris (${name})` },
  mode: 'loop' as const,
  lengthM: Math.round(2 * Math.PI * R),
  origin: { lat: ORIGIN.lat, lon: ORIGIN.lon, elevM: BASE_M },
  spline: { type: 'catmull-rom-centripetal' as const, closed: true, points: ring(R, 16).map((p) => ({ p, w: [6, 6] as [number, number] })) },
  surfaces: [],
  finish: { s: 0 },
  grid: { slots: 8, rowSpacingM: 7, lateralOffsetsM: [-2.6, 2.6] },
  checkpoints: [0.25, 0.5, 0.75].map((f) => ({ s: Math.round(2 * Math.PI * R * f) })),
  pickups: [],
  collision: { walls: [], circles: [] }, // the world has its own walls, baked into the chunks
  ai: { hints: [] },
  landmarks: placed.map((l) => ({ id: l.id.replace(/^lm_/, ''), model: `landmarks/${l.model}`, pos: l.pos, rotY: l.rotY, scale: 1, hero: true, size: [20, 20, 20] })),
  environment: { weather: ['clear' as const], time: ['morning' as const, 'sunset' as const, 'night' as const] },
  assets: { world: 'world.manifest.json' },
  provenance: { generator: 'tools/world/bake-world.ts', attribution: manifest.attribution, osmTimestamp: 'n/a', queryHashes: {}, recipeHash: 'n/a' },
};
// the collision walls use [x, z] pairs
writeFileSync(join(outDir, 'track.json'), JSON.stringify(parseTrack(trackRaw)));
writeFileSync(join(outDir, 'report.json'), JSON.stringify({ name, tiles: [tx0, tz0, tx1, tz1], chunks: chunks.length, bytes, buildings: stats, roadSegments, bridgeSegments: bridgeCount, areas, dressing, landmarks: placed.map((l) => l.id) }, null, 1));
console.log(`${chunks.length} chunks, ${(bytes / 1048576).toFixed(1)} MB, ${roadSegments} road strips, ${bridgeCount} bridge pieces, ${areas} areas, ${placed.length} landmarks -> ${existsSync(outDir) ? outDir : ''}`);
