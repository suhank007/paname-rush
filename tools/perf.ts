/**
 * Measures frame rate and render cost in real Chrome for every track at both quality levels. Run: npm run perf
 * (needs `npm run preview` running). Draw calls and triangles are sampled all around the lap (the sim is fast-forwarded
 * between samples); frame rate is measured in real time.
 * Honest scope: this measures THIS machine. A 4x CPU throttle approximates a mid-range laptop, but it is not a phone.
 */
import { chromium } from '@playwright/test';

const base = process.env['PERF_URL'] ?? 'http://127.0.0.1:4173';
const tracks = (process.env['PERF_TRACKS'] ?? 'test,08,18').split(',');
type Api = { state(): { fps: number; drawCalls: number; triangles: number }; advance(s: number): void };

const browser = await chromium.launch({ channel: process.env['PW_CHANNEL'] ?? 'chrome', headless: true, args: ['--ignore-gpu-blocklist'] });
for (const track of tracks) {
  for (const quality of ['high', 'low']) {
    for (const rate of quality === 'high' ? [1, 4] : [1]) {
      const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate });
      await page.goto(`${base}/?debug=1&autopilot=1&start=1&laps=3&difficulty=normal&help=0&track=${track}&quality=${quality}`);
      await page.waitForFunction(() => (window as unknown as { __paname?: { ready: boolean } }).__paname?.ready === true, undefined, { timeout: 90_000 });
      await page.waitForTimeout(4500); // countdown
      const fps: number[] = [];
      const calls: number[] = [];
      const tris: number[] = [];
      for (let i = 0; i < 10; i++) {
        await page.waitForTimeout(1200);
        const s = await page.evaluate(() => (window as unknown as { __paname: Api }).__paname.state());
        fps.push(s.fps);
        calls.push(s.drawCalls);
        tris.push(s.triangles);
        await page.evaluate(() => (window as unknown as { __paname: Api }).__paname.advance(9));
      }
      const avg = fps.reduce((a, b) => a + b, 0) / fps.length;
      console.log(
        `${track.padEnd(4)} ${quality.padEnd(4)} cpu x${rate}: ${avg.toFixed(0)} fps (min ${Math.min(...fps).toFixed(0)}) | draw calls ${Math.min(...calls)}-${Math.max(...calls)} | triangles ${Math.round(Math.min(...tris) / 1000)}k-${Math.round(Math.max(...tris) / 1000)}k`,
      );
      await page.close();
    }
  }
}
await browser.close();
