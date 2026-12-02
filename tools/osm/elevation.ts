/**
 * Ground elevation for the bake. Primary source: IGN RGE ALTI (1 m DTM, Licence Ouverte 2.0) through the Géoplateforme
 * altimetry service; fallback: Copernicus DEM GLO-90 through Open-Meteo (coarse, 90 m). Responses are cached next to the
 * other raw data, keyed by a hash of the requested points, so a bake with --offline never touches the network.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export interface GeoPoint {
  lat: number;
  lon: number;
}

export interface ElevationData {
  source: string;
  attribution: string;
  /** SHA-256 of the requested points (6-decimal lat/lon, in order). */
  hash: string;
  fetched: string;
  values: number[];
}

export const IGN_ATTRIBUTION = 'Elevation: IGN RGE ALTI® via the Géoplateforme (Licence Ouverte 2.0, https://geoservices.ign.fr/rgealti)';
export const COPERNICUS_ATTRIBUTION = 'Elevation: Copernicus DEM GLO-90 via Open-Meteo (https://open-meteo.com), contains modified Copernicus data';

const IGN = 'https://data.geopf.fr/altimetrie/1.0/calcul/alti/rest/elevation.json';
const OPEN_METEO = 'https://api.open-meteo.com/v1/elevation';
const IGN_BATCH = 300; // the service answers HTTP 414 for URLs beyond ~8 KB, so keep a GET to a few hundred points
const OM_BATCH = 100;
const NODATA = -99000;

const r6 = (v: number): string => v.toFixed(6);
const r5 = (v: number): string => v.toFixed(5); // ~1 m, plenty for a 1 m DEM and keeps the URL short
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export const hashPoints = (pts: GeoPoint[]): string => {
  const h = createHash('sha256');
  for (const p of pts) h.update(`${r6(p.lat)},${r6(p.lon)};`);
  return h.digest('hex');
};

async function getJson(url: string, tries = 5): Promise<unknown> {
  let lastErr = '';
  for (let k = 0; k < tries; k++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'paname-rush-bake/0.1 (open-source browser game build tool)' }, signal: AbortSignal.timeout(30_000) });
      if (res.ok) return await res.json();
      lastErr = `HTTP ${res.status}`;
      if (res.status !== 429 && res.status < 500) break;
    } catch (e) {
      lastErr = (e as Error).message;
    }
    await sleep(1500 * (k + 1));
  }
  throw new Error(lastErr || 'request failed');
}

async function ign(pts: GeoPoint[]): Promise<number[]> {
  const out: number[] = [];
  for (let i = 0; i < pts.length; i += IGN_BATCH) {
    const b = pts.slice(i, i + IGN_BATCH);
    // the '|' separators are sent literally: percent-encoding them triples their length and trips the 414
    const url = `${IGN}?lon=${b.map((p) => r5(p.lon)).join('|')}&lat=${b.map((p) => r5(p.lat)).join('|')}&resource=ign_rge_alti_wld&zonly=true`;
    const j = (await getJson(url)) as { elevations?: number[] };
    if (!j.elevations || j.elevations.length !== b.length) throw new Error('IGN returned an unexpected number of elevations');
    out.push(...j.elevations);
    await sleep(150);
  }
  return out;
}

async function openMeteo(pts: GeoPoint[]): Promise<number[]> {
  const out: number[] = [];
  for (let i = 0; i < pts.length; i += OM_BATCH) {
    const b = pts.slice(i, i + OM_BATCH);
    const url = `${OPEN_METEO}?latitude=${b.map((p) => r6(p.lat)).join(',')}&longitude=${b.map((p) => r6(p.lon)).join(',')}`;
    const j = (await getJson(url)) as { elevation?: number[] };
    if (!j.elevation || j.elevation.length !== b.length) throw new Error('Open-Meteo returned an unexpected number of elevations');
    out.push(...j.elevation);
    await sleep(250);
  }
  return out;
}

/** Replaces no-data values by the average of the nearest valid neighbours in the list (grids are row-major, so neighbours are close). */
export function fillNoData(values: number[]): number[] {
  const out = values.slice();
  const bad = (v: number): boolean => !Number.isFinite(v) || v < NODATA;
  if (out.every(bad)) throw new Error('elevation: every value is missing');
  for (let i = 0; i < out.length; i++) {
    if (!bad(out[i]!)) continue;
    let a = i - 1;
    while (a >= 0 && bad(values[a]!)) a--;
    let b = i + 1;
    while (b < values.length && bad(values[b]!)) b++;
    out[i] = a >= 0 && b < values.length ? (values[a]! + values[b]!) / 2 : a >= 0 ? values[a]! : values[b]!;
  }
  return out;
}

/**
 * Elevations (metres above sea level) of the given points. Reads `cacheFile` when it matches the same points; downloads
 * otherwise (unless `offline`, which then throws).
 */
export async function loadElevations(pts: GeoPoint[], cacheFile: string, offline: boolean): Promise<ElevationData> {
  const hash = hashPoints(pts);
  if (existsSync(cacheFile)) {
    const cached = JSON.parse(readFileSync(cacheFile, 'utf8')) as ElevationData;
    if (cached.hash === hash && cached.values.length === pts.length) return cached;
    if (offline) throw new Error(`elevation cache ${cacheFile} does not match the current route; run without --offline`);
  } else if (offline) throw new Error(`no elevation cache at ${cacheFile}; run without --offline`);

  let source = 'IGN RGE ALTI';
  let attribution = IGN_ATTRIBUTION;
  let values: number[];
  try {
    values = await ign(pts);
    const missing = values.filter((v) => !Number.isFinite(v) || v < NODATA).length;
    if (missing > pts.length * 0.2) throw new Error(`IGN has no data for ${missing} of ${pts.length} points`);
  } catch (e) {
    console.warn(`  IGN elevation failed (${(e as Error).message}); falling back to Copernicus GLO-90 via Open-Meteo`);
    values = await openMeteo(pts);
    source = 'Copernicus DEM GLO-90 (Open-Meteo)';
    attribution = COPERNICUS_ATTRIBUTION;
  }
  const data: ElevationData = { source, attribution, hash, fetched: new Date().toISOString(), values: fillNoData(values).map((v) => Math.round(v * 100) / 100) };
  mkdirSync(dirname(cacheFile), { recursive: true });
  writeFileSync(cacheFile, JSON.stringify(data));
  return data;
}
