/**
 * Builds the favicon and app icons from the logo mark (then run make-og.ts for the 1200 x 630 social preview).
 *   npx tsx tools/art/make-icons.ts <logo.png>
 * The logo came from Higgsfield (docs/ASSET_LOG.md); its transparent corners are filled with the brand green, which is also
 * the background the picture was drawn on, so the icons are full-bleed squares (what iOS and Android expect).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { blank, decodePng, encodePng, resizeArea } from './png';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const [logoPath] = process.argv.slice(2);
if (!logoPath) {
  console.error('usage: tools/art/make-icons.ts <logo.png>');
  process.exit(2);
}
const GREEN: [number, number, number] = [0x2f, 0x4f, 0x3e];
const pub = join(root, 'apps/game/public');
mkdirSync(join(pub, 'icons'), { recursive: true });

const logo = decodePng(readFileSync(logoPath));
// The generator's "transparent" mode left soft holes and dark fringes inside the artwork. The artwork's background is a flat
// green, so: sample that green from solid pixels, then replace every pixel that is not (nearly) opaque, and a 3 px ring around
// them, with it. The result is a full-bleed square with no transparency.
const solid = (x: number, y: number): boolean => logo.data[(y * logo.w + x) * 4 + 3]! >= 250;
let bg: [number, number, number] = [...GREEN];
{
  const samples: Array<[number, number, number]> = [];
  for (let y = Math.floor(logo.h * 0.45); y < Math.floor(logo.h * 0.62); y += 7) {
    for (let x = Math.floor(logo.w * 0.04); x < Math.floor(logo.w * 0.1); x += 7) {
      if (solid(x, y)) samples.push([logo.data[(y * logo.w + x) * 4]!, logo.data[(y * logo.w + x) * 4 + 1]!, logo.data[(y * logo.w + x) * 4 + 2]!]);
    }
  }
  if (samples.length > 0) bg = [0, 1, 2].map((k) => samples.map((c) => c[k]!).sort((a, b) => a - b)[Math.floor(samples.length / 2)]!) as [number, number, number];
}
const holes = new Uint8Array(logo.w * logo.h);
for (let y = 0; y < logo.h; y++) for (let x = 0; x < logo.w; x++) if (!solid(x, y)) holes[y * logo.w + x] = 1;
const ring = new Uint8Array(holes);
const R = 3;
for (let y = 0; y < logo.h; y++) {
  for (let x = 0; x < logo.w; x++) {
    if (!holes[y * logo.w + x]) continue;
    for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) if (x + i >= 0 && y + j >= 0 && x + i < logo.w && y + j < logo.h) ring[(y + j) * logo.w + x + i] = 1;
  }
}
const flat = blank(logo.w, logo.h, [...bg, 255]);
for (let i = 0; i < logo.w * logo.h; i++) if (!ring[i]) flat.data.set(logo.data.subarray(i * 4, i * 4 + 4), i * 4);

for (const [name, size] of [['icon-512.png', 512], ['icon-192.png', 192], ['apple-touch-icon.png', 180], ['favicon-64.png', 64], ['favicon-32.png', 32]] as const) {
  writeFileSync(join(pub, 'icons', name), encodePng(resizeArea(flat, size, size)));
}

writeFileSync(join(pub, 'icons', 'logo-flat.png'), encodePng(resizeArea(flat, 1024, 1024))); // used by make-og.ts
console.log('wrote apps/game/public/icons/*');
