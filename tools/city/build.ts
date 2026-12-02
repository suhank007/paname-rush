/**
 * Builds the city as 500 m tiles, one GLB each (terrain draped with the IGN aerial photograph, extruded buildings, water, bridges).
 *   npx tsx tools/city/build.ts --area pilot|paris [--only tx,tz]
 * Reads data/city/ (run tools/city/fetch.ts first); writes data/city/glb/<area>/ and a manifest.json.
 * The model is original work from open data (IGN BD TOPO / BD ORTHO / RGE ALTI, Licence Ouverte 2.0).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import jpeg from 'jpeg-js';
import { AREAS, attribution, BASE_M, DATA, ORIGIN, ROOT, TILE, proj } from './config';
import { writeGlb, type GlbImage, type Prim } from './glbwrite';
import { parisTiles } from './mask';
import { loadLandmarkSpecs, placeLandmarks, tileOfPoint, type PlacedLandmark } from './landmarks';
import { navTile } from './nav';
import { bridgePrim, buildingPrims, polygonsOf, terrainPrim, tileOf, waterPrim, type Ground } from './mesh';
import { OrthoSampler, pixelOf } from './ortho';
import { cellsOf, type Feature } from './wfs';
import { crop, decodePng, encodePng } from '../art/png';

const args = process.argv.slice(2);
const areaName = args.includes('--area') ? args[args.indexOf('--area') + 1]! : 'pilot';
const area = AREAS[areaName]!;
/** --only "tx,tz;tx,tz": rebuild just these tiles (the manifest keeps the others). --changed: the tiles touched by water or landmarks. */
const only = args.includes('--only') ? new Set(args[args.indexOf('--only') + 1]!.split(';').map((t) => t.trim().replace(',', '_'))) : null;
const changedOnly = args.includes('--changed');
const TEX = 1024;
const photoRoofs = !args.includes('--flat-roofs');

function load(layer: string): Feature[] {
  const byId = new Map<string, Feature>();
  for (const c of cellsOf(area)) {
    const f = join(DATA, 'raw', layer, `${c.name}.json`);
    if (!existsSync(f)) continue;
    for (const feat of JSON.parse(readFileSync(f, 'utf8')) as Feature[]) byId.set(feat.id, feat);
  }
  return [...byId.values()];
}

/** The tile a feature belongs to (its first point or centroid), so it is built exactly once. */
function tileKey(f: Feature): string {
  const c = f.coords as unknown;
  const first = (v: unknown): number[] => (Array.isArray(v) && typeof v[0] === 'number' ? (v as number[]) : first((v as unknown[])[0]));
  if (f.type === 'MultiPolygon' || f.type === 'Polygon') {
    const ring = polygonsOf(f)[0]?.[0];
    if (!ring) return '';
    const sx = ring.reduce((s, p) => s + p[0], 0) / ring.length;
    const sz = ring.reduce((s, p) => s + p[1], 0) / ring.length;
    const [tx, tz] = tileOf(sx, sz);
    return `${tx}_${tz}`;
  }
  const p = first(c);
  const lon = p[0]!;
  const lat = p[1]!;
  const [x, z] = proj.toLocal(lat, lon);
  const [tx, tz] = tileOf(x, z);
  return `${tx}_${tz}`;
}

// ---- elevation grid
const elev = JSON.parse(readFileSync(join(DATA, `elevation_${areaName}.json`), 'utf8')) as { values: number[] };
const meta = JSON.parse(readFileSync(join(DATA, `elevation_${areaName}.meta.json`), 'utf8')) as { x0: number; z0: number; nx: number; nz: number; step: number };
const ground: Ground = {
  at(x, z) {
    const fx = Math.min(meta.nx - 1.001, Math.max(0, (x - meta.x0) / meta.step));
    const fz = Math.min(meta.nz - 1.001, Math.max(0, (z - meta.z0) / meta.step));
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    const tx = fx - i;
    const tz = fz - j;
    const v = (a: number, b: number): number => elev.values[b * meta.nx + a]!;
    return (v(i, j) * (1 - tx) + v(i + 1, j) * tx) * (1 - tz) + (v(i, j + 1) * (1 - tx) + v(i + 1, j + 1) * tx) * tz - BASE_M;
  },
};

// ---- features, grouped by tile
const group = (feats: Feature[]): Map<string, Feature[]> => {
  const m = new Map<string, Feature[]>();
  for (const f of feats) {
    const k = tileKey(f);
    if (!k) continue;
    const l = m.get(k);
    if (l) l.push(f);
    else m.set(k, [f]);
  }
  return m;
};

/** Features that cover several tiles (rivers): every tile their bounding box touches. */
const groupByBox = (feats: Feature[]): Map<string, Feature[]> => {
  const m = new Map<string, Feature[]>();
  for (const f of feats) {
    let x0 = Infinity;
    let x1 = -Infinity;
    let z0 = Infinity;
    let z1 = -Infinity;
    for (const poly of polygonsOf(f)) for (const ring of poly) for (const q of ring) {
      x0 = Math.min(x0, q[0]);
      x1 = Math.max(x1, q[0]);
      z0 = Math.min(z0, q[1]);
      z1 = Math.max(z1, q[1]);
    }
    if (!Number.isFinite(x0)) continue;
    for (let tz = Math.floor(z0 / TILE); tz <= Math.floor(z1 / TILE); tz++) {
      for (let tx = Math.floor(x0 / TILE); tx <= Math.floor(x1 / TILE); tx++) {
        const k = `${tx}_${tz}`;
        const l = m.get(k);
        if (l) l.push(f);
        else m.set(k, [f]);
      }
    }
  }
  return m;
};
console.log('loading BD TOPO cache...');
const buildings = group(load('batiment'));
const water = groupByBox(load('surface_hydrographique'));
const bridges = group(load('troncon_de_route').filter((f) => String(f.props['position_par_rapport_au_sol']) === '1'));
const roadsByTile = new Map<string, Feature[]>();
for (const f of load('troncon_de_route')) {
  const lines = f.type === 'MultiLineString' ? (f.coords as number[][][]) : f.type === 'LineString' ? [f.coords as number[][]] : [];
  const touched = new Set<string>();
  for (const line of lines) {
    // every tile a segment passes through (segments are short; sampling each 100 m is enough)
    for (let i = 0; i + 1 < line.length; i++) {
      const p = proj.toLocal(line[i]![1]!, line[i]![0]!);
      const q = proj.toLocal(line[i + 1]![1]!, line[i + 1]![0]!);
      const n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 100));
      for (let k = 0; k <= n; k++) touched.add(tileOf(p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n).join('_'));
    }
  }
  for (const k of touched) roadsByTile.set(k, [...(roadsByTile.get(k) ?? []), f]);
}
console.log(`  buildings in ${buildings.size} tiles, water in ${water.size}, bridges in ${bridges.size}`);

// ---- landmarks: drop BD TOPO's extruded blocks under them and list where the Blender models go
const landmarks: PlacedLandmark[] = placeLandmarks(loadLandmarkSpecs(), [...buildings.values()].flat(), [...bridges.values()].flat(), ground);
const suppressed = new Set(landmarks.flatMap((l) => l.suppressed));
for (const l of landmarks) console.log(`  landmark ${l.id}: tile ${tileOfPoint(l.pos[0], l.pos[2]).join('_')}, ${l.suppressed.length} blocks dropped`);

// ---- shared wall texture: one plain upper-floor cell of the facade kit atlas (the game's AI-made facade sheet)
const atlas = decodePng(readFileSync(join(ROOT, 'assets/generated/facade_kit/facade_kit.png')));
const sc = atlas.w / 1152;
const wallTex: GlbImage = { name: 'facade_bay', mime: 'image/png', data: encodePng(crop(atlas, 0, 336 * sc, 144 * sc, 128 * sc)) };

const sampler = new OrthoSampler();
function tileTexture(tx: number, tz: number): GlbImage {
  const data = new Uint8Array(TEX * TEX * 4);
  const x0 = tx * TILE;
  const z0 = tz * TILE;
  for (let j = 0; j < TEX; j++) {
    for (let i = 0; i < TEX; i++) {
      const g = proj.toGeo(x0 + ((i + 0.5) * TILE) / TEX, z0 + ((j + 0.5) * TILE) / TEX);
      const [X, Y] = pixelOf(g.lat, g.lon);
      const c = sampler.bilinear(X, Y) ?? [90, 100, 90];
      const o = (j * TEX + i) * 4;
      data[o] = c[0];
      data[o + 1] = c[1];
      data[o + 2] = c[2];
      data[o + 3] = 255;
    }
  }
  return { name: `aerial_${tx}_${tz}`, mime: 'image/jpeg', data: new Uint8Array(jpeg.encode({ data, width: TEX, height: TEX }, 84).data) };
}

// ---- tiles
const a = proj.toLocal(area.maxLat, area.minLon);
const b = proj.toLocal(area.minLat, area.maxLon);
const [tx0, tz0] = tileOf(a[0], a[1]);
const [tx1, tz1] = tileOf(b[0], b[1]);
const mask = areaName === 'paris' ? parisTiles() : null;
const outDir = join(DATA, 'glb', areaName);
mkdirSync(outDir, { recursive: true });
type Entry = { tx: number; tz: number; file: string; buildings: number; tris: number; bytes: number };
let manifest: Entry[] = [];
const total = { buildings: 0, tris: 0, bytes: 0, noHeight: 0 };
const manifestFile = join(outDir, 'manifest.json');
const partial = only !== null || changedOnly;
const previous = partial && existsSync(manifestFile) ? (JSON.parse(readFileSync(manifestFile, 'utf8')) as { tiles: Entry[]; totals: typeof total }) : null;
const redo = new Set<string>(only ?? []);
if (changedOnly) {
  for (const k of water.keys()) redo.add(k);
  for (const l of landmarks) {
    redo.add(tileOfPoint(l.pos[0], l.pos[2]).join('_'));
    for (const id of l.suppressed) {
      const f = [...buildings.values()].flat().find((q) => q.id === id);
      if (f) redo.add(tileKey(f));
    }
  }
}
if (partial) console.log(`rebuilding ${redo.size} tiles`);
const t0 = Date.now();
for (let tz = tz0; tz <= tz1; tz++) {
  for (let tx = tx0; tx <= tx1; tx++) {
    const key = `${tx}_${tz}`;
    if (partial && !redo.has(key)) continue;
    if (mask && !mask.has(key)) continue;
    const { walls, roofs, stats } = buildingPrims(tx, tz, (buildings.get(key) ?? []).filter((f) => !suppressed.has(f.id)), ground, {
      photoRoofs,
      roofColour: (p) => {
        const g = proj.toGeo(p[0], p[1]);
        return sampler.rgb(g.lat, g.lon);
      },
    });
    const prims: Prim[] = [terrainPrim(tx, tz, ground)];
    const images: GlbImage[] = [tileTexture(tx, tz), wallTex];
    if (stats.buildings > 0) {
      walls.image = 1;
      prims.push(walls, roofs);
    }
    const wp = waterPrim(tx, tz, water.get(key) ?? [], ground);
    if (wp) prims.push(wp);
    const bp = bridgePrim(tx, tz, bridges.get(key) ?? [], ground);
    if (bp) prims.push(bp);
    writeFileSync(join(outDir, `tile_${tx}_${tz}.nav.json`), JSON.stringify(navTile(tx, tz, roadsByTile.get(key) ?? [], buildings.get(key) ?? [], ground)));
    const glb = writeGlb(prims, images, { name: `tile_${tx}_${tz}`, translation: [tx * TILE, 0, tz * TILE] }, { copyright: attribution });
    const file = `tile_${tx}_${tz}.glb`;
    writeFileSync(join(outDir, file), glb);
    manifest.push({ tx, tz, file, buildings: stats.buildings, tris: prims.reduce((s, p) => s + p.indices.length / 3, 0), bytes: glb.length });
    total.buildings += stats.buildings;
    total.tris += manifest[manifest.length - 1]!.tris;
    total.bytes += glb.length;
    total.noHeight += stats.noHeight;
    process.stdout.write(`\r  tile ${key}: ${stats.buildings} buildings, ${(glb.length / 1048576).toFixed(1)} MB   (${manifest.length} done)`);
  }
}
if (previous) {
  const fresh = new Set(manifest.map((e) => `${e.tx}_${e.tz}`));
  manifest = [...previous.tiles.filter((e) => !fresh.has(`${e.tx}_${e.tz}`)), ...manifest].sort((p, q) => p.tz - q.tz || p.tx - q.tx);
  total.buildings = manifest.reduce((n, e) => n + e.buildings, 0);
  total.tris = manifest.reduce((n, e) => n + e.tris, 0);
  total.bytes = manifest.reduce((n, e) => n + e.bytes, 0);
  total.noHeight = previous.totals.noHeight;
}
writeFileSync(manifestFile, JSON.stringify({ area: areaName, origin: ORIGIN, baseM: BASE_M, tile: TILE, attribution, tiles: manifest, totals: total, landmarks }, null, 1));
console.log(`\n${manifest.length} tiles, ${total.buildings} buildings (${total.noHeight} without a height in the data), ${(total.tris / 1e6).toFixed(2)} M triangles, ${(total.bytes / 1048576).toFixed(0)} MB, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
