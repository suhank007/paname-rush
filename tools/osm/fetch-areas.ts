/** Downloads (and caches) the street network for every area in tools/recipes/areas.json, so route suggestion works offline. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { bboxString, fetchCached, HIGHWAY_QUERY, type BBox } from './overpass';

interface Area {
  arrondissement: number;
  id: string;
  bbox: BBox;
}
const only = process.argv.slice(2);
const areas = JSON.parse(readFileSync(resolve('tools/recipes/areas.json'), 'utf8')) as Area[];
for (const a of areas) {
  if (only.length && !only.includes(a.id) && !only.includes(String(a.arrondissement))) continue;
  const dir = resolve('data/raw/areas', a.id);
  const t0 = Date.now();
  try {
    const r = await fetchCached(dir, 'highways', HIGHWAY_QUERY(a.bbox), false);
    console.log(`${a.id.padEnd(40)} ${r.elements.length} elements (${bboxString(a.bbox)}) ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  } catch (e) {
    console.log(`${a.id.padEnd(40)} FAILED: ${(e as Error).message}`);
  }
}
