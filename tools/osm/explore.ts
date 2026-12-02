/**
 * Developer utility for choosing a route: fetches (or reads cached) highways for a bbox, lists named streets,
 * and routes between lat/lon waypoints printing the streets used.
 *   npx tsx tools/osm/explore.ts streets <south,west,north,east> [filter]
 *   npx tsx tools/osm/explore.ts route <recipe.json>
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { bboxString, fetchCached, HIGHWAY_QUERY, type BBox } from './overpass';
import { dist, Projection } from './geo';
import { RoadGraph } from './graph';
import { recipeOrigin, resolveWaypoints, type Recipe } from './route';

const [cmd, arg, filter] = process.argv.slice(2);
const cache = (key: string): string => resolve('data/raw/explore', key.replace(/[^0-9a-z]+/gi, '_'));

function parseBBox(s: string): BBox {
  const [south, west, north, east] = s.split(',').map(Number) as [number, number, number, number];
  return { south, west, north, east };
}

if (cmd === 'streets' && arg) {
  const bbox = parseBBox(arg);
  const data = await fetchCached(cache(arg), 'highways', HIGHWAY_QUERY(bbox), false);
  const proj = new Projection((bbox.south + bbox.north) / 2, (bbox.west + bbox.east) / 2);
  const byName = new Map<string, { len: number; lat: number; lon: number; n: number; hw: string }>();
  for (const w of data.elements) {
    const name = w.tags?.['name'];
    if (!name || !w.geometry) continue;
    if (filter && !new RegExp(filter, 'i').test(name)) continue;
    let len = 0;
    for (let i = 0; i + 1 < w.geometry.length; i++) len += dist(proj.toLocal(w.geometry[i]!.lat, w.geometry[i]!.lon), proj.toLocal(w.geometry[i + 1]!.lat, w.geometry[i + 1]!.lon));
    const mid = w.geometry[Math.floor(w.geometry.length / 2)]!;
    const cur = byName.get(name);
    if (cur) {
      cur.len += len;
      cur.n++;
    } else byName.set(name, { len, lat: mid.lat, lon: mid.lon, n: 1, hw: w.tags?.['highway'] ?? '' });
  }
  const rows = [...byName.entries()].filter(([, v]) => v.len > 120).sort((a, b) => b[1].len - a[1].len);
  for (const [name, v] of rows.slice(0, 70)) console.log(`${name.padEnd(42)} ${v.hw.padEnd(12)} ${v.len.toFixed(0).padStart(5)} m  ~(${v.lat.toFixed(5)}, ${v.lon.toFixed(5)})`);
} else if (cmd === 'way' && arg && filter) {
  const bbox = parseBBox(arg);
  const data = await fetchCached(cache(arg), 'highways', HIGHWAY_QUERY(bbox), false);
  const proj = new Projection((bbox.south + bbox.north) / 2, (bbox.west + bbox.east) / 2);
  for (const w of data.elements) {
    if (w.tags?.['name'] !== filter || !w.geometry) continue;
    console.log(`way ${w.id} ${w.tags?.['highway']} oneway=${w.tags?.['oneway'] ?? '-'} lanes=${w.tags?.['lanes'] ?? '-'} width=${w.tags?.['width'] ?? '-'}`);
    let acc = 0;
    let next = 0;
    w.geometry.forEach((g, i) => {
      if (i > 0) acc += dist(proj.toLocal(w.geometry![i - 1]!.lat, w.geometry![i - 1]!.lon), proj.toLocal(g.lat, g.lon));
      if (i === 0 || i === w.geometry!.length - 1 || acc >= next) {
        console.log(`   ${acc.toFixed(0).padStart(5)} m  ${g.lat.toFixed(5)}, ${g.lon.toFixed(5)}`);
        next = acc + 110;
      }
    });
  }
} else if (cmd === 'route' && arg) {
  const recipe = JSON.parse(readFileSync(arg, 'utf8')) as Recipe;
  const wp = recipe.waypoints.filter((w) => w.lat !== undefined && w.lon !== undefined);
  const lats = wp.map((w) => w.lat!);
  const lons = wp.map((w) => w.lon!);
  const bbox: BBox = recipe.bbox ?? { south: Math.min(...lats) - 0.005, north: Math.max(...lats) + 0.005, west: Math.min(...lons) - 0.007, east: Math.max(...lons) + 0.007 };
  const data = await fetchCached(cache(bboxString(bbox)), 'highways', HIGHWAY_QUERY(bbox), false);
  const origin = recipeOrigin(recipe);
  const proj = new Projection(origin.lat, origin.lon);
  const graph = RoadGraph.build(data.elements, proj);
  console.log(`graph: ${graph.nodes.size} nodes, ${graph.ways.length} ways`);
  const { ids: snapped, snapped: info } = resolveWaypoints(recipe, graph, proj);
  snapped.forEach((id, i) => {
    console.log(`waypoint ${i} (${info[i]!.note}): node ${id}, ${info[i]!.offM.toFixed(0)} m from the hint`);
  });
  let total = 0;
  for (let i = 0; i < snapped.length; i++) {
    const a = snapped[i];
    const b = snapped[(i + 1) % snapped.length];
    if (a === null || b === null || a === undefined || b === undefined) continue;
    const path = graph.route(a, b);
    if (!path) {
      console.log(`leg ${i}: NO ROUTE`);
      continue;
    }
    const runs: Array<{ name: string; len: number }> = [];
    let len = 0;
    for (let k = 0; k + 1 < path.length; k++) {
      const e = graph.wayBetween(path[k]!, path[k + 1]!);
      const l = dist(graph.nodes.get(path[k]!)!.p, graph.nodes.get(path[k + 1]!)!.p);
      len += l;
      const name = e?.name ?? '?';
      const last = runs[runs.length - 1];
      if (last && last.name === name) last.len += l;
      else runs.push({ name, len: l });
    }
    total += len;
    console.log(`leg ${i} -> ${(i + 1) % snapped.length}: ${len.toFixed(0)} m via ` + runs.map((r) => `${r.name} (${r.len.toFixed(0)})`).join(' > '));
  }
  console.log(`TOTAL ${total.toFixed(0)} m`);
} else {
  console.log('usage: explore.ts streets <south,west,north,east> [nameRegex] | explore.ts route <recipe.json>');
}
