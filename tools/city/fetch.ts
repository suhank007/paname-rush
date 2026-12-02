/**
 * Downloads the open data for an area of Paris into data/city/ (cached; safe to re-run).
 *   npx tsx tools/city/fetch.ts --area pilot|paris [--layers] [--ortho] [--elev]     (no flag: all three)
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { AREAS, DATA, ORIGIN, TILE, proj } from './config';
import { downloadOrtho } from './ortho';
import { cellsOf, fetchCell, pool } from './wfs';
import { loadElevations, type GeoPoint } from '../osm/elevation';

const args = process.argv.slice(2);
const areaName = args.includes('--area') ? args[args.indexOf('--area') + 1]! : 'pilot';
const area = AREAS[areaName];
if (!area) throw new Error(`unknown area ${areaName}`);
const all = !args.includes('--layers') && !args.includes('--ortho') && !args.includes('--elev');
const LAYERS = ['batiment', 'troncon_de_route', 'surface_hydrographique', 'zone_de_vegetation', 'construction_surfacique'];

if (all || args.includes('--layers')) {
  const cells = cellsOf(area);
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
  // the 20 arrondissement outlines (one small request, not per cell)
  const arr = join(DATA, 'raw/arrondissements.json');
  if (!existsSync(arr)) {
    const url = 'https://data.geopf.fr/wfs/ows?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=BDTOPO_V3:arrondissement_municipal&OUTPUTFORMAT=application/json&CQL_FILTER=code_insee%20LIKE%20%27751%25%27';
    const j = (await (await fetch(url)).json()) as { features: Array<{ properties: Record<string, unknown>; geometry: unknown }> };
    mkdirSync(dirname(arr), { recursive: true });
    writeFileSync(arr, JSON.stringify(j.features.map((f) => ({ code: f.properties['code_insee'], name: f.properties['nom_officiel'], geometry: f.geometry }))));
    console.log(`  arrondissement outlines: ${j.features.length}`);
  }
}

if (all || args.includes('--ortho')) {
  console.log('BD ORTHO z18 tiles...');
  const n = await downloadOrtho(area, 18, 6, (d, t) => console.log(`  ${d}/${t}`));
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
  const pts: GeoPoint[] = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) pts.push(proj.toGeo(x0 + i * STEP, z0 + j * STEP));
  console.log(`RGE ALTI: ${pts.length} points (${nx} x ${nz}, ${STEP} m)`);
  const data = await loadElevations(pts, join(DATA, `elevation_${areaName}.json`), false);
  writeFileSync(join(DATA, `elevation_${areaName}.meta.json`), JSON.stringify({ x0, z0, nx, nz, step: STEP, origin: ORIGIN, source: data.source, attribution: data.attribution }));
  console.log(`  ${data.source}: ${Math.min(...data.values).toFixed(1)}..${Math.max(...data.values).toFixed(1)} m`);
}
console.log('done');
