/**
 * Developer screenshots of the garage: one per toy racer (dev or preview server must be running).
 *   npx tsx tools/garage-shot.ts <out-dir> [--url http://127.0.0.1:5173] [--quality high|low]
 * Seeds a save that owns every car, opens the garage and screenshots each car twice on its turntable.
 */
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';

const args = process.argv.slice(2);
const out = args[0];
if (!out) {
  console.error('usage: tools/garage-shot.ts <out-dir> [--url u] [--quality q]');
  process.exit(2);
}
const opt = (name: string, d: string): string => (args.includes(name) ? args[args.indexOf(name) + 1]! : d);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-gl=angle', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await page.addInitScript(() => {
  localStorage.setItem('paname.save', JSON.stringify({ version: 2, points: 9000, vehicles: ['tuktuk', 'montmartre_mini', 'paname_rocket', 'metro_muscle', 'seine_streak'] }));
});
await page.goto(`${opt('--url', 'http://127.0.0.1:5173')}/?debug=1&quality=${opt('--quality', 'high')}&help=0&lang=en&track=02`);
await page.waitForFunction(() => (window as unknown as { __paname?: { ready: boolean } }).__paname?.ready === true, undefined, { timeout: 90_000 });
await page.waitForFunction(() => getComputedStyle(document.getElementById('loading')!).opacity === '0');
await page.waitForFunction(() => document.querySelectorAll('#optTrack .chip').length > 3);
await page.locator('#btnGarage').click();
await page.locator('#garage').waitFor();
for (const [id, name] of [['mini', 'Montmartre Mini'], ['rocket', 'Paname Rocket'], ['muscle', 'Métro Muscle'], ['streak', 'Seine Streak']] as const) {
  await page.locator('#garage .car .name span', { hasText: name }).click();
  const use = page.locator('#garage .car.view .btn');
  if (!(await use.isDisabled())) await use.click(); // equip so the turntable shows it
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${out}/garage_${id}_a.png` });
  await page.waitForTimeout(2600);
  await page.screenshot({ path: `${out}/garage_${id}_b.png` });
  console.log(`${id} done`);
}
console.log(errors.length ? `ERRORS: ${errors.join(' | ')}` : 'no console errors');
await browser.close();
