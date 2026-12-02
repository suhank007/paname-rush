/**
 * One district, one command. Reproducible: raw OSM responses are cached in data/raw/<id>/ and everything after the
 * download is a pure function of them, so a re-run with --offline produces byte-identical files.
 *
 *   npm run district -- 08            # download (or reuse the cache), bake, validate, write data/derived/<id>/
 *   npm run district -- 08 --offline  # never touch the network
 */
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { bakeDistrict, bakeLayout, type ElevationInput } from './osm/district';
import { loadElevations } from './osm/elevation';
import { layoutPoints } from './osm/terrain';
import { Projection } from './osm/geo';
import { BUILDING_QUERY, FURNITURE_QUERY, HIGHWAY_QUERY, LANDUSE_QUERY, bboxString, fetchCached, osmTimestamp, type BBox } from './osm/overpass';
import { planRoute, type Recipe } from './osm/route';

const args = process.argv.slice(2);
const target = args.find((a) => !a.startsWith('--'));
const offline = args.includes('--offline');
const flat = args.includes('--flat'); // skip elevation (synthetic tests, quick previews)
if (!target) {
  console.error('usage: npm run district -- <arrondissement number | recipe.json> [--offline]');
  process.exit(2);
}
const recipePath = /^\d+[a-z]?$/.test(target) ? resolve('tools/recipes', `${target.padStart(target.length > 2 && /[a-z]$/.test(target) ? 3 : 2, '0')}.json`) : resolve(target);
const recipe = JSON.parse(readFileSync(recipePath, 'utf8')) as Recipe;
const rawDir = resolve('data/raw', recipe.id);
const outDir = resolve('data/derived', recipe.id);
const sha = (s: string | Uint8Array): string => createHash('sha256').update(s).digest('hex');

console.log(`district ${recipe.id} (${recipe.names.en})${offline ? ' [offline]' : ''}`);

// ---- phase 1: streets around the waypoints -> route
const pts = recipe.waypoints.filter((w) => w.lat !== undefined && w.lon !== undefined);
const lats = pts.map((w) => w.lat!);
const lons = pts.map((w) => w.lon!);
const wide: BBox = recipe.bbox ?? { south: Math.min(...lats) - 0.005, north: Math.max(...lats) + 0.005, west: Math.min(...lons) - 0.007, east: Math.max(...lons) + 0.007 };
const exploreDir = resolve('data/raw/explore', bboxString(wide).replace(/[^0-9a-z]+/gi, '_'));
const areaDir = resolve('data/raw/areas', recipe.id);
if (!existsSync(join(rawDir, 'highways.json')) && existsSync(join(areaDir, 'highways.json'))) {
  // the street network downloaded for the route search (same query and bbox when the recipe uses the area's bbox)
  mkdirSync(rawDir, { recursive: true });
  cpSync(join(areaDir, 'highways.json'), join(rawDir, 'highways.json'));
  cpSync(join(areaDir, 'manifest.json'), join(rawDir, 'manifest.json'));
} else if (!existsSync(join(rawDir, 'highways.json')) && existsSync(join(exploreDir, 'highways.json'))) {
  // reuse the download made while choosing the route (same query, same bbox)
  mkdirSync(rawDir, { recursive: true });
  cpSync(join(exploreDir, 'highways.json'), join(rawDir, 'highways.json'));
  const m = JSON.parse(readFileSync(join(exploreDir, 'manifest.json'), 'utf8')) as Record<string, unknown>;
  writeFileSync(join(rawDir, 'manifest.json'), JSON.stringify(m, null, 2));
}
const highwayQuery = HIGHWAY_QUERY(wide);
const highways = await fetchCached(rawDir, 'highways', highwayQuery, offline);
const plan = planRoute(recipe, highways.elements);
console.log(`route: ${plan.length.toFixed(0)} m, min radius ${plan.minRadius.toFixed(1)} m, ${plan.controlPoints.length} control points`);
for (const s of plan.streets.filter((x) => x.len >= 25)) console.log(`  ${s.name.padEnd(36)} ${s.len.toFixed(0)} m`);

// ---- phase 2: everything inside the corridor
const xs = plan.samples.map((p) => p[0]);
const zs = plan.samples.map((p) => p[1]);
const pad = 360;
const proj: Projection = plan.proj;
const corner = (x: number, z: number): { lat: number; lon: number } => proj.toGeo(x, z);
// round outwards to a 0.001 degree grid (about 100 m) so tiny route changes do not invalidate the download cache
const floor3 = (v: number): number => Math.floor(v * 1000) / 1000;
const ceil3 = (v: number): number => Math.ceil(v * 1000) / 1000;
const corridor: BBox = {
  south: floor3(corner(0, Math.max(...zs) + pad).lat),
  north: ceil3(corner(0, Math.min(...zs) - pad).lat),
  west: floor3(corner(Math.min(...xs) - pad, 0).lon),
  east: ceil3(corner(Math.max(...xs) + pad, 0).lon),
};
const qBuildings = BUILDING_QUERY(corridor);
const qLanduse = LANDUSE_QUERY(corridor);
const qFurniture = FURNITURE_QUERY(corridor);
const buildings = await fetchCached(rawDir, 'buildings', qBuildings, offline);
const landuse = await fetchCached(rawDir, 'landuse', qLanduse, offline);
const furniture = await fetchCached(rawDir, 'furniture', qFurniture, offline);

// ---- elevation (IGN RGE ALTI, cached)
let elevation: ElevationInput | undefined;
if (!flat) {
  const routeGeo = plan.controlPoints.map((c) => proj.toGeo(c.p[0], c.p[2]));
  const gridGeo = layoutPoints(bakeLayout(plan), proj);
  const er = await loadElevations(routeGeo, join(rawDir, 'elevation_route.json'), offline);
  const eg = await loadElevations(gridGeo, join(rawDir, 'elevation_grid.json'), offline);
  elevation = { route: er.values, grid: eg.values, source: eg.source === er.source ? eg.source : `${eg.source} + ${er.source}`, attribution: eg.attribution };
  console.log(`elevation: ${eg.source}, ${gridGeo.length} terrain nodes + ${routeGeo.length} route points`);
}

// ---- bake
const result = bakeDistrict(
  recipe,
  plan,
  { highways: highways.elements, buildings: buildings.elements, landuse: landuse.elements, furniture: furniture.elements },
  { osmTimestamp: osmTimestamp(rawDir), queryHashes: { highways: sha(highwayQuery), buildings: sha(qBuildings), landuse: sha(qLanduse), furniture: sha(qFurniture) } },
  elevation,
);

rmSync(join(outDir, 'chunks'), { recursive: true, force: true });
const hash = createHash('sha256');
for (const [name, content] of [...result.files.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
  const p = join(outDir, name);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, content);
  hash.update(name).update(content);
}
const r = result.report;
console.log(`buildings ${r.buildings.built}/${r.buildings.total} (clipped ${r.buildings.clipped}, dropped ${r.buildings.dropped}, mansard ${r.buildings.mansard}, flat ${r.buildings.flat}), roads ${r.roadSegments}, areas ${r.areas}`);
console.log(`props ${JSON.stringify(r.props)}; landmarks ${r.landmarks.map((l) => `${l.id}${l.fromOsm ? '' : '*'}`).join(', ') || '-'}`);
console.log(`chunks ${r.chunks.count}, ${(r.chunks.totalBytes / 1e6).toFixed(2)} MB (largest ${(r.chunks.largestBytes / 1e3).toFixed(0)} KB), track.json ${(r.trackJsonBytes / 1e3).toFixed(0)} KB`);
if (r.elevation) console.log(`elevation: road ${r.elevation.routeMinM}–${r.elevation.routeMaxM} m above sea level (max grade ${r.elevation.maxGradePct} %), terrain ${r.elevation.terrainMinM}–${r.elevation.terrainMaxM} m`);
console.log(`min radius ${r.minRadiusM} m, min separation margin ${r.minSeparationM} m, OSM data ${r.osmTimestamp}`);
for (const w of r.warnings) console.warn(`WARN  ${w}`);
for (const e of r.errors) console.error(`FAIL  ${e}`);
console.log(`output sha256 ${hash.digest('hex')}`);
console.log(`written to ${outDir}`);
console.log(readdirSync(outDir).join(', '));
if (r.errors.length) process.exit(1);
