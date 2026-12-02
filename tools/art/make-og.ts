/**
 * Composes the 1200 x 630 social preview (apps/game/public/og.png): a clean gameplay screenshot, the logo and the title,
 * laid out as HTML and photographed in Chrome so the lettering is real typography.
 *   npx tsx tools/art/make-og.ts <screenshot.png>      (needs apps/game/public/icons/logo-flat.png from make-icons.ts)
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const shotPath = process.argv[2];
if (!shotPath) {
  console.error('usage: tools/art/make-og.ts <screenshot.png>');
  process.exit(2);
}
const pub = join(root, 'apps/game/public');
const b64 = (p: string): string => readFileSync(p).toString('base64');
const html = `<!doctype html><meta charset="utf-8"><style>
  * { box-sizing: border-box; margin: 0; }
  body { width: 1200px; height: 630px; overflow: hidden; position: relative; font-family: ui-rounded, 'Avenir Next', system-ui, sans-serif; color: #efe6d2; background: #141a1f; }
  .bg { position: absolute; inset: 0; background: url(data:image/png;base64,${b64(shotPath)}) center / cover; }
  .shade { position: absolute; inset: 0; background: linear-gradient(90deg, rgba(14,20,24,.94) 0%, rgba(14,20,24,.82) 38%, rgba(14,20,24,0) 72%); }
  .logo { position: absolute; left: 64px; top: 64px; width: 150px; height: 150px; border-radius: 30px; box-shadow: 0 10px 30px rgba(0,0,0,.5); }
  h1 { position: absolute; left: 64px; top: 250px; font-size: 84px; line-height: .95; font-weight: 900; letter-spacing: .02em; text-shadow: 0 4px 18px rgba(0,0,0,.55); }
  h1 span { color: #f2c230; display: block; }
  p { position: absolute; left: 68px; top: 480px; width: 520px; font-size: 30px; line-height: 1.3; font-weight: 700; opacity: .92; }
  .by { position: absolute; right: 48px; bottom: 40px; display: flex; align-items: center; gap: 14px; font-size: 18px; font-weight: 800; letter-spacing: .16em; text-shadow: 0 2px 10px rgba(0,0,0,.7); }
  .by img { width: 54px; height: 54px; border-radius: 12px; }
  .free { position: absolute; left: 68px; top: 560px; font-size: 20px; font-weight: 800; letter-spacing: .14em; color: #f2c230; }
</style>
<div class="bg"></div><div class="shade"></div>
<img class="logo" src="data:image/png;base64,${b64(join(pub, 'icons/logo-flat.png'))}">
<h1>FAST AND<span>NOTORIOUS</span></h1>
<p>Drive a tuk-tuk anywhere in a miniature Paris</p>
<div class="free">FREE · NO INSTALL · EN / FR</div>
<div class="by"><img src="data:image/png;base64,${b64(join(pub, 'brand/bivonix-192.png'))}"><span>A GAME BY BIVONIX STUDIOS</span></div>`;
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.setContent(html);
await page.waitForTimeout(300);
writeFileSync(join(pub, 'og.png'), await page.screenshot({ type: 'png' }));
await browser.close();
console.log('wrote apps/game/public/og.png');
