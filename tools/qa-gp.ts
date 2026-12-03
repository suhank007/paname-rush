/**
 * QA for the Grand Prix with the new cars (dev or preview server must be running): boots a route race, optionally picks a car, runs the countdown
 * and the first seconds, can add heat (police and mounted officers), fire the machine gun, and saves screenshots plus a state line each time.
 *   npx tsx tools/qa-gp.ts <out-prefix> [--car charger] [--route world-paris-seine] [--shots 0,1.2,4] [--heat 90] [--armor 20] [--fire] [--rocket] [--boom 14] [--throttle 1] [--size 1280x720] [--touch]
 *     [--cam 0..3] [--tod morning|sunset|night] [--weather clear|rain] [--back] [--url http://127.0.0.1:5173] [--lang en] [--autopilot] [--look x,y,z,tx,ty,tz]
 *     [--sunward h,pitch] [--pair g1,g2] [--shafts 0|1] [--orbit d,h,deg] [--armor n]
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
const touch = args.includes('--touch'); // a phone: touch events and the on-screen buttons
const page = await browser.newPage({ viewport: { width: size[0]!, height: size[1]! }, hasTouch: touch, isMobile: touch });
const problems: string[] = [];
page.on('pageerror', (e) => problems.push(e.message));
page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && problems.push(`${m.type()}: ${m.text()}`));
const route = opt('--route', 'world-paris-seine');
await page.goto(`${url}/?debug=1&quality=${opt('--quality', 'high')}&help=0&splash=0&seed=3&lang=${opt('--lang', 'en')}&tod=${opt('--tod', 'morning')}&weather=${opt('--weather', 'clear')}&post=${opt('--post', '1')}&shafts=${opt('--shafts', '1')}&track=${route}&start=1`);
type Api = {
  state(): Record<string, unknown>;
  advance(s: number): void;
  input(f: Record<string, unknown> | null): void;
  setCar(id: string): Promise<void>;
  giveHeat(n: number): void;
  setArmor(n: number | null): void;
  sunDir(): [number, number, number];
  setShafts(on: boolean, intensity?: number): void;
  setCamera(m: number): void;
  setAutopilot(on: boolean): void;
  freeCam(p: number[] | null, t?: number[]): void;
  lookBack(on: boolean): void;
  boomAhead(dist?: number): void;
  fxSlow(scale: number): void;
  skidInfo(): { quads: number; visible: boolean };
  ambientInfo(): { stats: Record<string, number>; manholes: Array<[number, number, number, boolean]>; flocks: Array<[number, number, number, number]> } | null;
  scrapeDemo(side?: number, batches?: number): void;
  groundAt(x: number, z: number): number;
  probeScreen(nx: number, ny: number): unknown;
  copSpots(): { police: number[][]; mounted: number[][]; bikers: number[][] };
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
// --armor <n>: show the player's car as if it had n armour left (smoke and scorched paint below 45 / 70)
const armorOpt = opt('--armor', '');
if (armorOpt !== '') await page.evaluate((n) => (window as unknown as { __paname: Api }).__paname.setArmor(n), Number(armorOpt));
const shots = opt('--shots', '0,1.2,4').split(',').map(Number);
// --pre <s>: drive that long first (with --autopilot), then brake to a stop, so a burst or a screenshot happens on open road
const pre = Number(opt('--pre', '0'));
if (pre > 0) {
  for (let i = 0; i < Math.round(pre / 0.5); i++) {
    await page.evaluate(() => (window as unknown as { __paname: Api }).__paname.advance(0.5));
    await page.waitForTimeout(30);
  }
  await page.evaluate(() => (window as unknown as { __paname: Api }).__paname.setAutopilot(false));
  await page.evaluate(() => (window as unknown as { __paname: Api }).__paname.input({ throttle: 0, brake: 1 }));
  for (let i = 0; i < 16; i++) {
    await page.evaluate(() => (window as unknown as { __paname: Api }).__paname.advance(0.5));
    await page.waitForTimeout(30);
  }
  await page.evaluate(() => (window as unknown as { __paname: Api }).__paname.input({ throttle: 0, brake: 0 }));
}
// --boom <m>: a rocket burst that far ahead of the car, before the first shot (use --throttle 0 to watch it from the grid)
if (args.includes('--slowfx')) await page.evaluate((k) => (window as unknown as { __paname: Api }).__paname.fxSlow(k), Number(opt('--slowfx', '0.1')));
if (args.includes('--sparks')) await page.evaluate((sd) => (window as unknown as { __paname: Api }).__paname.scrapeDemo(sd, 18), Number(opt('--sparks', '1')));
if (args.includes('--boom')) await page.evaluate((d) => (window as unknown as { __paname: Api }).__paname.boomAhead(d), Number(opt('--boom', '14')));
// --boomcam <m>: watch the burst from that many metres to the side of it, a little above the road
if (args.includes('--boom') && args.includes('--boomcam')) {
  const side = Number(opt('--boomcam', '9'));
  const dist = Number(opt('--boom', '14'));
  await page.evaluate(([d, sd]) => {
    const api = (window as unknown as { __paname: Api }).__paname;
    const p = (api.state() as { pos: { x: number; z: number; h: number } }).pos;
    const bx = p.x + Math.sin(p.h) * d!;
    const bz = p.z + Math.cos(p.h) * d!;
    const by = api.groundAt(bx, bz);
    api.freeCam([bx + Math.cos(p.h) * sd!, by + 3.2, bz - Math.sin(p.h) * sd!], [bx, by + 1.8, bz]);
  }, [dist, side]);
}
// --seek vent|flock|manhole: autopilot until the nearest one is within 85 m ahead, then brake to a stop short of it and hang a camera 6 m from it for the shots (--drive keeps the car going instead; --go pulls away again from rest after braking)
const seek = opt('--seek', '');
let seekCam: number[] | null = null;
if (seek) {
  const kind = seek === 'flock' ? 'flock' : seek === 'manhole' ? 'manhole' : 'vent';
  await page.evaluate(() => (window as unknown as { __paname: Api }).__paname.setAutopilot(true));
  for (let i = 0; i < 160 && !seekCam; i++) {
    await page.evaluate(() => (window as unknown as { __paname: Api }).__paname.advance(0.5));
    await page.waitForTimeout(20);
    const r = await page.evaluate((k) => {
      const api = (window as unknown as { __paname: Api }).__paname;
      const p = (api.state() as { pos: { x: number; z: number; h: number } }).pos;
      const info = api.ambientInfo();
      if (!info) return null;
      const list: Array<[number, number, number?]> = k === 'flock' ? info.flocks.map((f) => [f[0], f[1], f[3]] as [number, number, number?]) : info.manholes.filter((m) => k === 'manhole' || m[3]).map((m) => [m[0], m[2], m[1] + 0.14] as [number, number, number?]);
      let best: [number, number, number?] | null = null;
      let bd = Infinity;
      for (const q of list) {
        // only targets ahead of the car
        const dx = q[0] - p.x;
        const dz = q[1] - p.z;
        const ahead = dx * Math.sin(p.h) + dz * Math.cos(p.h);
        const d = Math.hypot(dx, dz);
        if (ahead > 0 && d < bd) {
          bd = d;
          best = q;
        }
      }
      return best && bd < 85 ? { x: best[0], z: best[1], y: best[2], px: p.x, pz: p.z, h: p.h, d: bd } : null;
    }, kind);
    if (r) {
      // a vent's road height is known; a flock stands on the pavement, which sits a hand's width under the road
      const gy = await page.evaluate(([x, z]) => (window as unknown as { __paname: Api }).__paname.groundAt(x!, z!), [r.x, r.z] as [number, number]);
      const y = r.y ?? gy;
      console.log(`  seek height: ${y.toFixed(2)} (groundAt ${gy.toFixed(2)})`);
      // from the car's side of the target, 8 m off, a little above the ground
      const ux = (r.px - r.x) / r.d;
      const uz = (r.pz - r.z) / r.d;
      const sx = -uz;
      const sz = ux;
      seekCam = [r.x + ux * 4 + sx * 6, y + (kind === 'flock' ? 1.7 : 2.4), r.z + uz * 4 + sz * 6, r.x, y + (kind === 'flock' ? 0.3 : 1.4), r.z];
      console.log(`  seek ${kind}: target ${r.x.toFixed(1)},${r.z.toFixed(1)} ${r.d.toFixed(1)} m ahead of the car`);
      if (!args.includes('--drive')) {
        await page.evaluate(() => (window as unknown as { __paname: Api }).__paname.setAutopilot(false));
        await page.evaluate(() => (window as unknown as { __paname: Api }).__paname.input({ throttle: 0, brake: 1 }));
        for (let k = 0; k < 24; k++) {
          await page.evaluate(() => (window as unknown as { __paname: Api }).__paname.advance(0.25));
          await page.waitForTimeout(20);
          // stop braking the moment the car has stopped (it would reverse)
          if (Number(((await page.evaluate(() => (window as unknown as { __paname: Api }).__paname.state())) as Record<string, unknown>)['speedKmh']) < 3) break;
        }
        await page.evaluate(() => (window as unknown as { __paname: Api }).__paname.input({ throttle: 0, brake: 0 }));
        // --go: pull away again from rest, so the car reaches the target while the camera watches
        if (args.includes('--go')) {
          await page.evaluate(() => (window as unknown as { __paname: Api }).__paname.input(null));
          await page.evaluate(() => (window as unknown as { __paname: Api }).__paname.setAutopilot(true));
        }
      }
    }
  }
  if (!seekCam) console.log(`  seek ${kind}: nothing found within the lap`);
}
let t = 0;
const line = (s: Record<string, unknown>): string => {
  const c = s['combat'] as Record<string, unknown>;
  const p = s['pos'] as { x: number; z: number; h: number };
  return `t=${t.toFixed(1)} pos=${p.x.toFixed(1)},${p.z.toFixed(1)} h=${p.h.toFixed(2)} lat=${Number(s['lat']).toFixed(1)} s=${Number(s['s']).toFixed(0)} impacts=${s['impacts']} ${Number(s['speedKmh']).toFixed(0)}km/h car=${s['vehicle']} wheelie=${Number(s['wheelie']).toFixed(2)} stars=${c['stars']} police=${c['police']} mounted=${c['mounted']} bikers=${c['bikers']} rounds=${c['rounds']} armor=${c['armor']} calls=${s['drawCalls']} tris=${s['triangles']}`;
};
for (const at of shots) {
  const dt = at - t + (t === 0 ? 0.25 : 0);
  if (dt > 0) {
    // --slide <steer>: floor it and throw the car sideways (steering + drift) to lay tyre marks and smoke
    // --wall <steer>: from --slidefrom on, hold that steering at full throttle until the car meets a wall (sparks)
    if (args.includes('--wall') && t >= Number(opt('--slidefrom', '1.5'))) {
      await page.evaluate(() => (window as unknown as { __paname: Api }).__paname.setAutopilot(false));
      await page.evaluate((st) => (window as unknown as { __paname: Api }).__paname.input({ throttle: 1, steer: st }), Number(opt('--wall', '0.3')));
    }
    if (args.includes('--slide') && t >= Number(opt('--slidefrom', '1.5'))) {
      await page.evaluate(() => (window as unknown as { __paname: Api }).__paname.setAutopilot(false));
      await page.evaluate((st) => (window as unknown as { __paname: Api }).__paname.input({ throttle: 1, steer: st, drift: true }), Number(opt('--slide', '0.8')));
    }
    if (args.includes('--fire') || args.includes('--rocket')) await page.evaluate((f) => (window as unknown as { __paname: Api }).__paname.input({ throttle: 1, fire: f[0], rocket: f[1] }), [args.includes('--fire'), args.includes('--rocket')] as [boolean, boolean]);
    // advance in small steps so the wheelie and the guns animate between frames
    const steps = Math.max(1, Math.round(dt / 0.1));
    for (let i = 0; i < steps; i++) {
      await page.evaluate((d) => (window as unknown as { __paname: Api }).__paname.advance(d), dt / steps);
      await page.waitForTimeout(40);
    }
    t = at + (t === 0 ? 0.25 : 0);
  }
  if (args.includes('--probe')) {
    for (const [nx, ny] of [[-0.53, -0.56], [-0.75, -0.85], [-0.2, -0.7], [-0.4, -0.3], [0.4, -0.5]]) {
      console.log(`  probe ${nx},${ny}: ${JSON.stringify(await page.evaluate(([x, y]) => (window as unknown as { __paname: Api }).__paname.probeScreen(x as number, y as number), [nx, ny]))}`);
    }
  }
  const copcam = opt('--copcam', '');
  if (copcam) {
    const spots = await page.evaluate(() => (window as unknown as { __paname: Api }).__paname.copSpots());
    const c = (copcam === 'mounted' ? spots.mounted : copcam === 'bikers' ? spots.bikers : spots.police)[0];
    if (c) {
      // from the front-left of the unit, a few metres away, looking at it
      const [x, y, z, h] = c as [number, number, number, number];
      const ox = Math.sin(h + 0.6) * 7.5;
      const oz = Math.cos(h + 0.6) * 7.5;
      await page.evaluate((a) => (window as unknown as { __paname: Api }).__paname.freeCam(a.slice(0, 3), a.slice(3, 6)), [x + ox, y + 2.2, z + oz, x, y + 1.0, z]);
    }
  }
  // --topcam <h>: look straight down at the car from h metres up (to inspect what the tyres left on the road)
  if (args.includes('--topcam')) {
    const hgt = Number(opt('--topcam', '14'));
    await page.evaluate((hh) => {
      const api = (window as unknown as { __paname: Api }).__paname;
      const p = (api.state() as { pos: { x: number; z: number; h: number } }).pos;
      const y = api.groundAt(p.x, p.z);
      api.freeCam([p.x - Math.sin(p.h) * 3, y + hh, p.z - Math.cos(p.h) * 3], [p.x - Math.sin(p.h) * 3, y, p.z - Math.cos(p.h) * 3 + 0.01]);
    }, hgt);
  }
  // --orbit <dist>,<height>,<angle deg>: a close look at the car from that far, that high above its road, that many degrees round from its nose (90 = its left)
  if (args.includes('--orbit')) {
    const [d, hh, deg] = opt('--orbit', '4,1.2,90').split(',').map(Number) as [number, number, number];
    await page.evaluate(([dd, h2, a]) => {
      const api = (window as unknown as { __paname: Api }).__paname;
      const s = api.state() as { pos: { x: number; z: number; h: number }; y: number };
      const ang = s.pos.h + (a! * Math.PI) / 180;
      api.freeCam([s.pos.x + Math.sin(ang) * dd!, s.y + h2!, s.pos.z + Math.cos(ang) * dd!], [s.pos.x, s.y + 0.5, s.pos.z]);
    }, [d, hh, deg]);
  }
  // --sunward <height>,<pitch deg>: stand a few metres behind the car and look toward the sun, with the sun that many degrees above the middle of the picture
  if (args.includes('--sunward')) {
    const [hh, pitch] = opt('--sunward', '2.5,8').split(',').map(Number) as [number, number];
    await page.evaluate(([h2, pt]) => {
      const api = (window as unknown as { __paname: Api }).__paname;
      const s = api.state() as { pos: { x: number; z: number; h: number }; y: number };
      const d = api.sunDir();
      const hl = Math.hypot(d[0], d[2]);
      const ux = d[0] / hl;
      const uz = d[2] / hl;
      const cam: [number, number, number] = [s.pos.x - ux * 6, s.y + h2!, s.pos.z - uz * 6];
      const elev = Math.asin(d[1]);
      const look = elev - (pt! * Math.PI) / 180; // aim below the sun
      api.freeCam(cam, [cam[0] + ux * Math.cos(look) * 50, cam[1] + Math.sin(look) * 50, cam[2] + uz * Math.cos(look) * 50]);
    }, [hh, pitch]);
  }
  // --frontcam <m>[,<side>]: stand that far ahead of the car (and that far to its side) and look at it (headlights, grille)
  if (args.includes('--frontcam')) {
    const [d, side] = opt('--frontcam', '8').split(',').map(Number) as [number, number | undefined];
    await page.evaluate(([dd, sd]) => {
      const api = (window as unknown as { __paname: Api }).__paname;
      const p = (api.state() as { pos: { x: number; z: number; h: number } }).pos;
      const y = api.groundAt(p.x, p.z);
      const fx = p.x + Math.sin(p.h) * dd! + Math.cos(p.h) * sd!;
      const fz = p.z + Math.cos(p.h) * dd! - Math.sin(p.h) * sd!;
      api.freeCam([fx, y + 1.5, fz], [p.x + Math.sin(p.h) * 4, y + 0.5, p.z + Math.cos(p.h) * 4]);
    }, [d, side ?? 2.2]);
  }
  if (seekCam) await page.evaluate((a) => (window as unknown as { __paname: Api }).__paname.freeCam(a.slice(0, 3) as [number, number, number], a.slice(3, 6) as [number, number, number]), seekCam);
  if (args.includes('--ambient')) console.log(`  ambient: ${JSON.stringify((await page.evaluate(() => (window as unknown as { __paname: Api }).__paname.ambientInfo()))?.stats)}`);
  const look = opt('--look', '');
  if (look) {
    const v = look.split(',').map(Number);
    await page.evaluate((a) => (window as unknown as { __paname: Api }).__paname.freeCam(a.slice(0, 3), a.slice(3, 6)), v);
  }
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${prefix}-${at}.png` });
  // --pair [gains]: the same view again without the light shafts, and with each brightness in the list (default: just the off shot)
  if (args.includes('--pair')) {
    // each entry is a brightness, e.g. --pair 0.3,0.6
    const gains = opt('--pair', '').split(',').filter((x) => x !== '' && !x.startsWith('--'));
    await page.evaluate(() => (window as unknown as { __paname: Api }).__paname.setShafts(false));
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${prefix}-${at}-noshafts.png` });
    for (const g of gains) {
      await page.evaluate((k) => (window as unknown as { __paname: Api }).__paname.setShafts(true, k), Number(g));
      await page.waitForTimeout(250);
      await page.screenshot({ path: `${prefix}-${at}-g${g}.png` });
    }
    await page.evaluate(() => (window as unknown as { __paname: Api }).__paname.setShafts(true));
  }
  const dom = await page.evaluate(() => ({ callouts: [...document.querySelectorAll('.callout')].map((e) => e.textContent), tased: document.getElementById('taseFrame')?.classList.contains('on') ?? false, siren: document.getElementById('sirenWash')?.style.opacity ?? '' }));
  console.log(`  dom: callouts=${JSON.stringify(dom.callouts)} tased=${dom.tased} siren=${dom.siren}`);
  if (args.includes('--slide')) console.log(`  skids: ${JSON.stringify(await page.evaluate(() => (window as unknown as { __paname: Api }).__paname.skidInfo()))}`);
  console.log(line((await page.evaluate(() => (window as unknown as { __paname: Api }).__paname.state())) as Record<string, unknown>));
}
console.log(problems.length ? `console problems:\n${[...new Set(problems)].slice(0, 12).join('\n')}` : 'no console problems');
await browser.close();
