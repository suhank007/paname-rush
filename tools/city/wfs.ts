/** Paged, cached access to the IGN Géoplateforme WFS (BD TOPO). Licence Ouverte 2.0; be gentle: a few requests at a time, retries with back-off. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DATA, type Box } from './config';

export interface Feature {
  id: string;
  props: Record<string, string | number | boolean | null>;
  /** GeoJSON coordinates ([lon, lat, z?]), rounded to 6 decimals (about 0.1 m). */
  coords: unknown;
  type: string;
}

/** Properties worth keeping per layer; the rest of BD TOPO's many attributes only bloat the cache. */
export const KEEP: Record<string, string[]> = {
  batiment: ['hauteur', 'usage_1', 'nombre_d_etages', 'materiaux_de_la_toiture', 'materiaux_des_murs', 'altitude_minimale_sol', 'altitude_maximale_toit', 'construction_legere', 'nature'],
  troncon_de_route: ['nature', 'importance', 'largeur_de_chaussee', 'nombre_de_voies', 'position_par_rapport_au_sol', 'sens_de_circulation', 'nom_collaboratif_gauche', 'vitesse_moyenne_vl'],
  surface_hydrographique: ['nature', 'persistance', 'position_par_rapport_au_sol'],
  zone_de_vegetation: ['nature'],
  construction_surfacique: ['nature'],
  arrondissement_municipal: ['code_insee', 'nom_officiel'],
};

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

async function getJson(url: string, tries = 6): Promise<{ features?: Array<{ id?: string; properties: Record<string, never>; geometry: { type: string; coordinates: unknown } | null }> }> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(90_000) });
      if (res.ok) return (await res.json()) as never;
      last = `HTTP ${res.status}`;
    } catch (e) {
      last = e;
    }
    await sleep(1500 * (i + 1));
  }
  throw new Error(`WFS request failed: ${String(last)}\n${url}`);
}

const round6 = (v: unknown): unknown => (Array.isArray(v) ? v.map(round6) : typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v);

/** One request area: all features of a layer in a box, fetched page by page (stable order by cleabs) and cached on disk. */
export async function fetchCell(layer: string, box: Box, cacheName: string): Promise<Feature[]> {
  const file = join(DATA, 'raw', layer, `${cacheName}.json`);
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')) as Feature[];
  const out: Feature[] = [];
  const PAGE = 1500;
  for (let start = 0; ; start += PAGE) {
    const url =
      `https://data.geopf.fr/wfs/ows?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=BDTOPO_V3:${layer}&OUTPUTFORMAT=application/json` +
      `&SORTBY=cleabs&COUNT=${PAGE}&STARTINDEX=${start}&BBOX=${box.minLat},${box.minLon},${box.maxLat},${box.maxLon},urn:ogc:def:crs:EPSG::4326`;
    const page = await getJson(url);
    const feats = page.features ?? [];
    for (const f of feats) {
      if (!f.geometry) continue;
      const props: Feature['props'] = {};
      for (const k of KEEP[layer] ?? []) props[k] = (f.properties[k] as never) ?? null;
      out.push({ id: String(f.properties['cleabs'] ?? f.id ?? ''), props, coords: round6(f.geometry.coordinates), type: f.geometry.type });
    }
    if (feats.length < PAGE) break;
  }
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(out));
  return out;
}

/** Cells of about 1.1 km x 1.1 km covering a box. */
export const CELL_LAT = 0.01;
export const CELL_LON = 0.015;
export function cellsOf(box: Box): Array<{ name: string; box: Box }> {
  const out: Array<{ name: string; box: Box }> = [];
  for (let i = Math.floor(box.minLat / CELL_LAT); i * CELL_LAT < box.maxLat; i++) {
    for (let j = Math.floor(box.minLon / CELL_LON); j * CELL_LON < box.maxLon; j++) {
      out.push({ name: `${i}_${j}`, box: { minLat: i * CELL_LAT, maxLat: (i + 1) * CELL_LAT, minLon: j * CELL_LON, maxLon: (j + 1) * CELL_LON } });
    }
  }
  return out;
}

/** Runs async jobs with a small concurrency. */
export async function pool<T>(items: T[], n: number, fn: (item: T, i: number) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(
    Array.from({ length: n }, async () => {
      while (next < items.length) {
        const i = next++;
        await fn(items[i]!, i);
      }
    }),
  );
}
