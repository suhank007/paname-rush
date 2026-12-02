/**
 * Developer check: does anything in the live scene cover the road? Boots each district in real Chrome, casts rays straight down at
 * the middle and both edges of the road every few metres (window.__paname.lapProbe) and lists the scenery surfaces that sit above the
 * car's wheels, grouped by stretch and mesh. Use tools/shot.ts --s <metres> to look at a stretch.
 *   npx tsx tools/diag-cover.ts <district id ...> [--step 4] [--raw 1300-1320] [--url http://127.0.0.1:5173]
 * Exit code 1 when any district has covered road, so it can gate a build.
 */
import { chromium } from '@playwright/test';

const args = process.argv.slice(2);
const opt = (name: string, d: string): string => (args.includes(name) ? args[args.indexOf(name) + 1]! : d);
const ids = args.filter((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1]!.startsWith('--')));
const url = opt('--url', 'http://127.0.0.1:5173');
const step = Number(opt('--step', '4'));
/** --raw a-b prints every hit for samples between those arc lengths. */
const raw = opt('--raw', '').split('-').map(Number);
if (ids.length === 0) {
  console.error('usage: tools/diag-cover.ts <district id ...> [--step m]');
  process.exit(2);
}

/** A surface this close above the wheels hides the car; higher ones (the start gate, an overpass) are fine to drive under. */
const BURY = 2.4;
type Probe = Array<{ s: number; off: number; carY: number; hits: Array<[string, number, number, string]> }>;
type Api = { lapProbe(step: number): Probe; state(): { phase: string } };
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-gl=angle', '--enable-unsafe-swiftshader'] });
let bad = 0;
for (const id of ids) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto(`${url}/?debug=1&quality=high&help=0&start=1&laps=1&autopilot=1&seed=3&lang=en&track=${id}`);
  await page.waitForFunction(() => (window as unknown as { __paname?: { ready: boolean } }).__paname?.ready === true, undefined, { timeout: 90_000 });
  await page.waitForFunction(() => (window as unknown as { __paname: Api }).__paname.state().phase === 'racing', undefined, { timeout: 30_000 });
  const all = await page.evaluate((st) => (window as unknown as { __paname: Api }).__paname.lapProbe(st), step);
  const overhead = all.filter((p) => p.hits.every((h) => h[1] - p.carY > BURY)).length;
  // keep only the hits that bury the car
  const probe = all
    .map((p) => ({ ...p, hits: p.hits.filter((h) => h[1] - p.carY <= BURY) }))
    .filter((p) => p.hits.length > 0);
  if (raw.length === 2 && Number.isFinite(raw[0])) for (const p of probe) if (p.s >= raw[0]! && p.s <= raw[1]!) console.log(`   raw s=${p.s} off=${p.off} carY=${p.carY}: ${p.hits.map((h) => `${h[0]}@${h[1]} (face up ${h[2]}, colour ${h[3]})`).join(', ')}`);
  // group consecutive samples into stretches
  const stretches: Array<{ from: number; to: number; names: Set<string>; worst: number; n: number }> = [];
  for (const p of probe) {
    const top = Math.max(...p.hits.map((h) => h[1]));
    const last = stretches[stretches.length - 1];
    if (last && p.s - last.to <= step * 2) {
      last.to = p.s;
      last.n++;
      last.worst = Math.max(last.worst, top - p.carY);
      for (const h of p.hits) last.names.add(h[0]);
    } else stretches.push({ from: p.s, to: p.s, names: new Set(p.hits.map((h) => h[0])), worst: top - p.carY, n: 1 });
  }
  const metres = stretches.reduce((a, s) => a + (s.to - s.from + step), 0);
  console.log(`${id}: ${stretches.length === 0 ? 'road clear along the whole lap' : `${stretches.length} stretches bury the car (${metres} m)`}${overhead > 0 ? `; ${overhead} overhead samples (gate, overpasses) ignored` : ''}`);
  for (const s of stretches.slice(0, 12)) console.log(`   s=${s.from}..${s.to}  up to ${s.worst.toFixed(2)} m above the wheels  by: ${[...s.names].slice(0, 5).join(', ')}`);
  if (stretches.length > 0) bad++;
  await page.close();
}
await browser.close();
process.exit(bad > 0 ? 1 : 0);
