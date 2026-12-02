/**
 * Re-encodes the facade kit atlases as WebP (Chrome's encoder, no extra dependency): the colour atlas lossy at a high quality
 * (flat illustration, no visible loss), the night-window atlas a little lower (it is flat glow colours). About a fifth of the PNG size, which is most of what a
 * first race downloads.   npx tsx tools/art/to-webp.ts
 */
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const dir = join(root, 'assets/generated/facade_kit');
const jobs: Array<[string, string, number]> = [
  ['facade_kit.png', 'facade_kit.webp', 0.92],
  ['facade_kit_emissive.png', 'facade_kit_emissive.webp', 0.85],
];
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
for (const [src, dst, quality] of jobs) {
  const b64 = readFileSync(join(dir, src)).toString('base64');
  const out = await page.evaluate(
    async ({ b64, quality }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      c.getContext('2d')!.drawImage(img, 0, 0);
      const blob: Blob | null = await new Promise((r) => c.toBlob(r, 'image/webp', quality));
      if (!blob) throw new Error('this browser cannot encode WebP');
      const buf = new Uint8Array(await blob.arrayBuffer());
      let s = '';
      for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      return btoa(s);
    },
    { b64, quality },
  );
  writeFileSync(join(dir, dst), Buffer.from(out, 'base64'));
  console.log(`${dst}: ${(statSync(join(dir, dst)).size / 1024).toFixed(0)} kB (png ${(statSync(join(dir, src)).size / 1024).toFixed(0)} kB)`);
}
await browser.close();
