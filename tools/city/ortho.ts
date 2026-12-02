/** IGN BD ORTHO aerial photographs (Licence Ouverte 2.0) through the Géoplateforme WMTS: download, cache, decode and sample. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import jpeg from 'jpeg-js';
import { DATA, type Box } from './config';
import { pool } from './wfs';

export const ZOOM = 18; // 0.39 m per pixel at Paris's latitude
const N = (z: number): number => 2 ** z;

/** Web-Mercator pixel position (at zoom z, 256 px tiles) of a lat/lon. */
export function pixelOf(lat: number, lon: number, z = ZOOM): [number, number] {
  const n = N(z) * 256;
  const s = Math.sin((lat * Math.PI) / 180);
  return [((lon + 180) / 360) * n, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n];
}

export function tileRange(box: Box, z = ZOOM): { x0: number; x1: number; y0: number; y1: number } {
  const a = pixelOf(box.maxLat, box.minLon, z);
  const b = pixelOf(box.minLat, box.maxLon, z);
  return { x0: Math.floor(a[0] / 256), x1: Math.floor(b[0] / 256), y0: Math.floor(a[1] / 256), y1: Math.floor(b[1] / 256) };
}

const file = (x: number, y: number, z = ZOOM): string => join(DATA, 'ortho', String(z), `${x}_${y}.jpg`);

async function download(x: number, y: number, z: number): Promise<void> {
  const f = file(x, y, z);
  if (existsSync(f)) return;
  const url = `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=ORTHOIMAGERY.ORTHOPHOTOS&STYLE=normal&FORMAT=image/jpeg&TILEMATRIXSET=PM&TILEMATRIX=${z}&TILEROW=${y}&TILECOL=${x}`;
  for (let i = 0; i < 6; i++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
      if (res.ok) {
        mkdirSync(join(DATA, 'ortho', String(z)), { recursive: true });
        writeFileSync(f, Buffer.from(await res.arrayBuffer()));
        return;
      }
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 1200 * (i + 1)));
  }
  throw new Error(`ortho tile ${z}/${x}/${y} failed`);
}

export async function downloadOrtho(box: Box, z = ZOOM, concurrency = 6, onProgress?: (done: number, total: number) => void): Promise<number> {
  const r = tileRange(box, z);
  const list: Array<[number, number]> = [];
  for (let y = r.y0; y <= r.y1; y++) for (let x = r.x0; x <= r.x1; x++) list.push([x, y]);
  return downloadOrthoTiles(list, z, concurrency, onProgress);
}

/** The z-level tiles covering the given lat/lon boxes, without duplicates. */
export function orthoTilesFor(boxes: Box[], z = ZOOM): Array<[number, number]> {
  const seen = new Set<string>();
  const list: Array<[number, number]> = [];
  for (const box of boxes) {
    const r = tileRange(box, z);
    for (let y = r.y0; y <= r.y1; y++) {
      for (let x = r.x0; x <= r.x1; x++) {
        const k = `${x}_${y}`;
        if (!seen.has(k)) {
          seen.add(k);
          list.push([x, y]);
        }
      }
    }
  }
  return list;
}

export async function downloadOrthoTiles(list: Array<[number, number]>, z = ZOOM, concurrency = 6, onProgress?: (done: number, total: number) => void): Promise<number> {
  let done = 0;
  await pool(list, concurrency, async ([x, y]) => {
    await download(x, y, z);
    done++;
    if (onProgress && done % 100 === 0) onProgress(done, list.length);
  });
  return list.length;
}

/** Decoded tiles with a small cache; samples bilinear RGB at a lat/lon. */
export class OrthoSampler {
  private readonly cache = new Map<string, Uint8Array | null>();
  constructor(private readonly z = ZOOM) {}

  private tile(x: number, y: number): Uint8Array | null {
    const k = `${x}_${y}`;
    if (this.cache.has(k)) {
      const v = this.cache.get(k)!;
      this.cache.delete(k); // refresh (Map keeps insertion order: this is the LRU)
      this.cache.set(k, v);
      return v;
    }
    let data: Uint8Array | null = null;
    const f = file(x, y, this.z);
    if (existsSync(f)) data = jpeg.decode(readFileSync(f), { useTArray: true, formatAsRGBA: true }).data;
    this.cache.set(k, data);
    if (this.cache.size > 400) this.cache.delete(this.cache.keys().next().value as string);
    return data;
  }

  private px(X: number, Y: number): [number, number, number] | null {
    const t = this.tile(Math.floor(X / 256), Math.floor(Y / 256));
    if (!t) return null;
    const i = (((Y % 256) | 0) * 256 + ((X % 256) | 0)) * 4;
    return [t[i]!, t[i + 1]!, t[i + 2]!];
  }

  /** Nearest-pixel RGB at a lat/lon (cheap), or null where there is no photo. */
  rgb(lat: number, lon: number): [number, number, number] | null {
    const [X, Y] = pixelOf(lat, lon, this.z);
    return this.px(Math.floor(X), Math.floor(Y));
  }

  /** Bilinear RGB at fractional pixel coordinates; falls back to nearest at tile edges. */
  bilinear(X: number, Y: number): [number, number, number] | null {
    const x0 = Math.floor(X - 0.5);
    const y0 = Math.floor(Y - 0.5);
    const fx = X - 0.5 - x0;
    const fy = Y - 0.5 - y0;
    const a = this.px(x0, y0);
    const b = this.px(x0 + 1, y0);
    const c = this.px(x0, y0 + 1);
    const d = this.px(x0 + 1, y0 + 1);
    if (!a || !b || !c || !d) return a ?? b ?? c ?? d;
    return [0, 1, 2].map((k) => a[k]! * (1 - fx) * (1 - fy) + b[k]! * fx * (1 - fy) + c[k]! * (1 - fx) * fy + d[k]! * fx * fy) as [number, number, number];
  }
}
