/**
 * QA: every car drives a full lap of a Paris route with the autopilot (dev or preview server must be running); reports the lap time, the number of
 * wall impacts and whether the car finished. A wide car on a narrow street shows up here as impacts or a stall.
 *   npx tsx tools/qa-lap.ts [--cars daytona,ice] [--route world-paris-seine] [--max 400] [--url http://127.0.0.1:5173]
 */
import { chromium } from '@playwright/test';

const args = process.argv.slice(2);
const opt = (name: string, d: string): string => (args.includes(name) ? args[args.indexOf(name) + 1]! : d);
const url = opt('--url', 'http://127.0.0.1:5173');
const route = opt('--route', 'world-paris-seine');
const maxS = Number(opt('--max', '400'));
const cars = opt('--cars', 'chevelle,charger,eclipse,evo,supra,r34,daytona,offroad,ice').split(',');
type Api = { state(): Record<string, unknown>; advance(s: number): void; setCar(id: string): Promise<void>; setAutopilot(on: boolean): void };
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-gl=angle', '--enable-unsafe-swiftshader'] });
for (const car of cars) {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  await page.goto(`${url}/?debug=1&quality=low&help=0&splash=0&seed=3&laps=1&track=${route}&start=1&action=0`);
  await page.waitForFunction(() => (window as unknown as { __paname?: { ready: boolean } }).__paname?.ready === true, undefined, { timeout: 180_000 });
  await page.waitForFunction(() => getComputedStyle(document.getElementById('loading')!).opacity === '0', undefined, { timeout: 120_000 });
  await page.evaluate((id) => (window as unknown as { __paname: Api }).__paname.setCar(id), car);
  await page.evaluate(() => (window as unknown as { __paname: Api }).__paname.setAutopilot(true));
  let t = 0;
  let st: Record<string, unknown> = {};
  while (t < maxS) {
    await page.evaluate(() => (window as unknown as { __paname: Api }).__paname.advance(10));
    await page.waitForTimeout(60);
    t += 10;
    st = (await page.evaluate(() => (window as unknown as { __paname: Api }).__paname.state())) as Record<string, unknown>;
    if (st['ui'] === 'finished' || Number(st['laps']) >= 1 && st['phase'] === 'finished') break;
    const racers = st['racers'] as Array<{ name: string; finished: boolean }>;
    if (racers.some((r) => r.name === '' && r.finished)) break;
  }
  const racers = st['racers'] as Array<{ name: string; finished: boolean; time: number | null; position: number }>;
  const me = racers.find((r) => r.name === '' || r.name === 'YOU') ?? racers[racers.length - 1]!;
  console.log(`${car.padEnd(9)} finished=${me.finished} time=${me.time?.toFixed(1) ?? '-'}s  impacts=${st['impacts']}  progress=${Number(st['progress']).toFixed(0)} m  position=${me.position}  ${problems.length ? 'ERRORS ' + problems.join(' | ') : ''}`);
  await page.close();
}
await browser.close();
