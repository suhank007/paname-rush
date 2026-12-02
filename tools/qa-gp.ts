/**
 * QA for the Grand Prix with the new cars (dev or preview server must be running): boots a route race, optionally picks a car, runs the countdown
 * and the first seconds, can add heat (police and mounted officers), fire the machine gun, and saves screenshots plus a state line each time.
 *   npx tsx tools/qa-gp.ts <out-prefix> [--car charger] [--route world-paris-seine] [--shots 0,1.2,4] [--heat 90] [--fire] [--rocket] [--throttle 1] [--size 1280x720]
 *     [--cam 0..3] [--back] [--url http://127.0.0.1:5173] [--lang en] [--autopilot] [--look x,y,z,tx,ty,tz]
 * --shots: seconds after the green light at which a PNG is saved (the countdown is run first). Output: <out-prefix>-<seconds>.png
 */
import { chromium } from '@playwright/test';

const args = process.argv.slice(2);
const prefix = args[0];
const opt = (name: string, d: string): string => (args.includes(name) ? args[args.indexOf(name) + 1]! : d);
if (!prefix) {
  console.error('usage: tools/qa-gp.ts <out-prefix> [--car id] [--route id] [--shots 0,1,4] [--heat n] [--fire] [--rocket]');
  process.exit(2);
}
const url = opt('--url', 'http://127.0.0.1:5173');
const size = opt('--size', '1280x720').split('x').map(Number) as [number, number];
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-gl=angle', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: size[0]!, height: size[1]! } });
const problems: string[] = [];
page.on('pageerror', (e) => problems.push(e.message));
page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && problems.push(`${m.type()}: ${m.text()}`));
const route = opt('--route', 'world-paris-seine');
await page.goto(`${url}/?debug=1&quality=${opt('--quality', 'high')}&help=0&splash=0&seed=3&lang=${opt('--lang', 'en')}&track=${route}&start=1`);
type Api = {
  state(): Record<string, unknown>;
  advance(s: number): void;
  input(f: Record<string, unknown> | null): void;
  setCar(id: string): Promise<void>;
  giveHeat(n: number): void;
  setCamera(m: number): void;
  setAutopilot(on: boolean): void;
  freeCam(p: number[] | null, t?: number[]): void;
  lookBack(on: boolean): void;
  copSpots(): { police: number[][]; mounted: number[][] };
};
await page.waitForFunction(() => (window as unknown as { __paname?: { ready: boolean } }).__paname?.ready === true, undefined, { timeout: 180_000 });
await page.waitForFunction(() => getComputedStyle(document.getElementById('loading')!).opacity === '0', undefined, { timeout: 120_000 });
const car = opt('--car', '');
if (car) await page.evaluate((id) => (window as unknown as { __paname: Api }).__paname.setCar(id), car);
await page.evaluate((m) => (window as unknown as { __paname: Api }).__paname.setCamera(m), Number(opt('--cam', '0')));
if (args.includes('--back')) await page.evaluate(() => (window as unknown as { __paname: Api }).__paname.lookBack(true));
if (args.includes('--autopilot')) await page.evaluate(() => (window as unknown as { __paname: Api }).__paname.setAutopilot(true));
const throttle = Number(opt('--throttle', '1'));
await page.evaluate(([th, fire]) => (window as unknown as { __paname: Api }).__paname.input({ throttle: th, fire }), [throttle, false] as [number, boolean]);
await page.evaluate(() => (window as unknown as { __paname: Api }).__paname.advance(2.9)); // the countdown, up to just before green
const heat = Number(opt('--heat', '0'));
if (heat > 0) await page.evaluate((h) => (window as unknown as { __paname: Api }).__paname.giveHeat(h), heat);
const shots = opt('--shots', '0,1.2,4').split(',').map(Number);
let t = 0;
const line = (s: Record<string, unknown>): string => {
  const c = s['combat'] as Record<string, unknown>;
  const p = s['pos'] as { x: number; z: number; h: number };
  return `t=${t.toFixed(1)} pos=${p.x.toFixed(1)},${p.z.toFixed(1)} h=${p.h.toFixed(2)} lat=${Number(s['lat']).toFixed(1)} s=${Number(s['s']).toFixed(0)} impacts=${s['impacts']} ${Number(s['speedKmh']).toFixed(0)}km/h car=${s['vehicle']} wheelie=${Number(s['wheelie']).toFixed(2)} stars=${c['stars']} police=${c['police']} mounted=${c['mounted']} rounds=${c['rounds']} armor=${c['armor']} calls=${s['drawCalls']} tris=${s['triangles']}`;
};
for (const at of shots) {
  const dt = at - t + (t === 0 ? 0.25 : 0);
  if (dt > 0) {
    if (args.includes('--fire') || args.includes('--rocket')) await page.evaluate((f) => (window as unknown as { __paname: Api }).__paname.input({ throttle: 1, fire: f[0], rocket: f[1] }), [args.includes('--fire'), args.includes('--rocket')] as [boolean, boolean]);
    // advance in small steps so the wheelie and the guns animate between frames
    const steps = Math.max(1, Math.round(dt / 0.1));
    for (let i = 0; i < steps; i++) {
      await page.evaluate((d) => (window as unknown as { __paname: Api }).__paname.advance(d), dt / steps);
      await page.waitForTimeout(40);
    }
    t = at + (t === 0 ? 0.25 : 0);
  }
  const copcam = opt('--copcam', '');
  if (copcam) {
    const spots = await page.evaluate(() => (window as unknown as { __paname: Api }).__paname.copSpots());
    const c = (copcam === 'mounted' ? spots.mounted : spots.police)[0];
    if (c) {
      // from the front-left of the unit, a few metres away, looking at it
      const [x, y, z, h] = c as [number, number, number, number];
      const ox = Math.sin(h + 0.6) * 7.5;
      const oz = Math.cos(h + 0.6) * 7.5;
      await page.evaluate((a) => (window as unknown as { __paname: Api }).__paname.freeCam(a.slice(0, 3), a.slice(3, 6)), [x + ox, y + 2.2, z + oz, x, y + 1.0, z]);
    }
  }
  const look = opt('--look', '');
  if (look) {
    const v = look.split(',').map(Number);
    await page.evaluate((a) => (window as unknown as { __paname: Api }).__paname.freeCam(a.slice(0, 3), a.slice(3, 6)), v);
  }
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${prefix}-${at}.png` });
  console.log(line((await page.evaluate(() => (window as unknown as { __paname: Api }).__paname.state())) as Record<string, unknown>));
}
console.log(problems.length ? `console problems:\n${[...new Set(problems)].slice(0, 12).join('\n')}` : 'no console problems');
await browser.close();
