/** Lists the bridge pieces of a baked world nearest a point (a QA helper for free roam): npx tsx tools/world/decks.ts centre 0 0 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { WorldManifestSchema, decodeChunk } from '@paname/shared';

const [name = 'centre', px = '0', pz = '0'] = process.argv.slice(2);
const dir = resolve(import.meta.dirname, '../../data/world', name);
const manifest = WorldManifestSchema.parse(JSON.parse(readFileSync(resolve(dir, 'world.manifest.json'), 'utf8')));
const found: Array<{ d: number; x: number; z: number; h: number; w: number; y: number; len: number }> = [];
for (const c of manifest.chunks) {
  const b = readFileSync(resolve(dir, c.file));
  const col = decodeChunk(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)).collision;
  if (!col) continue;
  for (let k = 0; k < col.decks.length / 7; k++) {
    const o = k * 7;
    const ax = col.decks[o]! + c.x;
    const az = col.decks[o + 1]! + c.z;
    const bx = col.decks[o + 2]! + c.x;
    const bz = col.decks[o + 3]! + c.z;
    const mx = (ax + bx) / 2;
    const mz = (az + bz) / 2;
    found.push({ d: Math.hypot(mx - Number(px), mz - Number(pz)), x: mx, z: mz, h: Math.atan2(bx - ax, bz - az), w: col.decks[o + 4]!, y: (col.decks[o + 5]! + col.decks[o + 6]!) / 2, len: Math.hypot(bx - ax, bz - az) });
  }
}
found.sort((a, b) => a.d - b.d);
for (const f of found.slice(0, 14)) console.log(`d ${f.d.toFixed(0).padStart(4)}  at ${f.x.toFixed(1)},${f.z.toFixed(1)}  heading ${f.h.toFixed(2)}  width ${f.w.toFixed(1)}  len ${f.len.toFixed(1)}  y ${f.y.toFixed(2)}`);
