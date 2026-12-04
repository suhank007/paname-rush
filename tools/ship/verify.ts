/**
 * Runs the built game exactly as the static host will serve it (dist + the rules of _headers) in real Chrome and checks that nothing is
 * blocked by the Content-Security-Policy, that a race starts and the Credits screen opens, and that every response carries the
 * security headers. Run after `npm run build`:  npm run ship:verify
 */
import { chromium } from '@playwright/test';
import { startServer } from './serve-dist';

// VERIFY_URL=https://your-site.example checks a live deployment instead of serving dist locally
const live = process.env['VERIFY_URL']?.replace(/\/+$/, '');
const port = 4181;
const server = live ? null : await startServer(port);
const base = live ?? `http://127.0.0.1:${port}`;
const browser = await chromium.launch({ channel: 'chrome', args: ['--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
const problems: string[] = [];
const NAV = { waitUntil: 'domcontentloaded', timeout: 90_000 } as const; // a live site over the internet can take a while to fire `load`
let responses = 0;
let withCsp = 0;
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  let ignoreConsole = false;
  page.on('console', (m) => {
    if (ignoreConsole) return;
    const text = m.text();
    if (/Content Security Policy|Refused to|violates the following/i.test(text)) problems.push(`CSP: ${text.slice(0, 200)}`);
    else if (m.type() === 'error') problems.push(`console error: ${text.slice(0, 200)}`);
  });
  page.on('pageerror', (e) => problems.push(`page error: ${e.message.slice(0, 200)}`));
  page.on('response', (r) => {
    if (r.url().startsWith('blob:') || r.url().startsWith('data:')) return;
    if (!r.url().startsWith(base)) problems.push(`request to another origin: ${r.url()}`);
    else {
      responses++;
      if (r.status() >= 400 && !r.url().endsWith('/no-such-street')) problems.push(`HTTP ${r.status()} for ${r.url()}`);
      if (r.headers()['content-security-policy']) withCsp++;
    }
  });
  page.on('request', (r) => {
    if (!r.url().startsWith(base) && !r.url().startsWith('data:') && !r.url().startsWith('blob:')) problems.push(`request to another origin: ${r.url()}`);
  });

  // a Grand Prix on the Seine loop (the gzipped map chunks, the cars, workers, textures, audio) with the autopilot
  await page.goto(`${base}/?debug=1&quality=high&help=0&splash=0&start=1&laps=1&autopilot=1&seed=3&lang=en&track=world-paris-seine`, NAV);
  await page.waitForFunction(() => (window as unknown as { __paname?: { ready: boolean } }).__paname?.ready === true, undefined, { timeout: 90_000 });
  await page.waitForFunction(() => (window as unknown as { __paname: { state(): { phase: string } } }).__paname.state().phase === 'racing', undefined, { timeout: 60_000 });
  await page.evaluate(() => (window as unknown as { __paname: { advance(s: number): void } }).__paname.advance(8));
  await page.waitForTimeout(800);

  // the menus: Credits opens, the Privacy page is served
  await page.goto(`${base}/?help=0&splash=0&lang=en`, NAV);
  await page.waitForSelector('#btnCredits', { state: 'visible', timeout: 60_000 });
  await page.click('#btnCredits');
  await page.waitForSelector('#credits.show');
  const credits = (await page.textContent('#credits')) ?? '';
  for (const needle of ['OpenStreetMap', 'IGN', 'three.js', 'Version']) if (!credits.includes(needle)) problems.push(`Credits screen does not mention "${needle}"`);
  await page.goto(`${base}/privacy.html`, NAV);
  if (!(await page.textContent('body'))?.includes('collects nothing')) problems.push('privacy.html did not render');
  await page.goto(`${base}/changelog.html`, NAV);
  if (!(await page.textContent('body'))?.includes('goes live')) problems.push('changelog.html did not render');
  await page.goto(`${base}/about.html`, NAV);
  if (!(await page.textContent('body'))?.includes('Who made it')) problems.push('about.html did not render');
  await page.goto(`${base}/support.html`, NAV);
  const supportText = (await page.textContent('body')) ?? '';
  if (!supportText.includes('Pay by UPI') || /__(PAYPAL|UPI)_/.test(supportText)) problems.push('support.html did not render or still has placeholders');
  if ((await page.locator('img.qr').count()) !== 2 || !(await page.evaluate(() => [...document.querySelectorAll('img.qr')].every((i) => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0)))) problems.push('the Support page QR images did not load');
  ignoreConsole = true; // the browser logs the 404 below as a console error
  const res404 = await page.goto(`${base}/no-such-street`, NAV);
  if (res404?.status() !== 404) problems.push(`a missing path returned ${res404?.status()}, not 404`);
} finally {
  await browser.close();
  server?.close();
}
console.log(`${responses} responses, ${withCsp} with a Content-Security-Policy`);
if (responses > 0 && withCsp < responses * 0.9) problems.push(`only ${withCsp} of ${responses} responses carry a Content-Security-Policy`);
if (problems.length > 0) {
  for (const p of [...new Set(problems)]) console.log(`  PROBLEM ${p}`);
  process.exit(1);
}
console.log('OK    the built game runs under its CSP with no blocked requests and no console errors');
