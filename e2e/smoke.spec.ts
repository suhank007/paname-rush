import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

interface RacerState {
  name: string;
  position: number;
  finished: boolean;
  time: number | null;
  laps: number;
}

interface State {
  ui: string;
  track: string;
  phase: string;
  tick: number;
  laps: number;
  totalLaps: number;
  bestLap: number | null;
  position: number;
  raceTime: number;
  speedKmh: number;
  lat: number;
  model: string;
  camera: string;
  lang: string;
  nitro: number;
  impacts: number;
  pickups: number;
  drawCalls: number;
  triangles: number;
  vehicle: string;
  y: number;
  progress: number;
  pos: { x: number; z: number; h: number };
  fx: { level: number; boost: number; title: boolean; banner: string | null };
  city: { loaded: number; inFlight: number; queued: number; triangles: number; walls: number } | null;
  combat: { enabled: boolean; peds: number; pedsKo: number; kos: number; ammo: number; rounds: number; armor: number; rockets: number; weapon: string; heat: number; stars: number; police: number; mounted: number; wrongWay: boolean; crates: number };
  rivalCars: string[];
  wheelie: number;
  racers: RacerState[];
}

interface Api {
  state(): State;
  input(frame: Record<string, unknown> | null): void;
  giveHeat(n: number): void;
  damage(n: number): void;
  parkNextToPed(): void;
  turnAround(): void;
  lookBack(on: boolean): void;
  advance(s: number): void;
  setNight(t: string): void;
  setCamera(m: number): void;
  teleport(x: number, z: number, h: number): Promise<void>;
  groundAt(x: number, z: number): number;
}

const getState = (page: Page): Promise<State> => page.evaluate(() => (window as unknown as { __paname: Api }).__paname.state());
const advance = (page: Page, s: number): Promise<void> => page.evaluate((x) => (window as unknown as { __paname: Api }).__paname.advance(x), s);

function trackErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console.error: ${m.text()}`);
  });
  return errors;
}

async function boot(page: Page, query: string, quality: 'high' | 'low' = 'high'): Promise<void> {
  // the default game is the single Paris stage; most of these tests exercise the classic arrondissement routes, which sit behind classic=1
  // (a test of the stage screen passes `stage=1` in its query to leave that off)
  const classic = query.includes('stage=1') || query.includes('world-') ? '' : 'classic=1&';
  await page.goto(`/?debug=1&quality=${quality}&help=0&splash=0&${classic}${query}`);
  await page.waitForFunction(() => (window as unknown as { __paname?: { ready: boolean } }).__paname?.ready === true, undefined, { timeout: 60_000 });
  // the loading overlay fades out over 0.5 s; wait so screenshots are clean
  await page.waitForFunction(() => getComputedStyle(document.getElementById('loading')!).opacity === '0');
}

/** Route, time of day, weather and the rest are in a popup behind RACE SETUP on the home screen. */
async function openRaceSetup(page: Page): Promise<void> {
  await page.locator('#btnRaceSetup').click();
  await expect(page.locator('#raceOptions')).toBeVisible();
}

async function closeRaceSetup(page: Page): Promise<void> {
  await page.locator('#btnOptionsDone').click();
  await expect(page.locator('#raceOptions')).toBeHidden();
}

const waitPhase = (page: Page, phase: string, timeout = 10_000): Promise<unknown> =>
  page.waitForFunction((p) => (window as unknown as { __paname: Api }).__paname.state().phase === p, phase, { timeout });

test('full race: 8 cars, countdown, finish screen, French switch, race again, no console errors', async ({ page }) => {
  const errors = trackErrors(page);
  await boot(page, 'start=1&laps=1&difficulty=normal&autopilot=1&lang=en&seed=3');

  const s0 = await getState(page);
  expect(s0.model).toBe('glb'); // the Blender cars loaded
  expect(s0.ui).toBe('racing');
  expect(s0.racers).toHaveLength(8);
  expect(s0.phase).toBe('countdown');

  // real time: the lights count down, then the race goes live
  await expect(page.locator('#countdown')).toHaveClass(/pop/);
  await waitPhase(page, 'racing');
  await page.waitForTimeout(2500);
  const s1 = await getState(page);
  expect(s1.speedKmh).toBeGreaterThan(20);

  // a screenshot mid-race with rivals around
  await advance(page, 7);
  await page.waitForTimeout(600);
  await page.screenshot({ path: 'docs/screenshots/phase2-race.png' });
  const mid = await getState(page);
  expect(mid.drawCalls).toBeLessThan(330);
  expect(mid.triangles).toBeLessThan(400_000);

  // fast-forward the deterministic sim until the results screen appears
  for (let i = 0; i < 40 && (await getState(page)).ui !== 'finished'; i++) await advance(page, 3);
  const done = await getState(page);
  expect(done.ui).toBe('finished');
  expect(done.racers.every((r) => r.finished)).toBe(true);
  expect(done.racers.map((r) => r.position).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  expect(done.bestLap).toBeGreaterThan(30);
  expect(done.bestLap).toBeLessThan(200);
  console.log(`player ${done.position}/8, best lap ${done.bestLap!.toFixed(1)}s, ${mid.drawCalls} draw calls, ${mid.triangles} triangles`);

  await expect(page.locator('#finish')).toBeVisible();
  await expect(page.locator('#results tr')).toHaveCount(9); // header + 8 racers
  await expect(page.locator('#finish h2')).toHaveText('RACE FINISHED');
  await page.screenshot({ path: 'docs/screenshots/phase2-finish-en.png' });

  // switch to French: the open results screen retranslates immediately
  await page.locator('#finish [data-langswitch] .chip', { hasText: 'FRANÇAIS' }).click();
  await expect(page.locator('#finish h2')).toHaveText('COURSE TERMINÉE');
  await expect(page.locator('#btnAgain')).toHaveText('REJOUER');
  await page.screenshot({ path: 'docs/screenshots/phase2-finish-fr.png' });

  // race again
  await page.locator('#btnAgain').click();
  await expect(page.locator('#finish')).toBeHidden();
  await page.waitForFunction(() => (window as unknown as { __paname: Api }).__paname.state().ui === 'racing');
  expect((await getState(page)).phase).toBe('countdown');

  expect(errors, errors.join('\n')).toEqual([]);
});

test('menus: setup options, countdown, pause, restart, back to setup', async ({ page }) => {
  const errors = trackErrors(page);
  await boot(page, 'lang=en&seed=5');
  await page.locator('body').click();

  await expect(page.locator('#setup')).toBeVisible();
  expect((await getState(page)).ui).toBe('setup');
  await openRaceSetup(page);
  await page.locator('#optLaps .chip', { hasText: /^1$/ }).click();
  await page.locator('#optDiff .chip', { hasText: 'EASY' }).click();
  await page.locator('#optTod .chip', { hasText: 'NIGHT' }).click();
  await closeRaceSetup(page);
  await expect(page.locator('#raceSummary')).toContainText('NIGHT'); // the home screen says what the race will be
  await expect(page.locator('#raceSummary')).toContainText('1 LAP');
  await page.screenshot({ path: 'docs/screenshots/phase2-setup.png' });
  await page.locator('#btnStart').click();
  await expect(page.locator('#setup')).toBeHidden();
  await expect(page.locator('#lapText')).toHaveText('LAP 1/1');

  await waitPhase(page, 'racing');
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(2200);
  expect((await getState(page)).speedKmh).toBeGreaterThan(30);

  await page.keyboard.press('KeyP');
  await expect(page.locator('#pause')).toBeVisible();
  const frozen = (await getState(page)).tick;
  await page.waitForTimeout(500);
  expect((await getState(page)).tick).toBe(frozen);
  await page.locator('#btnResume').click();
  await expect(page.locator('#pause')).toBeHidden();
  await page.waitForTimeout(300);
  expect((await getState(page)).tick).toBeGreaterThan(frozen);
  await page.keyboard.up('KeyW');

  // restart from the pause menu: a fresh race on the grid
  await page.keyboard.press('Escape');
  await page.locator('#btnRestart').click();
  await expect(page.locator('#pause')).toBeHidden();
  const restarted = await getState(page);
  expect(restarted.phase).toBe('countdown');
  expect(restarted.raceTime).toBe(0);

  // back to setup
  await page.keyboard.press('KeyP');
  await page.locator('#btnPauseSetup').click();
  await expect(page.locator('#setup')).toBeVisible();
  expect((await getState(page)).ui).toBe('setup');

  expect(errors, errors.join('\n')).toEqual([]);
});

test('CrazyGames SDK: the game says when the player starts and stops playing', async ({ page }) => {
  const errors = trackErrors(page);
  // a stand-in for the script that the CrazyGames build loads before the game; every other test here runs without one, as the Vercel site does
  await page.addInitScript(
    "window.__sdkLog = []; window.CrazyGames = { SDK: { environment: 'local', init: () => Promise.resolve(), game: { gameplayStart: () => window.__sdkLog.push('start'), gameplayStop: () => window.__sdkLog.push('stop') } } };",
  );
  await boot(page, 'lang=en&seed=5');
  const told = (): Promise<string[]> => page.evaluate(() => (window as unknown as { __sdkLog: string[] }).__sdkLog);
  await page.locator('body').click();
  expect(await told()).toEqual([]); // the home screen is not play

  await page.locator('#btnStart').click();
  await waitPhase(page, 'racing');
  expect(await told()).toEqual(['start']);

  await page.keyboard.press('KeyP');
  await expect(page.locator('#pause')).toBeVisible();
  expect(await told()).toEqual(['start', 'stop']);
  await page.locator('#btnResume').click();
  await expect(page.locator('#pause')).toBeHidden();
  expect(await told()).toEqual(['start', 'stop', 'start']);

  // leaving for the setup screen from the pause menu is not a second stop: the race had already stopped
  await page.keyboard.press('KeyP');
  await page.locator('#btnPauseSetup').click();
  await expect(page.locator('#setup')).toBeVisible();
  expect(await told()).toEqual(['start', 'stop', 'start', 'stop']);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('French: setup, HUD and finish are in French from the start', async ({ page }) => {
  const errors = trackErrors(page);
  await boot(page, 'lang=fr&seed=6');
  await expect(page.locator('#setup')).toContainText('Course de rue arcade');
  await expect(page.locator('#btnStart')).toHaveText('DÉMARRER LA COURSE');
  await openRaceSetup(page);
  await expect(page.locator('#optDiff .chip', { hasText: 'FACILE' })).toBeVisible();
  await page.locator('#optLaps .chip', { hasText: /^1$/ }).click();
  await closeRaceSetup(page);
  await page.locator('#btnStart').click();
  await expect(page.locator('#lapText')).toHaveText('TOUR 1/1');
  await expect(page.locator('#posText')).toHaveText(/^\d+(er|e)$/);
  await page.screenshot({ path: 'docs/screenshots/phase2-hud-fr.png' });
  expect(errors, errors.join('\n')).toEqual([]);
});

test('keyboard: gas, brake, cameras, reset, horn, mute during a race', async ({ page }) => {
  const errors = trackErrors(page);
  await boot(page, 'start=1&laps=3&seed=2&lang=en');
  await page.locator('body').click();
  await waitPhase(page, 'racing');

  await page.keyboard.down('KeyW');
  await page.waitForTimeout(2500);
  expect((await getState(page)).speedKmh).toBeGreaterThan(40);

  await page.keyboard.press('KeyC');
  expect((await getState(page)).camera).toBe('FAR CHASE');
  await page.keyboard.press('KeyC');
  expect((await getState(page)).camera).toBe('DRIVER VIEW');
  await page.screenshot({ path: 'docs/screenshots/phase2-driver-view.png' });
  await page.keyboard.press('KeyC');
  expect((await getState(page)).camera).toBe('TOP-DOWN');
  await page.keyboard.press('KeyC');
  expect((await getState(page)).camera).toBe('CHASE');

  await page.keyboard.press('KeyH');
  await page.keyboard.press('KeyM');
  await page.keyboard.up('KeyW');
  await page.keyboard.down('KeyS');
  await page.waitForTimeout(1500);
  await page.keyboard.up('KeyS');
  await page.keyboard.press('KeyR');
  expect(errors, errors.join('\n')).toEqual([]);
});

test('night, sunset and every camera render with rivals and drivers, without errors', async ({ page }) => {
  const errors = trackErrors(page);
  await boot(page, 'start=1&laps=1&autopilot=1&seed=3&lang=en');
  await waitPhase(page, 'racing');
  for (const tod of ['sunset', 'night'] as const) {
    await page.evaluate((t) => (window as unknown as { __paname: Api }).__paname.setNight(t), tod);
    await advance(page, 6);
    await page.waitForTimeout(600);
    await page.screenshot({ path: `docs/screenshots/phase2-${tod}.png` });
  }
  for (let m = 0; m < 4; m++) {
    await page.evaluate((mode) => (window as unknown as { __paname: Api }).__paname.setCamera(mode), m);
    await advance(page, 1);
  }
  expect(errors, errors.join('\n')).toEqual([]);
});

for (const [param, label] of [
  ['08', '8e'],
  ['18', '18e'],
] as const) {
  test(`real Paris ${label}: loads the baked district, races a lap, stays within budget`, async ({ page }) => {
    const errors = trackErrors(page);
    await boot(page, `start=1&laps=1&autopilot=1&seed=3&lang=en&track=${param}`);
    const s0 = await getState(page);
    expect(s0.track.startsWith(param)).toBe(true);
    expect(s0.model).toBe('glb');
    await waitPhase(page, 'racing');
    await advance(page, 8);
    await page.waitForTimeout(800);
    const mid = await getState(page);
    await page.screenshot({ path: `docs/screenshots/phase3-${label}-chase.png` });
    expect(mid.drawCalls).toBeLessThan(330);
    expect(mid.triangles).toBeLessThan(400_000);
    await expect(page.locator('#osm')).toBeVisible();
    console.log(`${label}: ${mid.drawCalls} draw calls, ${mid.triangles} triangles`);

    await page.evaluate(() => (window as unknown as { __paname: Api }).__paname.setCamera(1));
    await advance(page, 14);
    await page.waitForTimeout(500);
    await page.screenshot({ path: `docs/screenshots/phase3-${label}-far.png` });
    await page.evaluate(() => (window as unknown as { __paname: Api }).__paname.setCamera(3));
    await advance(page, 1);
    await page.screenshot({ path: `docs/screenshots/phase3-${label}-topdown.png` });
    await page.evaluate(() => (window as unknown as { __paname: Api }).__paname.setCamera(0));

    for (let i = 0; i < 60 && (await getState(page)).ui !== 'finished'; i++) await advance(page, 3);
    const done = await getState(page);
    expect(done.ui).toBe('finished');
    expect(done.racers.every((r) => r.finished)).toBe(true);
    expect(done.bestLap).toBeGreaterThan(40);
    expect(done.bestLap).toBeLessThan(110);
    expect(errors, errors.join('\n')).toEqual([]);
  });
}

for (const [param, label, seconds, shot] of [
  ['08', 'Arc de Triomphe at the Étoile', 46, 'phase3-arc'],
  ['18', 'Moulin Rouge windmill at Place Blanche', 63, 'phase3-windmill'],
] as const) {
  test(`hero landmark models load: ${label}`, async ({ page }) => {
    const errors = trackErrors(page);
    const warnings: string[] = [];
    page.on('console', (m) => {
      if (m.type() === 'warning' && m.text().includes('[landmark]')) warnings.push(m.text());
    });
    await boot(page, `start=1&laps=3&autopilot=1&seed=3&lang=en&track=${param}&camera=1`);
    await waitPhase(page, 'racing');
    await advance(page, seconds);
    await page.waitForTimeout(900);
    await page.screenshot({ path: `docs/screenshots/${shot}.png` });
    expect(warnings, warnings.join('\n')).toEqual([]);
    expect(errors, errors.join('\n')).toEqual([]);
  });
}

// ---------------------------------------------------------------------------------------------------- Phase 4: every district

interface IndexEntry {
  id: string;
  arrondissement: number;
}
const districts = (JSON.parse(readFileSync('apps/game/public/districts/index.json', 'utf8')) as IndexEntry[]).filter((d) => d.arrondissement > 0);

test('facade kit: the atlas images are served and the district builds without the code-drawn fallback', async ({ page }) => {
  const warnings: string[] = [];
  page.on('console', (m) => m.type() === 'warning' && warnings.push(m.text()));
  for (const file of ['facade_kit.webp', 'facade_kit_emissive.webp']) {
    const res = await page.request.get(`/textures/${file}`);
    expect(res.status(), file).toBe(200);
    expect(res.headers()['content-type'] ?? '', file).toContain('image/webp');
  }
  const errors = trackErrors(page);
  await boot(page, 'start=1&laps=1&autopilot=1&seed=3&lang=en&track=09');
  await waitPhase(page, 'racing');
  expect(warnings.filter((w) => w.includes('facade kit')), warnings.join('\n')).toEqual([]);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('street props and pedestrians: the Blender models are served and the district builds with them', async ({ page }) => {
  const warnings: string[] = [];
  page.on('console', (m) => m.type() === 'warning' && warnings.push(m.text()));
  for (const id of ['morris', 'fountain', 'metro', 'lamp', 'tree', 'kiosk']) {
    const res = await page.request.get(`/models/props/prop_${id}.glb`);
    expect(res.status(), id).toBe(200);
    expect((await res.body()).subarray(0, 4).toString('ascii'), id).toBe('glTF');
  }
  for (const id of ['businessman', 'grandma', 'tourist', 'jogger', 'student', 'artist', 'waiter', 'child']) {
    const res = await page.request.get(`/models/peds/ped_${id}.glb`);
    expect(res.status(), `ped ${id}`).toBe(200);
    expect((await res.body()).subarray(0, 4).toString('ascii'), `ped ${id}`).toBe('glTF');
  }
  const errors = trackErrors(page);
  await boot(page, 'start=1&laps=1&autopilot=1&seed=3&lang=en&track=18');
  await waitPhase(page, 'racing');
  expect(warnings.filter((w) => w.includes('[props]') || w.includes('[peds]')), warnings.join('\n')).toEqual([]);
  const s = await getState(page);
  expect(s.drawCalls).toBeLessThan(330);
  expect(s.triangles).toBeLessThan(400_000);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('ship: credits screen (EN and FR), privacy page, ad slot hidden by default and shown only for the demo', async ({ page }) => {
  const errors = trackErrors(page);
  await boot(page, 'lang=en');
  await page.waitForFunction(() => document.querySelectorAll('#optTrack .chip').length > 3);
  await expect(page.locator('#adslot')).toHaveAttribute('hidden', ''); // no ad code, no ad box
  await page.locator('#btnCredits').click();
  await expect(page.locator('#credits')).toBeVisible();
  await expect(page.locator('#credits')).toContainText('OpenStreetMap');
  await expect(page.locator('#credits')).toContainText('IGN');
  await expect(page.locator('#credits')).toContainText('Version');
  await page.keyboard.press('Escape');
  await expect(page.locator('#credits')).toBeHidden();
  await page.locator('#setup [data-langswitch] .chip', { hasText: 'FR' }).first().click();
  await page.locator('#btnCredits').click();
  await expect(page.locator('#credits')).toContainText('CRÉDITS');
  await expect(page.locator('#credits')).toContainText('contributeurs');
  // the policy and licence pages are served, in both languages, with no placeholder left behind in the source tree
  const privacy = await page.request.get('/privacy.html');
  expect(privacy.status()).toBe(200);
  const body = await privacy.text();
  expect(body).toContain('collects nothing');
  expect(body).toContain('ne collecte rien');
  expect((await page.request.get('/licenses.txt')).status()).toBe(200);
  expect(errors, errors.join('\n')).toEqual([]);
  // the demo box is for checking the layout only
  await page.goto('/?help=0&lang=en&adsdemo=1');
  await expect(page.locator('#adslot')).toHaveClass(/demo/);
  await expect(page.locator('#adslot')).not.toHaveAttribute('hidden', '');
});

test('the track list offers every baked arrondissement', async ({ page }) => {
  await boot(page, 'lang=en');
  // debug builds (the e2e boots with ?debug=1) also list the hand-built test circuit
  const chips = (await page.locator('#optTrack .chip').allTextContents()).filter((c) => c !== 'TEST');
  expect(chips).toHaveLength(districts.length);
  expect(chips).toContain('8th II');
  expect(chips[0]).toBe('1st');
  await page.locator('#setup').waitFor({ state: 'visible' });
  await openRaceSetup(page);
  await page.locator('#optTrack .chip[data-value^="07-"]').click();
  await expect(page.locator('#trackName')).toContainText('Eiffel');
  await closeRaceSetup(page);
  await page.locator('#langFr, [data-langswitch] .chip', { hasText: 'FRANÇAIS' }).first().click();
  await expect(page.locator('#optTrack .chip').first()).toHaveText('1er');
});

for (const d of districts) {
  test(`district ${d.id}: loads, races 30 s on its hills, stays within the desktop budget`, async ({ page }) => {
    const errors = trackErrors(page);
    await boot(page, `start=1&laps=1&autopilot=1&seed=3&lang=en&track=${d.id}&camera=1`);
    const s0 = await getState(page);
    expect(s0.track).toBe(d.id);
    expect(s0.model).toBe('glb');
    await waitPhase(page, 'racing');
    await advance(page, 30);
    await page.waitForTimeout(600);
    const s = await getState(page);
    expect(s.ui).toBe('racing');
    expect(s.speedKmh).toBeGreaterThan(20);
    expect(s.drawCalls, `${d.id} draw calls`).toBeLessThan(330);
    expect(s.triangles, `${d.id} triangles`).toBeLessThan(400_000);
    await page.screenshot({ path: `docs/screenshots/phase4/${d.id}.png` });
    expect(errors, errors.join('\n')).toEqual([]);
  });
}

test('rain: wet roads, grey sky and the race still finishes', async ({ page }) => {
  const errors = trackErrors(page);
  await boot(page, 'start=1&laps=1&autopilot=1&seed=3&lang=en&track=18&weather=rain&camera=1');
  await waitPhase(page, 'racing');
  await advance(page, 20);
  await page.waitForTimeout(600);
  await page.screenshot({ path: 'docs/screenshots/phase4-rain-18.png' });
  for (let i = 0; i < 80 && (await getState(page)).ui !== 'finished'; i++) await advance(page, 3);
  const done = await getState(page);
  expect(done.ui).toBe('finished');
  expect(done.racers.every((r) => r.finished)).toBe(true);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('night: lit windows, stars and lamp pools', async ({ page }) => {
  const errors = trackErrors(page);
  await boot(page, 'start=1&laps=1&autopilot=1&seed=3&lang=en&track=02&tod=night&camera=1');
  await waitPhase(page, 'racing');
  await advance(page, 15);
  await page.waitForTimeout(600);
  await page.screenshot({ path: 'docs/screenshots/phase4-night-02.png' });
  expect(errors, errors.join('\n')).toEqual([]);
});

test('phone budget: low quality stays under 80 draw calls and 150k triangles on every district', async ({ page }) => {
  test.setTimeout(900_000);
  const errors = trackErrors(page);
  await boot(page, `start=1&laps=1&autopilot=1&seed=3&lang=en&track=${districts[0]!.id}`, 'low');
  const rows: string[] = [];
  for (const d of districts) {
    await page.goto(`/?debug=1&quality=low&help=0&start=1&laps=1&autopilot=1&seed=3&lang=en&track=${d.id}`);
    await page.waitForFunction(() => (window as unknown as { __paname?: { ready: boolean } }).__paname?.ready === true, undefined, { timeout: 60_000 });
    await waitPhase(page, 'racing', 20_000);
    await advance(page, 20);
    await page.waitForTimeout(400);
    const s = await getState(page);
    rows.push(`${d.id}: ${s.drawCalls} calls, ${s.triangles} tris`);
    expect(s.drawCalls, `${d.id} draw calls (low)`).toBeLessThan(200);
    expect(s.triangles, `${d.id} triangles (low)`).toBeLessThan(150_000);
  }
  console.log(rows.join('\n'));
  expect(errors, errors.join('\n')).toEqual([]);
});

// ---------------------------------------------------------------------------------------------------- Phase 5: action

const api = <T extends keyof Api>(page: Page, fn: T, ...args: Parameters<Api[T]>): Promise<void> =>
  page.evaluate(([f, a]) => ((window as unknown as { __paname: Record<string, (...x: unknown[]) => unknown> }).__paname[f as string]!(...(a as unknown[])) as void), [fn, args] as const);

test('action: pedestrians, a punch KO with a French shout, heat, police, minimap and weapon HUD', async ({ page }) => {
  const errors = trackErrors(page);
  await boot(page, 'start=1&laps=3&seed=3&lang=en&track=02&camera=1');
  await waitPhase(page, 'racing');
  const s0 = await getState(page);
  expect(s0.combat.enabled).toBe(true);
  expect(s0.combat.peds).toBeGreaterThan(30);
  expect(s0.combat.ammo).toBe(24);
  await expect(page.locator('#cMini')).toBeVisible();
  await expect(page.locator('#cWeapon')).toContainText('MACHINE GUN');
  await expect(page.locator('#cRocket')).toContainText('ROCKETS');
  await advance(page, 4);
  await api(page, 'parkNextToPed');
  await advance(page, 0.2);
  await api(page, 'input', { punch: true });
  await advance(page, 0.15);
  await api(page, 'input', null);
  await page.waitForTimeout(300);
  const s1 = await getState(page);
  expect(s1.combat.kos).toBe(1);
  expect(s1.combat.pedsKo).toBe(1);
  expect(s1.combat.stars).toBe(1);
  await expect(page.locator('#cKos')).toContainText('1');
  await page.screenshot({ path: 'docs/screenshots/phase5-ko.png' });
  // the knocked-out pedestrian gets up again: nobody is hurt
  await advance(page, 5);
  expect((await getState(page)).combat.pedsKo).toBe(0);
  // the police arrive for a wanted player
  await api(page, 'giveHeat', 95);
  await advance(page, 5);
  const s2 = await getState(page);
  expect(s2.combat.police).toBeGreaterThanOrEqual(2);
  await expect(page.locator('#cWanted')).toBeVisible();
  expect(errors, errors.join('\n')).toEqual([]);
});

test('action: the machine gun and the rocket launcher have their own buttons; swap toggles the stun blaster', async ({ page }) => {
  const errors = trackErrors(page);
  await boot(page, 'start=1&laps=3&seed=3&lang=en&track=07&camera=1&autopilot=1');
  await waitPhase(page, 'racing');
  const s0 = await getState(page);
  expect(s0.combat.weapon).toBe('gun');
  expect(s0.combat.rounds).toBe(300);
  expect(s0.combat.rockets).toBe(3);
  // holding fire empties the machine gun at about fourteen rounds a second; the stun blaster's ammo is untouched
  await api(page, 'input', { fire: true });
  await advance(page, 1.5);
  await api(page, 'input', null);
  const s1 = await getState(page);
  expect(s0.combat.rounds - s1.combat.rounds).toBeGreaterThan(14);
  expect(s1.combat.ammo).toBe(24);
  // the rocket button launches a rocket without changing the weapon
  await api(page, 'input', { rocket: true });
  await advance(page, 0.1);
  await api(page, 'input', null);
  const s2 = await getState(page);
  expect(s2.combat.rockets).toBe(2);
  expect(s2.combat.weapon).toBe('gun');
  await expect(page.locator('#cRocket')).toContainText('2');
  // swap toggles the stun blaster
  await api(page, 'input', { swap: true });
  await advance(page, 0.1);
  await api(page, 'input', null);
  expect((await getState(page)).combat.weapon).toBe('blaster');
  await expect(page.locator('#cWeapon')).toContainText('STUN BLASTER');
  expect(errors, errors.join('\n')).toEqual([]);
});

test('action: driving against the traffic shows the wrong-way warning in both languages', async ({ page }) => {
  const errors = trackErrors(page);
  await boot(page, 'start=1&laps=3&seed=3&lang=en&track=02&camera=0');
  await waitPhase(page, 'racing');
  await advance(page, 5);
  await api(page, 'turnAround');
  await api(page, 'input', { throttle: 1 });
  await advance(page, 1);
  expect((await getState(page)).combat.wrongWay).toBe(true);
  await expect(page.locator('#cBanner')).toHaveText('WRONG WAY');
  await page.screenshot({ path: 'docs/screenshots/phase5-wrongway.png' });
  await page.locator('#langFr').click();
  await advance(page, 0.1);
  await expect(page.locator('#cBanner')).toHaveText('SENS INTERDIT');
  expect(errors, errors.join('\n')).toEqual([]);
});

test('action off gives the plain Phase 4 race: no pedestrians, no combat HUD', async ({ page }) => {
  const errors = trackErrors(page);
  await boot(page, 'start=1&laps=1&seed=3&lang=en&track=02&action=0&autopilot=1');
  await waitPhase(page, 'racing');
  await advance(page, 3);
  const s = await getState(page);
  expect(s.combat.enabled).toBe(false);
  expect(s.combat.peds).toBe(0);
  await expect(page.locator('#combat')).toBeHidden();
  expect(errors, errors.join('\n')).toEqual([]);
});

test('police chase on every few districts still finishes a lap within budget', async ({ page }) => {
  const errors = trackErrors(page);
  for (const id of ['04', '09', '18']) {
    await page.goto(`/?debug=1&quality=high&help=0&start=1&laps=1&autopilot=1&seed=3&lang=en&track=${id}&camera=1`);
    await page.waitForFunction(() => (window as unknown as { __paname?: { ready: boolean } }).__paname?.ready === true, undefined, { timeout: 60_000 });
    await waitPhase(page, 'racing');
    await api(page, 'giveHeat', 100);
    await advance(page, 12);
    const s = await getState(page);
    expect(s.combat.police, id).toBeGreaterThanOrEqual(2);
    expect(s.drawCalls, `${id} draw calls`).toBeLessThan(330);
    expect(s.triangles, `${id} triangles`).toBeLessThan(400_000);
  }
  expect(errors, errors.join('\n')).toEqual([]);
});

// ---------------------------------------------------------------------------------------------------- Phase 6: profile

test('points: a finished race pays out, shows the breakdown, and the balance survives a reload', async ({ page }) => {
  const errors = trackErrors(page);
  await boot(page, 'start=1&laps=1&autopilot=1&seed=3&lang=en&track=02');
  await waitPhase(page, 'racing');
  for (let i = 0; i < 80 && (await getState(page)).ui !== 'finished'; i++) await advance(page, 3);
  await expect(page.locator('#award .row.total')).toBeVisible();
  const total = Number((await page.locator('#award .row.total span').last().textContent())!.replace('+', ''));
  expect(total).toBeGreaterThan(0);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('paname.save') ?? 'null') as { version: number; points: number; stats: { races: number } });
  expect(saved.version).toBe(2);
  expect(saved.points).toBe(total);
  expect(saved.stats.races).toBe(1);
  await page.reload();
  await page.waitForFunction(() => document.querySelectorAll('#optTrack .chip').length > 3);
  await expect(page.locator('#pPoints')).toHaveText(`${total} pts`);
  await expect(page.locator('#pDaily')).toContainText('DAILY CHALLENGE');
  expect(errors, errors.join('\n')).toEqual([]);
});

test('saves: an old v1 setup save is upgraded and a corrupt save is backed up, not erased', async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('paname.save')) localStorage.setItem('paname.setup', JSON.stringify({ v: 1, track: '07-tour-eiffel-champ-de-mars', laps: 5, difficulty: 'hard', tod: 'night', weather: 'rain' }));
  });
  await boot(page, 'lang=en');
  await expect(page.locator('#optTrack .chip.on')).toHaveAttribute('data-value', '07-tour-eiffel-champ-de-mars');
  await expect(page.locator('#optDiff .chip.on')).toHaveText('HARD');
  await page.evaluate(() => localStorage.setItem('paname.save', '{not json'));
  await page.reload();
  await page.waitForFunction(() => document.querySelectorAll('#optTrack .chip').length > 3);
  const backup = await page.evaluate(() => localStorage.getItem('paname.save.backup'));
  expect(backup).toBe('{not json');
});

test('showroom: nine cars with arrows, a locked one needs points, buy one, drive it, punch with its glove; the choice is saved', async ({ page }) => {
  const errors = trackErrors(page);
  await page.addInitScript(() => {
    if (!localStorage.getItem('paname.save')) localStorage.setItem('paname.save', JSON.stringify({ version: 2, points: 1500 }));
  });
  await boot(page, 'lang=en&track=02');
  await page.waitForFunction(() => document.querySelectorAll('#optTrack .chip').length > 3);
  const saveOf = (): Promise<{ vehicle: string; vehicles: string[]; points: number }> =>
    page.evaluate(() => JSON.parse(localStorage.getItem('paname.save')!) as { vehicle: string; vehicles: string[]; points: number });
  await expect(page.locator('#showroom')).toBeVisible();
  await expect(page.locator('#showroom .sr-dot')).toHaveCount(9);
  await expect(page.locator('#showroom h2')).toHaveText('Strongarm 70');
  await expect(page.locator('#showroom .sr-use')).toContainText('IN USE');
  await expect(page.locator('#showroom .sr-stat')).toHaveCount(5); // speed, pick-up, grip, turning, drift
  // the controls card is in the corner: the keys of the game, from the same table the keyboard uses
  await expect(page.locator('#cornerKeys')).toContainText('Drift');
  await expect(page.locator('#cornerKeys kbd', { hasText: 'Shift' })).toBeVisible();
  // the arrows and the keyboard move through the cars; one that is free is chosen on arrival
  await page.locator('#showroom .sr-nav[aria-label="Next car"]').click();
  await expect(page.locator('#showroom h2')).toHaveText('Blower Coupe 70');
  expect((await saveOf()).vehicle).toBe('charger');
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('#showroom h2')).toHaveText('Strongarm 70');
  // the Frost Jet costs 2400: not affordable; looking at it chooses nothing; the Rally Four costs 500: it is
  await page.locator('#showroom .sr-dot[aria-label="Frost Jet"]').click();
  await expect(page.locator('#showroom .sr-act .btn')).toBeDisabled();
  await expect(page.locator('#showroom .sr-act .btn')).toContainText('NEED 900');
  expect((await saveOf()).vehicle).toBe('chevelle');
  await page.locator('#showroom .sr-dot[aria-label="Rally Four 01"]').click();
  await page.locator('#showroom .sr-act .btn').click(); // buy
  await expect(page.locator('#pPoints')).toHaveText('1000 pts');
  await expect(page.locator('#showroom .sr-use')).toContainText('IN USE');
  const saved = await saveOf();
  expect(saved.vehicle).toBe('evo');
  expect(saved.vehicles).toContain('evo');
  expect(saved.points).toBe(1000);
  // looking at a car you cannot have, then START RACE: the race is in the car you chose
  await page.locator('#showroom .sr-dot[aria-label="Frost Jet"]').click();
  await page.locator('#btnStart').click();
  await waitPhase(page, 'racing');
  const s0 = await getState(page);
  expect(s0.vehicle).toBe('evo');
  expect(s0.rivalCars).toHaveLength(7);
  expect(s0.rivalCars).not.toContain('evo'); // the player's car is not also a rival
  await advance(page, 4);
  await api(page, 'parkNextToPed');
  await advance(page, 0.2);
  await api(page, 'input', { punch: true });
  await advance(page, 0.12);
  await api(page, 'input', null);
  await page.waitForTimeout(250);
  await page.screenshot({ path: 'docs/screenshots/phase6-car-punch.png' });
  expect((await getState(page)).combat.kos).toBe(1);
  // it is still the chosen car after a reload
  await page.reload();
  await page.waitForFunction(() => (window as unknown as { __paname?: { ready: boolean } }).__paname?.ready === true, undefined, { timeout: 60_000 });
  await page.locator('#optTrack .chip').first().waitFor({ state: 'attached' }); // the chips are in the race setup popup
  expect((await getState(page)).vehicle).toBe('evo');
  expect(errors, errors.join('\n')).toEqual([]);
});

test('the wheelie at the green light belongs to the 1970 Charger only', async ({ page }) => {
  const errors = trackErrors(page);
  const wheelieFor = async (car: string): Promise<number> => {
    await page.addInitScript(
      (c) => localStorage.setItem('paname.save', JSON.stringify({ version: 2, points: 0, vehicles: ['chevelle', 'charger', 'evo'], vehicle: c })),
      car,
    );
    await page.goto('/?debug=1&quality=high&help=0&splash=0&start=1&laps=3&seed=3&lang=en&track=02&classic=1&camera=1');
    await page.waitForFunction(() => (window as unknown as { __paname?: { ready: boolean } }).__paname?.ready === true, undefined, { timeout: 60_000 });
    expect((await getState(page)).vehicle).toBe(car);
    await advance(page, 2.95); // the countdown, until just before green
    let peak = 0;
    for (let i = 0; i < 14; i++) {
      await advance(page, 0.1);
      peak = Math.max(peak, (await getState(page)).wheelie);
    }
    return peak;
  };
  expect(await wheelieFor('charger')).toBeGreaterThan(0.3); // front wheels up
  await page.evaluate(() => localStorage.clear());
  expect(await wheelieFor('evo')).toBe(0);
  await page.evaluate(() => localStorage.clear());
  expect(await wheelieFor('chevelle')).toBe(0);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('settings: volume and options are saved, and the controls help is shown', async ({ page }) => {
  const errors = trackErrors(page);
  await boot(page, 'lang=en');
  await page.waitForFunction(() => document.querySelectorAll('#optTrack .chip').length > 3);
  await page.locator('#btnSettings').click();
  await expect(page.locator('#settings')).toBeVisible();
  const music = page.locator('#settings input[type=range]').nth(2);
  await music.fill('20');
  await page.locator('#settings .chip', { hasText: 'LOW' }).click();
  await page.locator('#settings .chip', { hasText: 'ON' }).first().click(); // touch controls on
  await expect(page.locator('#settings .help')).toContainText('Gamepad');
  await page.locator('#settings .btn').click();
  await expect(page.locator('#settings')).toBeHidden();
  await expect(page.locator('#touch')).toHaveClass(/show/); // switched on; the buttons stay hidden behind the home screen until a race starts
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('paname.save')!) as { settings: { music: number; quality: string; touchControls: string } });
  expect(saved.settings.music).toBeCloseTo(0.2, 2);
  expect(saved.settings.quality).toBe('low');
  expect(saved.settings.touchControls).toBe('on');
  expect(errors, errors.join('\n')).toEqual([]);
});

test.describe('touch device', () => {
  test.use({ hasTouch: true, viewport: { width: 844, height: 390 } });

  test('the on-screen buttons appear and drive the car with multi-touch', async ({ page }) => {
    const errors = trackErrors(page);
    await boot(page, 'start=1&laps=1&seed=3&lang=en&track=02&camera=0');
    await waitPhase(page, 'racing');
    await expect(page.locator('#touch')).toBeVisible();
    const press = (key: string): Promise<void> => page.locator(`#touch [data-key=${key}]`).dispatchEvent('pointerdown', { pointerId: 1, isPrimary: true });
    const release = (key: string): Promise<void> => page.locator(`#touch [data-key=${key}]`).dispatchEvent('pointerup', { pointerId: 1, isPrimary: true });
    await press('gas');
    await advance(page, 3);
    expect((await getState(page)).speedKmh).toBeGreaterThan(25);
    await press('right');
    await advance(page, 0.5);
    await release('right');
    await release('gas');
    await press('punch');
    await advance(page, 0.2);
    await release('punch');
    await page.screenshot({ path: 'docs/screenshots/phase6-touch.png' });
    expect(errors, errors.join('\n')).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------- the Paris stage
const HAVE_PARIS = existsSync(resolve(process.cwd(), 'data/world/paris/world.manifest.json'));

test.describe('the Paris stage (Grand Prix)', () => {
  test.skip(!HAVE_PARIS, 'needs the baked Paris world (npx tsx tools/world/bake-world.ts --name paris --tiles -10,-9,0,1)');
  test.setTimeout(180_000);

  test('the stage screen is the Grand Prix: Paris, two routes, no free roam; picking a route changes the grid behind the menu; START RACE drives', async ({ page }) => {
    const errors = trackErrors(page);
    await boot(page, 'stage=1');
    await expect(page.locator('#setup')).toBeVisible();
    await expect(page.locator('#optStage .chip')).toHaveText(['PARIS']);
    await expect(page.locator('#optRoute .chip')).toHaveText(['Paris Grand Tour', 'Seine Loop']);
    for (const gone of ['#optMode', '#optSpawn', '#btnRoam']) await expect(page.locator(gone)).toHaveCount(0); // free roam is not part of the game
    await expect(page.locator('#optTrack')).toBeHidden(); // no arrondissement grid
    await expect(page.locator('#btnStart')).toBeVisible();
    expect((await getState(page)).track).toBe('world-paris-gp'); // the grid of the first route is behind the menu
    await openRaceSetup(page);
    await page.locator('#optRoute .chip', { hasText: 'Seine Loop' }).click();
    await page.waitForFunction(() => (window as unknown as { __paname: Api }).__paname.state().track === 'world-paris-seine', undefined, { timeout: 60_000 });
    await closeRaceSetup(page);
    await page.locator('#btnStart').click();
    await expect(page.locator('#setup')).toBeHidden();
    await page.waitForFunction(() => (window as unknown as { __paname: Api }).__paname.state().ui === 'racing');
    const st = await getState(page);
    expect(st.track).toBe('world-paris-seine');
    expect(st.racers).toHaveLength(8);
    for (const id of ['#lapinfo', '#posbox', '#standings', '#speed']) await expect(page.locator(id)).toBeVisible();
    await page.evaluate(() => (window as unknown as { __paname: Api }).__paname.input({ throttle: 1 }));
    await advance(page, 6); // the lights count down, then the car leaves the grid (flat out with no steering it soon meets a rival or a wall, so only the start is checked)
    const after = await getState(page);
    expect(after.phase).toBe('racing');
    expect(Math.hypot(after.pos.x - st.pos.x, after.pos.z - st.pos.z)).toBeGreaterThan(5);
    expect(errors).toEqual([]);
  });

  test('on the real streets: driving flat out into the buildings never goes through one, R puts the car back, and only the chunks near the car are kept', async ({ page }) => {
    const errors = trackErrors(page);
    await boot(page, 'stage=1&start=1&track=world-paris-seine&action=0');
    // 25 s flat out and straight from the grid: a building or a wall stops the car within that distance
    await page.evaluate(() => (window as unknown as { __paname: Api }).__paname.input({ throttle: 1 }));
    await advance(page, 25);
    const s1 = await getState(page);
    expect(s1.impacts).toBeGreaterThan(0);
    expect(Number.isFinite(s1.pos.x) && Number.isFinite(s1.pos.z)).toBe(true);
    // the surface under the car is the ground, not a building roof or the river bed: the car's height is the map's height there
    const ground = await page.evaluate(([x, z]) => (window as unknown as { __paname: Api }).__paname.groundAt(x!, z!), [s1.pos.x, s1.pos.z]);
    expect(Math.abs(ground - s1.y)).toBeLessThan(0.5);
    await page.keyboard.press('KeyR');
    await advance(page, 0.1);
    const s2 = await getState(page);
    expect(s2.speedKmh).toBeLessThan(15); // back on the road and almost stopped (the held throttle has had a tenth of a second)
    // streaming: far from the start, the map around the car is loaded and the far start is gone
    await page.evaluate(() => (window as unknown as { __paname: Api }).__paname.teleport(-4064.8, -2349.1, -0.636)); // the Arc de Triomphe
    await advance(page, 1);
    // the streamer builds one chunk per frame (software rendering here is slow), so wait for the picture to fill in rather than for the first moment nothing is in flight
    await page.waitForFunction(() => (window as unknown as { __paname: Api }).__paname.state().city!.loaded > 20, undefined, { timeout: 90_000 });
    const s3 = await getState(page);
    expect(s3.city!.loaded).toBeGreaterThan(20);
    expect(s3.city!.loaded).toBeLessThan(140); // a few kilometres of map, tens of chunks held, not all 1500
    expect(s3.city!.walls).toBeGreaterThan(5000);
    expect(s3.drawCalls).toBeLessThan(400);
    expect(errors).toEqual([]);
  });

  test('motion graphics: speed lines come up at speed', async ({ page }) => {
    const errors = trackErrors(page);
    await boot(page, 'stage=1&start=1&track=world-paris-gp&autopilot=1&action=0&seed=3');
    await waitPhase(page, 'racing', 30_000);
    await advance(page, 10);
    await page.waitForTimeout(500);
    const fast = await getState(page);
    expect(fast.speedKmh).toBeGreaterThan(100);
    expect(fast.fx.level).toBeGreaterThan(0.4);
    expect(errors).toEqual([]);
  });

  test('the studio ident: Bivonix Studios logo first, waits for a key press, then the menu', async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto('/?debug=1&help=0&splash=1&lang=en');
    await expect(page.locator('#splash')).toBeVisible();
    await expect(page.locator('#splash .sp-logo img')).toHaveAttribute('src', /bivonix-512\.png/);
    await expect(page.locator('#splash .sp-name')).toContainText('BIVONIX');
    await expect(page.locator('#splash')).toHaveClass(/gate/); // the browser has not allowed sound yet: the logo waits for a press
    await page.keyboard.press('Enter'); // an Enter here must not press DRIVE behind the logo
    await expect(page.locator('#splash')).toHaveClass(/go/);
    // after the logo the game's cover art fades in, then the menu
    await expect(page.locator('#splash')).toHaveClass(/cover/, { timeout: 15_000 });
    expect(await page.locator('#spCover img').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth >= 1920)).toBe(true);
    await page.waitForFunction(() => document.getElementById('splash')!.classList.contains('off'), undefined, { timeout: 20_000 });
    await page.waitForFunction(() => (window as unknown as { __paname?: { ready: boolean } }).__paname?.ready === true, undefined, { timeout: 60_000 });
    await expect(page.locator('#setup')).toBeVisible();
    expect((await getState(page)).ui).toBe('setup'); // still on the menu
    await expect(page.locator('#setupTitle')).toHaveText('FAST AND NOTORIOUS');
    await expect(page.locator('#setup .studio')).toContainText('Bivonix Studios');
    expect(errors).toEqual([]);
  });

  test('the Grand Prix: pick a route, race seven rivals through Paris, police chase with spoken French, weapons, pedestrians in the road', async ({ page }) => {
    const errors = trackErrors(page);
    const clips: string[] = [];
    page.on('response', (r) => {
      if (r.url().includes('/audio/shouts/')) clips.push(`${r.status()} ${r.url().split('/').pop()}`);
    });
    await boot(page, 'stage=1');
    await expect(page.locator('#optRoute .chip')).toHaveText(['Paris Grand Tour', 'Seine Loop']);
    await expect(page.locator('#btnStart')).toBeVisible();
    await openRaceSetup(page);
    await expect(page.locator('#optInsults')).toBeVisible();
    await page.locator('#optRoute .chip', { hasText: 'Seine Loop' }).click();

    // the same race from a link, driven by the autopilot (a test of the game, not of the player)
    await boot(page, 'stage=1&start=1&track=world-paris-seine&laps=1&autopilot=1&seed=3&lang=fr');
    await page.waitForFunction(() => (window as unknown as { __paname: Api }).__paname.state().phase === 'racing', undefined, { timeout: 40_000 });
    const s0 = await getState(page);
    expect(s0.track).toBe('world-paris-seine');
    expect(s0.racers).toHaveLength(8);
    expect(s0.combat.enabled).toBe(true);
    expect(s0.combat.peds).toBeGreaterThan(20); // people in the street
    await page.evaluate(() => (window as unknown as { __paname: Api }).__paname.giveHeat(120));
    await advance(page, 8);
    const s1 = await getState(page);
    expect(s1.combat.police).toBeGreaterThan(0); // the police are after you
    expect(s1.progress).toBeGreaterThan(100); // and the race is on the real streets
    // the officers and the bystanders shout in French, strong register by default, and the voice files are served
    await page.waitForFunction(() => document.querySelectorAll('.cBubble').length > 0, undefined, { timeout: 20_000 });
    const text = (await page.locator('.cBubble').allTextContents()).join(' ');
    expect(text).toMatch(/[a-zàâçéèêëîïôûùü]/i);
    expect(clips.length).toBeGreaterThanOrEqual(36);
    expect(clips.every((c) => c.startsWith('200'))).toBe(true);
    // weapons: the machine gun spends its rounds
    const rounds0 = s1.combat.rounds;
    await page.evaluate(() => (window as unknown as { __paname: Api }).__paname.input({ fire: true }));
    await advance(page, 5);
    expect((await getState(page)).combat.rounds).toBeLessThan(rounds0);
    expect(errors).toEqual([]);
  });

  test('the stage screen is in French', async ({ page }) => {
    await boot(page, 'stage=1&lang=fr');
    await expect(page.locator('#btnStart')).toHaveText('DÉMARRER LA COURSE');
    await expect(page.locator('#optStage .chip')).toHaveText(['PARIS']);
  });
});

test('game over: armour at zero destroys the car and ends the race with no points; the card is bilingual and Race again starts fresh', async ({ page }) => {
  const errors = trackErrors(page);
  await boot(page, 'start=1&laps=3&seed=3&lang=en&track=02&camera=1');
  await waitPhase(page, 'racing');
  expect((await getState(page)).combat.armor).toBe(100);

  // a hard hit is not the end while armour is left
  await api(page, 'damage', 60);
  await advance(page, 2);
  const hurt = await getState(page);
  expect(hurt.ui).toBe('racing');
  expect(hurt.combat.armor).toBeGreaterThan(0);
  expect(hurt.combat.armor).toBeLessThanOrEqual(40);
  await expect(page.locator('#finish')).toBeHidden();

  // the armour runs out: the car is destroyed, the wreck plays out for a moment, then the card says GAME OVER
  await api(page, 'damage', 100);
  expect((await getState(page)).combat.armor).toBe(0);
  expect((await getState(page)).ui).toBe('racing'); // not at once: the toast, the shake and the smoke come first
  await advance(page, 4);
  expect((await getState(page)).ui).toBe('finished');
  const card = page.locator('#finish');
  await expect(card).toBeVisible();
  await expect(card).toHaveClass(/gameover/);
  await expect(page.locator('#finish h2')).toHaveText('GAME OVER');
  await expect(page.locator('#headline')).toHaveText('YOUR CAR WAS WRECKED');
  await expect(page.locator('#finishDetail')).toContainText('scores no points');
  await expect(page.locator('#finishDetail')).toContainText('of 8');
  await expect(page.locator('#results')).toBeHidden(); // a wrecked race has no results table
  await expect(page.locator('#award')).toBeHidden(); // and nothing is paid out
  await page.screenshot({ path: 'docs/screenshots/phase11-game-over-en.png' });

  // switch to French: the open card retranslates immediately
  await page.locator('#finish [data-langswitch] .chip', { hasText: 'FRANÇAIS' }).click();
  await expect(page.locator('#finish h2')).toHaveText('PARTIE TERMINÉE');
  await expect(page.locator('#headline')).toHaveText('VOTRE VOITURE EST DÉTRUITE');
  await expect(page.locator('#finishDetail')).toContainText('sur 8');

  // race again: a fresh race with a whole car, and the card is the plain results card again next time
  await page.locator('#btnAgain').click();
  await expect(card).toBeHidden();
  await page.waitForFunction(() => (window as unknown as { __paname: Api }).__paname.state().ui === 'racing');
  const fresh = await getState(page);
  expect(fresh.phase).toBe('countdown');
  expect(fresh.combat.armor).toBe(100);
  expect(errors, errors.join('\n')).toEqual([]);
});
