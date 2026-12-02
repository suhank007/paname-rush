import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Track, makeProjection, makeSample, parseTrack } from '@paname/shared';
import {
  BROWSER_COOLDOWN,
  NOTICE_RANGE,
  NOTICE_SPEED,
  OFFICER_COOLDOWN,
  OFFICER_HOLD,
  SHOWCASES,
  parapetAt,
  planStreet,
  scooterAt,
  stepBrowser,
  stepOfficer,
  stepScooter,
  type BrowserState,
  type OfficerState,
  type ScooterState,
  type Spot,
} from './streetLife';

const ID = '01-louvre-palais-royal';
const file = resolve(__dirname, '../../../../data/derived', ID, 'track.json');
const have = existsSync(file);
const spec = SHOWCASES[ID]!;

describe.skipIf(!have)('showcase street on the Louvre route', () => {
  const track = new Track(parseTrack(JSON.parse(readFileSync(file, 'utf8'))));
  const cl = track.centerline;
  const plan = planStreet(spec, cl);
  const proj = makeProjection();
  const tmp = makeSample();

  /** Signed lateral distance of a spot from the race line (positive on the river side) and the road's half width there. */
  const lateral = (s: Spot): { lat: number; half: number } => {
    cl.project(s.x, s.z, 0, proj, 12);
    cl.at(proj.s, tmp);
    // left of travel = (cos h, -sin h); the river is on the left
    const lx = Math.cos(tmp.h);
    const lz = -Math.sin(tmp.h);
    return { lat: (s.x - tmp.x) * lx + (s.z - tmp.z) * lz, half: Math.max(tmp.halfL, tmp.halfR) };
  };

  it('places every stall, officer, newsstand and column clear of the driving lane, on the river side', () => {
    const all: Array<[string, Spot[]]> = [['stall', plan.stalls], ['officer', plan.officers], ['kiosk', plan.kiosks], ['morris', plan.morris], ['browser', plan.browsers]];
    for (const [name, spots] of all) {
      expect(spots.length, name).toBeGreaterThan(0);
      for (const sp of spots) {
        const { lat, half } = lateral(sp);
        expect(lat, `${name} at s=${sp.s.toFixed(0)} is on the wrong side`).toBeGreaterThan(0);
        expect(lat, `${name} at s=${sp.s.toFixed(0)} is only ${(lat - half).toFixed(1)} m from the road edge`).toBeGreaterThan(half + 2.5);
      }
    }
  });

  it('stands each stall against the parapet, not in the river and not out in the verge', () => {
    for (const sp of plan.stalls) {
      const { lat } = lateral(sp);
      const wall = parapetAt(spec, sp.s, cl.length);
      expect(lat, `stall at s=${sp.s.toFixed(0)}`).toBeLessThan(wall - 0.5);
      expect(lat, `stall at s=${sp.s.toFixed(0)}`).toBeGreaterThan(wall - 1.6);
    }
  });

  it('turns every stall, officer and newsstand to face the road', () => {
    for (const sp of [...plan.stalls, ...plan.officers, ...plan.kiosks]) {
      cl.at(sp.s, tmp);
      const lx = Math.cos(tmp.h);
      const lz = -Math.sin(tmp.h);
      const front = [Math.sin(sp.yaw), Math.cos(sp.yaw)]; // the model's +Z after the yaw
      expect(front[0]! * -lx + front[1]! * -lz, `at s=${sp.s.toFixed(0)}`).toBeGreaterThan(0.99);
    }
  });

  it('keeps the parapet distance continuous around the lap, including across the start line', () => {
    let prev = parapetAt(spec, 0, cl.length);
    for (let s = 1; s < cl.length; s += 1) {
      const v = parapetAt(spec, s, cl.length);
      expect(Math.abs(v - prev), `jump at s=${s}`).toBeLessThan(0.5);
      prev = v;
    }
  });

  it('moves the scooter rider along a smooth line on the pavement, never in a lane, through the start line and back', () => {
    let prev = scooterAt(spec, cl, 0);
    let crossedStart = false;
    for (let t = 0.1; t < 260; t += 0.1) {
      const sp = scooterAt(spec, cl, t);
      expect(Math.hypot(sp.x - prev.x, sp.z - prev.z), `jump at t=${t.toFixed(1)}`).toBeLessThan(spec.scooter.speed * 0.1 * 1.6 + 0.01);
      if (sp.s < prev.s - 100) crossedStart = true;
      const { lat, half } = lateral(sp);
      expect(lat).toBeGreaterThan(half + 2.5);
      prev = sp;
    }
    expect(crossedStart, 'the rider rides through the start line').toBe(true);
  });
});

describe('officer reactions', () => {
  const at = { x: 0, z: 0 };
  const fresh = (): OfficerState => ({ pose: 'idle', yaw: 0, hold: 0, cooldown: 0 });
  const DT = 1 / 60;

  it('ignores a slow car and a fast car that is far away', () => {
    const o = fresh();
    for (let i = 0; i < 300; i++) {
      expect(stepOfficer(o, DT, at, 0, { x: 5, z: 0, speed: NOTICE_SPEED - 3 })).toBe(false);
      expect(stepOfficer(o, DT, at, 0, { x: NOTICE_RANGE + 8, z: 0, speed: 40 })).toBe(false);
    }
    expect(o.pose).toBe('idle');
  });

  it('turns towards a fast car going by close, blows the whistle once, holds the pose, then goes back to watching the road', () => {
    const o = fresh();
    const car = { x: 10, z: 0, speed: 30 }; // to the officer's +x; idle yaw faces +z
    let whistles = 0;
    let firstTurn = 0;
    for (let i = 0; i < 60 * 12; i++) {
      if (stepOfficer(o, DT, at, 0, car)) whistles++;
      if (o.pose === 'whistle' && i < 60 && Math.abs(o.yaw) > 0.3 && firstTurn === 0) firstTurn = i;
    }
    expect(whistles, 'one whistle within the cooldown window').toBeGreaterThanOrEqual(1);
    expect(firstTurn, 'the officer turns to follow the car').toBeGreaterThan(0);
    // after the hold the officer is back to idle (the car is still there, so the cooldown must have kept it from re-triggering at once)
    const o2 = fresh();
    expect(stepOfficer(o2, DT, at, 0, car)).toBe(true);
    for (let i = 0; i < Math.ceil((OFFICER_HOLD + 0.2) * 60); i++) expect(stepOfficer(o2, DT, at, 0, car)).toBe(false);
    expect(o2.pose).toBe('idle');
    expect(o2.cooldown).toBeGreaterThan(0);
    expect(o2.cooldown).toBeLessThan(OFFICER_COOLDOWN);
  });

  it('turns no faster than a person can', () => {
    const o = fresh();
    stepOfficer(o, DT, at, 0, { x: -10, z: -0.001, speed: 30 }); // the car is directly behind the officer
    const y0 = o.yaw;
    for (let i = 0; i < 5; i++) stepOfficer(o, DT, at, 0, { x: -10, z: -0.001, speed: 30 });
    expect(Math.abs(o.yaw - y0)).toBeLessThan(6 * DT * 5 + 1e-6);
  });
});

describe('browser and scooter reactions', () => {
  const DT = 1 / 60;
  const at = { x: 0, z: 0 };

  it('a browser steps back from a fast car, calls out once, and eases back to the stall', () => {
    const b: BrowserState = { back: 0, hold: 0, cooldown: 0 };
    const car = { x: 12, z: 0, speed: 30 };
    let calls = 0;
    let peak = 0;
    for (let i = 0; i < 60 * 3; i++) {
      if (stepBrowser(b, DT, at, car)) calls++;
      peak = Math.max(peak, b.back);
    }
    expect(calls).toBe(1);
    expect(peak).toBeGreaterThan(0.9);
    for (let i = 0; i < 60 * 3; i++) stepBrowser(b, DT, at, { x: 80, z: 0, speed: 30 });
    expect(b.back).toBeLessThan(0.01);
    expect(b.cooldown).toBeLessThanOrEqual(BROWSER_COOLDOWN);
  });

  it('the scooter rider wobbles and shouts for a close fast car, and not for a slow one', () => {
    const slow: ScooterState = { wobble: 0, hold: 0, cooldown: 0 };
    for (let i = 0; i < 120; i++) expect(stepScooter(slow, DT, at, { x: 6, z: 0, speed: 8 })).toBe(false);
    expect(slow.wobble).toBe(0);
    const fast: ScooterState = { wobble: 0, hold: 0, cooldown: 0 };
    let calls = 0;
    for (let i = 0; i < 90; i++) if (stepScooter(fast, DT, at, { x: 6, z: 0, speed: 30 })) calls++;
    expect(calls).toBe(1);
    expect(fast.wobble).toBeGreaterThan(0.1);
  });
});
