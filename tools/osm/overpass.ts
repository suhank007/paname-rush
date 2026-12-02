import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** Public Overpass servers, tried in order. The main one is often "at capacity" (HTTP 502/429/504), hence the fallbacks. */
export const ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];

const USER_AGENT = 'paname-rush-pipeline/0.1 (offline game data build; cached; one request per dataset)';

export interface BBox {
  south: number;
  west: number;
  north: number;
  east: number;
}

export type OsmTags = Record<string, string>;

export interface OsmGeomPoint {
  lat: number;
  lon: number;
}

export interface OsmMember {
  type: 'node' | 'way' | 'relation';
  ref: number;
  role: string;
  geometry?: OsmGeomPoint[];
}

export interface OsmElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  nodes?: number[];
  geometry?: OsmGeomPoint[];
  members?: OsmMember[];
  tags?: OsmTags;
}

export interface OverpassResult {
  osm3s?: { timestamp_osm_base?: string };
  remark?: string;
  elements: OsmElement[];
}

interface ManifestEntry {
  name: string;
  queryHash: string;
  sha256: string;
  bytes: number;
  endpoint: string;
  osmTimestamp: string;
  fetchedAt: string;
}

const sha256 = (data: string | Buffer): string => createHash('sha256').update(data).digest('hex');
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export const bboxString = (b: BBox): string => `${b.south.toFixed(6)},${b.west.toFixed(6)},${b.north.toFixed(6)},${b.east.toFixed(6)}`;

function readManifest(dir: string): Record<string, ManifestEntry> {
  const p = join(dir, 'manifest.json');
  if (!existsSync(p)) return {};
  return JSON.parse(readFileSync(p, 'utf8')) as Record<string, ManifestEntry>;
}

/**
 * Returns an Overpass result from the cache (`dir/name.json`) when the query is unchanged, otherwise downloads it
 * (retrying with backoff across mirrors) and stores it with a manifest entry (query hash, sha256, server timestamp).
 * `offline` never touches the network and fails if a dataset is missing.
 */
export async function fetchCached(dir: string, name: string, query: string, offline: boolean): Promise<OverpassResult> {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${name}.json`);
  const manifest = readManifest(dir);
  const queryHash = sha256(query);
  if (existsSync(file) && manifest[name]?.queryHash === queryHash) {
    return JSON.parse(readFileSync(file, 'utf8')) as OverpassResult;
  }
  if (offline) throw new Error(`offline: dataset "${name}" is not cached (or its query changed) in ${dir}`);

  let lastError = 'no attempt made';
  for (let attempt = 0; attempt < 6; attempt++) {
    for (const endpoint of ENDPOINTS) {
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 240_000);
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': USER_AGENT },
          body: new URLSearchParams({ data: query }),
          signal: ctrl.signal,
        });
        clearTimeout(timer);
        const text = await res.text();
        if (!res.ok) {
          lastError = `${endpoint} -> HTTP ${res.status}`;
          continue;
        }
        const json = JSON.parse(text) as OverpassResult;
        if (!Array.isArray(json.elements)) {
          lastError = `${endpoint} -> no elements array`;
          continue;
        }
        if (json.remark && /error|timed out|out of memory/i.test(json.remark)) {
          lastError = `${endpoint} -> ${json.remark}`;
          continue;
        }
        writeFileSync(file, text);
        manifest[name] = {
          name,
          queryHash,
          sha256: sha256(text),
          bytes: Buffer.byteLength(text),
          endpoint,
          osmTimestamp: json.osm3s?.timestamp_osm_base ?? 'unknown',
          fetchedAt: new Date().toISOString(),
        };
        writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2));
        await sleep(1500); // be polite between datasets
        console.log(`  fetched ${name}: ${(Buffer.byteLength(text) / 1e6).toFixed(1)} MB, ${json.elements.length} elements via ${new URL(endpoint).host}`);
        return json;
      } catch (err) {
        lastError = `${endpoint} -> ${err instanceof Error ? err.message : String(err)}`;
      }
    }
    const wait = Math.min(60, 5 * 2 ** attempt);
    console.log(`  ${name}: ${lastError}; retrying in ${wait}s`);
    await sleep(wait * 1000);
  }
  throw new Error(`could not fetch "${name}": ${lastError}`);
}

/** Timestamp of the OSM database the cached data came from (recorded in track provenance). */
export function osmTimestamp(dir: string): string {
  const stamps = Object.values(readManifest(dir)).map((m) => m.osmTimestamp);
  return stamps.sort()[0] ?? 'unknown';
}

export const HIGHWAY_QUERY = (b: BBox): string =>
  `[out:json][timeout:180];way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link|service|pedestrian|footway)$"](${bboxString(b)});out geom;`;

export const BUILDING_QUERY = (b: BBox): string =>
  `[out:json][timeout:240];(way["building"](${bboxString(b)});relation["building"](${bboxString(b)}););out geom;`;

export const LANDUSE_QUERY = (b: BBox): string =>
  `[out:json][timeout:180];(way["leisure"~"^(park|garden|pitch|playground)$"](${bboxString(b)});way["landuse"~"^(grass|recreation_ground|cemetery|forest|village_green)$"](${bboxString(b)});way["natural"~"^(water|wood)$"](${bboxString(b)});way["waterway"="riverbank"](${bboxString(b)});relation["natural"="water"](${bboxString(b)});relation["waterway"="riverbank"](${bboxString(b)});relation["leisure"~"^(park|garden)$"](${bboxString(b)});way["highway"="pedestrian"]["area"="yes"](${bboxString(b)}););out geom;`;

export const FURNITURE_QUERY = (b: BBox): string =>
  `[out:json][timeout:120];(node["natural"="tree"](${bboxString(b)});node["highway"="street_lamp"](${bboxString(b)});node["advertising"="column"](${bboxString(b)});node["amenity"~"^(fountain|drinking_water)$"](${bboxString(b)});node["railway"="subway_entrance"](${bboxString(b)}););out;`;
