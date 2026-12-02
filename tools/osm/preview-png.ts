/** Renders data/derived/<id>/preview.svg to PNG with Chrome. Usage: npx tsx tools/osm/preview-png.ts <id> <out.png> */
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';

const [id, out] = process.argv.slice(2);
if (!id || !out) {
  console.error('usage: preview-png.ts <district id> <out.png>');
  process.exit(2);
}
const browser = await chromium.launch({ channel: process.env['PW_CHANNEL'] ?? 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1600, height: 1840 } });
await page.goto('file://' + resolve('data/derived', id, 'preview.svg'));
await page.screenshot({ path: resolve(out), fullPage: false, timeout: 180_000 });
await browser.close();
console.log('wrote', out);
