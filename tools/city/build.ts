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
import { bridgePrim, buildingPrims, polygonsOf, terrainPrim, tileOf, waterPrim, type Ground } from './mesh';
import { OrthoSampler, pixelOf } from './ortho';
import { cellsOf, type Feature } from './wfs';
import { crop, decodePng, encodePng } from '../art/png';

const args = process.argv.slice(2);
const areaName = args.includes('--area') ? args[args.indexOf('--area') + 1]! : 'pilot';
const area = AREAS[areaName]!;
const only = args.includes('--only') ? args[args.indexOf('--only') + 1]!.split(',').map(Number) : null;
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
  let lon = 0;
  let lat = 0;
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
  lon = p[0]!;
  lat = p[1]!;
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
    if (k) m.set(k, [...(m.get(k) ?? []), f]);
  }
  return m;
};
console.log('loading BD TOPO cache...');
const buildings = group(load('batiment'));
const water = group(load('surface_hydrographique'));
const bridges = group(load('troncon_de_route').filter((f) => String(f.props['position_par_rapport_au_sol']) === '1'));
console.log(`  buildings in ${buildings.size} tiles, water in ${water.size}, bridges in ${bridges.size}`);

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
const outDir = join(DATA, 'glb', areaName);
mkdirSync(outDir, { recursive: true });
const manifest: Array<{ tx: number; tz: number; file: string; buildings: number; tris: number; bytes: number }> = [];
const total = { buildings: 0, tris: 0, bytes: 0, noHeight: 0 };
const t0 = Date.now();
for (let tz = tz0; tz <= tz1; tz++) {
  for (let tx = tx0; tx <= tx1; tx++) {
    if (only && (only[0] !== tx || only[1] !== tz)) continue;
    const key = `${tx}_${tz}`;
    const { walls, roofs, stats } = buildingPrims(tx, tz, buildings.get(key) ?? [], ground, {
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
writeFileSync(join(outDir, 'manifest.json'), JSON.stringify({ area: areaName, origin: ORIGIN, baseM: BASE_M, tile: TILE, attribution, tiles: manifest, totals: total }, null, 1));
console.log(`\n${manifest.length} tiles, ${total.buildings} buildings (${total.noHeight} without a height in the data), ${(total.tris / 1e6).toFixed(2)} M triangles, ${(total.bytes / 1048576).toFixed(0)} MB, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
