/**
 * Which 500 m model tiles belong to the Paris model: every tile that touches the 20 arrondissement outlines (IGN BD TOPO) plus a margin.
 * Used by fetch.ts (what to download) and build.ts (what to build), so the whole-city run does not pull in the suburbs
 * that sit inside the bounding box. The pilot area is a plain rectangle and needs no mask.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DATA, TILE, proj, type Box } from './config';

const OUTLINES = join(DATA, 'raw/arrondissements.json');

/** The 20 outlines (one small WFS request, cached). */
export async function ensureOutlines(): Promise<void> {
  if (existsSync(OUTLINES)) return;
  const url = 'https://data.geopf.fr/wfs/ows?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=BDTOPO_V3:arrondissement_municipal&OUTPUTFORMAT=application/json&CQL_FILTER=code_insee%20LIKE%20%27751%25%27';
  const j = (await (await fetch(url)).json()) as { features: Array<{ properties: Record<string, unknown>; geometry: unknown }> };
  mkdirSync(dirname(OUTLINES), { recursive: true });
  writeFileSync(OUTLINES, JSON.stringify(j.features.map((f) => ({ code: f.properties['code_insee'], name: f.properties['nom_officiel'], geometry: f.geometry }))));
  console.log(`  arrondissement outlines: ${j.features.length}`);
}

type Ring = Array<[number, number]>;

/** Outer rings of all outlines in local metres (x east, z south). */
function rings(): Ring[] {
  const list = JSON.parse(readFileSync(OUTLINES, 'utf8')) as Array<{ geometry: { type: string; coordinates: number[][][][] | number[][][] } }>;
  const out: Ring[] = [];
  for (const f of list) {
    const polys = (f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [f.geometry.coordinates]) as number[][][][];
    for (const poly of polys) out.push(poly[0]!.map(([lon, lat]) => proj.toLocal(lat!, lon!) as [number, number]));
  }
  return out;
}

function inside(x: number, z: number, ring: Ring): boolean {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i]!;
    const [xj, zj] = ring[j]!;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}

export const tileKey = (tx: number, tz: number): string => `${tx}_${tz}`;

/** Tiles (as "tx_tz") that touch Paris, widened by `marginM`. */
export function parisTiles(marginM = 120): Set<string> {
  const rs = rings();
  const keep = new Set<string>();
  const N = 6; // samples per side
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const r of rs) for (const [x, z] of r) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z);
    maxZ = Math.max(maxZ, z);
  }
  for (let tz = Math.floor(minZ / TILE) - 1; tz <= Math.floor(maxZ / TILE) + 1; tz++) {
    for (let tx = Math.floor(minX / TILE) - 1; tx <= Math.floor(maxX / TILE) + 1; tx++) {
      const x0 = tx * TILE - marginM;
      const x1 = (tx + 1) * TILE + marginM;
      const z0 = tz * TILE - marginM;
      const z1 = (tz + 1) * TILE + marginM;
      let hit = false;
      // an outline vertex inside the widened tile (covers thin slivers) ...
      for (const r of rs) {
        if (r.some(([x, z]) => x >= x0 && x <= x1 && z >= z0 && z <= z1)) {
          hit = true;
          break;
        }
      }
      // ... or a sample point of the widened tile inside an outline (covers tiles wholly inside)
      for (let j = 0; j <= N && !hit; j++) {
        for (let i = 0; i <= N && !hit; i++) {
          const x = x0 + ((x1 - x0) * i) / N;
          const z = z0 + ((z1 - z0) * j) / N;
          hit = rs.some((r) => inside(x, z, r));
        }
      }
      if (hit) keep.add(tileKey(tx, tz));
    }
  }
  return keep;
}

/** Lat/lon box of one model tile. */
export function tileBox(tx: number, tz: number, pad = 0): Box {
  const a = proj.toGeo(tx * TILE, tz * TILE);
  const b = proj.toGeo((tx + 1) * TILE, (tz + 1) * TILE);
  return { minLat: Math.min(a.lat, b.lat) - pad, maxLat: Math.max(a.lat, b.lat) + pad, minLon: Math.min(a.lon, b.lon) - pad, maxLon: Math.max(a.lon, b.lon) + pad };
}

/** True when a lat/lon box overlaps any kept tile. */
export function boxTouches(box: Box, tiles: Set<string>): boolean {
  const corners = [proj.toLocal(box.maxLat, box.minLon), proj.toLocal(box.minLat, box.maxLon)];
  const xa = Math.min(corners[0]![0], corners[1]![0]);
  const xb = Math.max(corners[0]![0], corners[1]![0]);
  const za = Math.min(corners[0]![1], corners[1]![1]);
  const zb = Math.max(corners[0]![1], corners[1]![1]);
  for (let tz = Math.floor(za / TILE); tz <= Math.floor(zb / TILE); tz++) {
    for (let tx = Math.floor(xa / TILE); tx <= Math.floor(xb / TILE); tx++) if (tiles.has(tileKey(tx, tz))) return true;
  }
  return false;
}
