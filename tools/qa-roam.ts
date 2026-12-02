/**
 * QA for free roam in Paris: boots the game on a city map (dev or preview server must be running), optionally teleports the car, drives it with
 * fixed inputs for a while, then prints the state and saves a screenshot.
 *   npx tsx tools/qa-roam.ts <out.png> [--teleport x,z,h] [--advance 5] [--throttle 1] [--steer 0] [--camera 0..3] [--tod morning|sunset|night]
 *     [--size 1366x768] [--quality high|low] [--touch] [--lang fr] [--url http://127.0.0.1:5173] [--world world-centre] [--look x,y,z,tx,ty,tz] [--nohud] [--steps n]
 * --steps n repeats the advance n times and prints the state after each (a drive log).
 */
import { chromium } from '@playwright/test';

const args = process.argv.slice(2);
const out = args[0];
const opt = (name: string, d: string): string => (args.includes(name) ? args[args.indexOf(name) + 1]! : d);
if (!out) {
  console.error('usage: tools/qa-roam.ts <out.png> [--teleport x,z,h] [--advance s] [--throttle t] [--steer s] [--camera n] [--tod t]');
  process.exit(2);
}
const url = opt('--url', 'http://127.0.0.1:5173');
const size = opt('--size', '1280x720').split('x').map(Number) as [number, number];
const touch = args.includes('--touch');
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-gl=angle', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: size[0], height: size[1] }, ...(touch ? { hasTouch: true, isMobile: true, deviceScaleFactor: 2 } : {}) });
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && errors.push(`${m.type()}: ${m.text()}`));
const tod = opt('--tod', '');
await page.goto(`${url}/?debug=1&quality=${opt('--quality', 'high')}&help=0&start=1&seed=3&lang=${opt('--lang', 'en')}&track=${opt('--world', 'world-paris')}${tod ? `&tod=${tod}` : ''}`);
await page.waitForFunction(() => (window as unknown as { __paname?: { ready: boolean } }).__paname?.ready === true, undefined, { timeout: 120_000 });
await page.waitForFunction(() => getComputedStyle(document.getElementById('loading')!).opacity === '0');

type Api = {
  state(): Record<string, unknown>;
  advance(s: number): void;
  input(f: Record<string, unknown> | null): void;
  teleport(x: number, z: number, h: number): Promise<void>;
  setCamera(m: number): void;
  freeCam(p: number[] | null, t?: number[]): void;
};
await page.waitForFunction(() => (window as unknown as { __paname: Api }).__paname.state().roam === true, undefined, { timeout: 60_000 });
const tp = opt('--teleport', '');
if (tp) {
  const [x, z, h] = tp.split(',').map(Number);
  await page.evaluate(([a, b, c]) => (window as unknown as { __paname: Api }).__paname.teleport(a!, b!, c!), [x, z, h]);
}
await page.evaluate((m) => (window as unknown as { __paname: Api }).__paname.setCamera(m), Number(opt('--camera', '0')));
await page.evaluate(([th, st]) => (window as unknown as { __paname: Api }).__paname.input({ throttle: th, steer: st }), [Number(opt('--throttle', '1')), Number(opt('--steer', '0'))] as [number, number]);
const steps = Number(opt('--steps', '1'));
const pick = (s: Record<string, unknown>): string => {
  const p = s['pos'] as { x: number; z: number; h: number };
  const c = s['city'] as { loaded: number; walls: number; triangles: number } | null;
  return `pos ${p.x.toFixed(1)},${p.z.toFixed(1)} h ${p.h.toFixed(2)} y ${(s['y'] as number).toFixed(2)} v ${(s['speedKmh'] as number).toFixed(0)} km/h impacts ${s['impacts']} chunks ${c?.loaded} walls ${c?.walls} tris ${c?.triangles} calls ${s['drawCalls']}`;
};
console.log('start  ', pick(await page.evaluate(() => (window as unknown as { __paname: Api }).__paname.state())));
for (let i = 0; i < steps; i++) {
  await page.evaluate((s) => (window as unknown as { __paname: Api }).__paname.advance(s), Number(opt('--advance', '5')));
  await page.waitForTimeout(150);
  console.log(`step ${i + 1} `, pick(await page.evaluate(() => (window as unknown as { __paname: Api }).__paname.state())));
}
const look = opt('--look', '');
if (look) {
  const v = look.split(',').map(Number);
  await page.evaluate((a) => (window as unknown as { __paname: Api }).__paname.freeCam(a.slice(0, 3), a.slice(3, 6)), v);
  await page.waitForTimeout(300);
}
if (args.includes('--nohud')) await page.addStyleTag({ content: '#hud,#combat,#touch,#titleCard,#landmarkBanner{display:none!important}' });
await page.waitForTimeout(400);
await page.screenshot({ path: out });
const final = (await page.evaluate(() => (window as unknown as { __paname: Api }).__paname.state())) as Record<string, unknown>;
console.log('final  ', pick(final));
console.log(errors.length ? `console problems:\n${[...new Set(errors)].slice(0, 12).join('\n')}` : 'no console problems');
await browser.close();
