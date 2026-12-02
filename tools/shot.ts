/**
 * Developer screenshot of a district: boots the game (dev or preview server must be running), races the autopilot for a
 * while and saves a PNG.
 *   npx tsx tools/shot.ts <track> <out.png> [--advance 20 | --s 530] [--look x,y,z,tx,ty,tz] [--camera 0|1|2|3] [--tod morning|sunset|night] [--weather rain] [--url http://127.0.0.1:5173] [--quality high|low] [--vehicle montmartre_mini|paname_rocket|metro_muscle|seine_streak] [--ped] [--ped-look k] [--nohud] [--car-look k] [--query 'action=0&x=1']
 * --car-look k puts the camera 3.2 m behind and above the k-th racer (0..7; the player is 7), looking at the driver.
 * --nohud hides the HUD and overlays (clean shots for the social preview).
 * --size 1366x768 sets the viewport; --touch emulates a phone (touch events, touch controls).
 * --ped-look k puts the camera 3 m from the k-th nearest pedestrian (0 = nearest), looking at them.
 * --ped parks the player at rest on the road beside the next walking pedestrian (to look at the crowd up close).
 */
import { chromium } from '@playwright/test';

const args = process.argv.slice(2);
const track = args[0];
const out = args[1];
const opt = (name: string, d: string): string => (args.includes(name) ? args[args.indexOf(name) + 1]! : d);
if (!track || !out) {
  console.error('usage: tools/shot.ts <track> <out.png> [--advance s] [--camera n] [--tod t] [--weather w] [--url u] [--quality q]');
  process.exit(2);
}
const url = opt('--url', 'http://127.0.0.1:5173');
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-gl=angle', '--enable-unsafe-swiftshader'] });
const size = opt('--size', '1280x720').split('x').map(Number) as [number, number];
const touch = args.includes('--touch');
const page = await browser.newPage({ viewport: { width: size[0], height: size[1] }, ...(touch ? { hasTouch: true, isMobile: true, deviceScaleFactor: 2 } : {}) });
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
const weather = opt('--weather', '');
const vehicle = opt('--vehicle', '');
if (vehicle) {
  // drive a toy racer: seed a save that owns every car and has this one selected
  await page.addInitScript((v) => {
    localStorage.setItem('paname.save', JSON.stringify({ version: 2, points: 9000, vehicle: v, vehicles: ['tuktuk', 'montmartre_mini', 'paname_rocket', 'metro_muscle', 'seine_streak'] }));
  }, vehicle);
}
await page.goto(`${url}/?debug=1&quality=${opt('--quality', 'high')}&help=0&start=1&laps=1&autopilot=1&seed=3&lang=en&track=${track}${weather ? `&weather=${weather}` : ''}${opt('--query', '') ? `&${opt('--query', '')}` : ''}`);
await page.waitForFunction(() => (window as unknown as { __paname?: { ready: boolean } }).__paname?.ready === true, undefined, { timeout: 90_000 });
await page.waitForFunction(() => getComputedStyle(document.getElementById('loading')!).opacity === '0');
type Api = { advance(s: number): void; setNight(t: string): void; setCamera(m: number): void; state(): { phase: string; drawCalls: number; triangles: number } };
await page.waitForFunction(() => (window as unknown as { __paname: Api }).__paname.state().phase === 'racing', undefined, { timeout: 20_000 });
if (args.includes('--ped')) await page.evaluate(() => (window as unknown as { __paname: { parkNextToPed(): void } }).__paname.parkNextToPed());
const carLook = opt('--car-look', '');
if (carLook) {
  const cars = await page.evaluate(() => (window as unknown as { __paname: { carSpots(): number[][] } }).__paname.carSpots());
  const c = cars[Number(carLook)];
  if (c) {
    // behind the car (forward = (sin h, cos h)), a little to its right, above head height
    const fx = Math.sin(c[3]!);
    const fz = Math.cos(c[3]!);
    await page.evaluate(
      (v) => (window as unknown as { __paname: { freeCam(p: number[], t: number[]): void } }).__paname.freeCam(v.slice(0, 3), v.slice(3, 6)),
      [c[0]! - fx * 3.2 - fz * 0.9, c[1]! + 2.1, c[2]! - fz * 3.2 + fx * 0.9, c[0]! + fx * 0.2, c[1]! + 1.25, c[2]! + fz * 0.2],
    );
    await page.waitForTimeout(250); // the cars are still near the grid
  }
}
const tod = opt('--tod', '');
if (tod) await page.evaluate((t) => (window as unknown as { __paname: Api }).__paname.setNight(t), tod);
await page.evaluate((m) => (window as unknown as { __paname: Api }).__paname.setCamera(m), Number(opt('--camera', '0')));
const targetS = Number(opt('--s', '-1'));
if (targetS >= 0) {
  // drive until the player reaches this arc length (the grid starts just behind s = 0, so skip the wrap-around first)
  for (let i = 0; i < 200; i++) {
    await page.evaluate(() => (window as unknown as { __paname: Api }).__paname.advance(0.5));
    const s = await page.evaluate(() => (window as unknown as { __paname: { state(): { s: number } } }).__paname.state().s);
    if (s >= targetS && s < targetS + 150) break;
  }
} else if (!carLook) await page.evaluate((s) => (window as unknown as { __paname: Api }).__paname.advance(s), Number(opt('--advance', '12')));
if (!carLook) await page.waitForTimeout(900);
if (args.includes('--nohud')) await page.addStyleTag({ content: '#hud, .overlay, #osm, #toast { display: none !important; }' });
const pedLook = opt('--ped-look', '');
if (pedLook) {
  const spots = await page.evaluate(() => (window as unknown as { __paname: { pedSpots(): { player: number[]; peds: number[][] } } }).__paname.pedSpots());
  const t = spots.peds[Number(pedLook)];
  if (t) {
    // stand between the pedestrian and the player, a little above head height
    const dx = spots.player[0]! - t[0]!;
    const dz = spots.player[2]! - t[2]!;
    const len = Math.hypot(dx, dz) || 1;
    await page.evaluate(
      (v) => (window as unknown as { __paname: { freeCam(p: number[], t: number[]): void } }).__paname.freeCam(v.slice(0, 3), v.slice(3, 6)),
      [t[0]! + (dx / len) * 3.2, t[1]! + 1.9, t[2]! + (dz / len) * 3.2, t[0]!, t[1]! + 0.95, t[2]!],
    );
    await page.waitForTimeout(600);
  }
}
const look = opt('--look', '');
if (look) {
  const n = look.split(',').map(Number);
  await page.evaluate((v) => (window as unknown as { __paname: { freeCam(p: number[], t: number[]): void } }).__paname.freeCam(v.slice(0, 3), v.slice(3, 6)), n);
  await page.waitForTimeout(600);
}
const st = await page.evaluate(() => (window as unknown as { __paname: Api }).__paname.state());
await page.screenshot({ path: out });
console.log(`${out}: ${st.drawCalls} draw calls, ${st.triangles} triangles${errors.length ? `, ERRORS: ${errors.join(' | ')}` : ''}`);
await browser.close();
