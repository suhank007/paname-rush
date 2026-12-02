/**
 * Downloads the open data for an area of Paris into data/city/ (cached; safe to re-run).
 *   npx tsx tools/city/fetch.ts --area pilot|paris [--layers] [--ortho] [--elev]     (no flag: all three)
 */
import { unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AREAS, DATA, ORIGIN, TILE, proj } from './config';
import { downloadOrtho, downloadOrthoTiles, orthoTilesFor } from './ortho';
import { boxTouches, ensureOutlines, parisTiles, tileBox, tileKey } from './mask';
import { cellsOf, fetchCell, pool } from './wfs';
import { loadElevations, type GeoPoint } from '../osm/elevation';

const args = process.argv.slice(2);
const areaName = args.includes('--area') ? args[args.indexOf('--area') + 1]! : 'pilot';
const area = AREAS[areaName];
if (!area) throw new Error(`unknown area ${areaName}`);
const all = !args.includes('--layers') && !args.includes('--ortho') && !args.includes('--elev');
// the whole city is limited to the tiles that touch the 20 arrondissements (the bounding box also holds a lot of suburb)
await ensureOutlines();
const tiles = areaName === 'paris' ? parisTiles() : null;
if (tiles) console.log(`Paris mask: ${tiles.size} tiles of ${TILE} m (${((tiles.size * TILE * TILE) / 1e6).toFixed(0)} km2)`);
const LAYERS = ['batiment', 'troncon_de_route', 'surface_hydrographique', 'zone_de_vegetation', 'construction_surfacique'];

if (all || args.includes('--layers')) {
  const cells = cellsOf(area).filter((c) => !tiles || boxTouches(c.box, tiles));
  console.log(`BD TOPO: ${cells.length} cells x ${LAYERS.length} layers`);
  const jobs = cells.flatMap((c) => LAYERS.map((layer) => ({ c, layer })));
  let done = 0;
  const counts: Record<string, number> = {};
  await pool(jobs, 3, async ({ c, layer }) => {
    const feats = await fetchCell(layer, c.box, c.name);
    counts[layer] = (counts[layer] ?? 0) + feats.length;
    if (++done % 10 === 0 || done === jobs.length) console.log(`  ${done}/${jobs.length} cell-layers`);
  });
  console.log('  features (with border duplicates):', counts);
}

if (all || args.includes('--ortho')) {
  console.log('BD ORTHO z18 tiles...');
  const progress = (d: number, t: number): void => console.log(`  ${d}/${t}`);
  const n = tiles
    ? await downloadOrthoTiles(orthoTilesFor([...tiles].map((k) => { const [tx, tz] = k.split('_').map(Number) as [number, number]; return tileBox(tx, tz, 0.0004); }), 18), 18, 6, progress)
    : await downloadOrtho(area, 18, 6, progress);
  console.log(`  ${n} tiles ready`);
}

if (all || args.includes('--elev')) {
  // a 25 m grid over the area, in the city's local frame
  const STEP = 25;
  const a = proj.toLocal(area.maxLat, area.minLon);
  const b = proj.toLocal(area.minLat, area.maxLon);
  const x0 = Math.floor(a[0] / TILE) * TILE;
  const z0 = Math.floor(a[1] / TILE) * TILE;
  const nx = Math.ceil((b[0] - x0) / STEP) + 1;
  const nz = Math.ceil((b[1] - z0) / STEP) + 1;
  // only points near a kept tile are requested; the rest of the rectangle is filled with the mean (never read)
  const near = (x: number, z: number): boolean => {
    if (!tiles) return true;
    const tx = Math.floor(x / TILE);
    const tz = Math.floor(z / TILE);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (tiles.has(tileKey(tx + dx, tz + dz))) return true;
    return false;
  };
  const pts: GeoPoint[] = [];
  const idx: number[] = [];
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      if (!near(x0 + i * STEP, z0 + j * STEP)) continue;
      pts.push(proj.toGeo(x0 + i * STEP, z0 + j * STEP));
      idx.push(j * nx + i);
    }
  }
  console.log(`RGE ALTI: ${pts.length} points of a ${nx} x ${nz} grid (${STEP} m)`);
  // chunked, so a restart resumes (each chunk is cached on its own) and progress is visible; every chunk must come from IGN
  const CHUNK = 6000;
  const data = { source: 'IGN RGE ALTI', attribution: '', values: [] as number[] };
  for (let c = 0; c * CHUNK < pts.length; c++) {
    const file = join(DATA, 'elev_chunks', `${areaName}_${c}.json`);
    const part = await loadElevations(pts.slice(c * CHUNK, (c + 1) * CHUNK), file, false);
    if (part.source !== 'IGN RGE ALTI') {
      unlinkSync(file);
      throw new Error(`chunk ${c} fell back to ${part.source}; not mixing sources. Run again to retry the chunk`);
    }
    data.attribution = part.attribution;
    for (const v of part.values) data.values.push(v);
    console.log(`  elevation ${Math.min(pts.length, (c + 1) * CHUNK)}/${pts.length}`);
  }
  let values = data.values;
  if (tiles) {
    const mean = data.values.reduce((s, v) => s + v, 0) / data.values.length;
    values = new Array<number>(nx * nz).fill(mean);
    idx.forEach((k, n) => (values[k] = data.values[n]!));
  }
  writeFileSync(join(DATA, `elevation_${areaName}.json`), JSON.stringify({ source: data.source, attribution: data.attribution, values }));
  writeFileSync(join(DATA, `elevation_${areaName}.meta.json`), JSON.stringify({ x0, z0, nx, nz, step: STEP, origin: ORIGIN, source: data.source, attribution: data.attribution }));
  const lo = data.values.reduce((m, v) => Math.min(m, v), Infinity);
  const hi = data.values.reduce((m, v) => Math.max(m, v), -Infinity);
  console.log(`  ${data.source}: ${lo.toFixed(1)}..${hi.toFixed(1)} m`);
}
console.log('done');
