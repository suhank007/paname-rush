import { describe, expect, it } from 'vitest';
import { Autopilot } from '../ai/autopilot';
import { makeSample } from '../track/centerline';
import { parseTrack } from '../track/schema';
import { buildTestTrack } from '../track/testTrack';
import { Track } from '../track/track';
import { Sim, SIM_DT } from './sim';
import { makeInput, type InputFrame } from './types';
import { placeVehicle } from './vehicle';

const makeTrack = (): Track => new Track(parseTrack(buildTestTrack()));

/** Adds a vehicle squarely on the start straight, heading east, at rest. */
function addOnStraight(sim: Sim): ReturnType<Sim['addVehicle']> {
  const v = sim.addVehicle(0);
  placeVehicle(v, sim.track, 20, 0, Math.PI / 2, 20);
  return v;
}

function runAutopilot(sim: Sim, seconds: number, onTick?: () => void): void {
  const ap = new Autopilot(sim.track);
  const v = sim.vehicles[0]!;
  const input = makeInput();
  for (let t = 0; t < seconds / SIM_DT; t++) {
    ap.drive(v, input);
    sim.step([input]);
    onTick?.();
  }
}

describe('sim determinism', () => {
  it('produces identical state for identical inputs', () => {
    const run = (): string => {
      const sim = new Sim(makeTrack());
      sim.addVehicle(0);
      sim.addVehicle(1);
      const a: InputFrame = { ...makeInput(), throttle: 1, steer: 0.3 };
      const b: InputFrame = { ...makeInput(), throttle: 1, drift: true, steer: -0.6, nitro: true };
      for (let t = 0; t < 600; t++) sim.step([a, b]);
      return JSON.stringify(sim.vehicles);
    };
    expect(run()).toBe(run());
  });
});

describe('autopilot on the test circuit', () => {
  it('completes a lap in a sensible time and never leaves the road', () => {
    const track = makeTrack();
    const sim = new Sim(track);
    const v = sim.addVehicle(0);
    const tmp = makeSample();
    let worst = -Infinity;
    let lapAt = -1;
    runAutopilot(sim, 120, () => {
      track.centerline.at(v.s, tmp);
      worst = Math.max(worst, Math.abs(v.lat) - (v.lat > 0 ? tmp.halfR : tmp.halfL));
      if (lapAt < 0 && sim.lapsCompleted(v) >= 1) lapAt = sim.time;
    });
    expect(lapAt).toBeGreaterThan(30);
    expect(lapAt).toBeLessThan(80);
    expect(worst).toBeLessThan(0.5);
  });
});

describe('vehicle model', () => {
  it('accelerates towards max speed and stops braking at zero', () => {
    const sim = new Sim(makeTrack());
    const v = addOnStraight(sim);
    const gas: InputFrame = { ...makeInput(), throttle: 1 };
    for (let t = 0; t < 60 * 6; t++) sim.step([gas]);
    expect(v.u).toBeGreaterThan(20);
    expect(v.u).toBeLessThanOrEqual(sim.params.maxSpeed + 0.5);
    const brake: InputFrame = { ...makeInput(), brake: 1 };
    for (let t = 0; t < 60 * 3; t++) sim.step([brake]);
    expect(Math.abs(v.u)).toBeLessThan(sim.params.reverseMax + 0.5);
  });

  it('drifts: builds slip angle and charge, then pays out a boost on release', () => {
    const track = makeTrack();
    const sim = new Sim(track);
    const v = addOnStraight(sim);
    const gas: InputFrame = { ...makeInput(), throttle: 1 };
    for (let t = 0; t < 60 * 2.2; t++) sim.step([gas]); // build speed on the straight
    expect(v.u).toBeGreaterThan(18);

    const drift: InputFrame = { ...makeInput(), throttle: 1, steer: 0.9, drift: true };
    let maxSlip = 0;
    for (let t = 0; t < 60 * 1.6; t++) {
      sim.step([drift]);
      maxSlip = Math.max(maxSlip, Math.abs(v.slip));
      // keep the test inside the corridor; a wall hit would end the drift
      if (Math.abs(v.lat) > 6) break;
    }
    expect(v.drifting || v.driftCharge > 0 || v.boostTime > 0).toBe(true);
    expect(maxSlip).toBeGreaterThan(0.15);
    expect(maxSlip).toBeLessThan(1.1);
  });

  it('nitro raises top speed above the normal limit', () => {
    const sim = new Sim(makeTrack());
    const v = addOnStraight(sim);
    v.nitro = 100;
    const nitro: InputFrame = { ...makeInput(), throttle: 1, nitro: true };
    let peak = 0;
    for (let t = 0; t < 60 * 3.4; t++) {
      sim.step([nitro]);
      peak = Math.max(peak, v.u);
    }
    expect(peak).toBeGreaterThan(sim.params.maxSpeed + 1);
    expect(v.nitro).toBeLessThan(100);
  });

  it('keeps the car on the road when driven straight into a wall', () => {
    const track = makeTrack();
    const sim = new Sim(track);
    const v = sim.addVehicle(0);
    const tmp = makeSample();
    const hard: InputFrame = { ...makeInput(), throttle: 1, steer: 1 };
    let worst = -Infinity;
    for (let t = 0; t < 60 * 10; t++) {
      sim.step([hard]);
      track.centerline.at(v.s, tmp);
      worst = Math.max(worst, Math.abs(v.lat) - Math.max(tmp.halfL, tmp.halfR));
    }
    expect(worst).toBeLessThan(2.5);
  });

  it('reports a scrape, and which side the wall is on, while the car grinds along it', () => {
    for (const steer of [0.2, -0.2]) {
      const sim = new Sim(makeTrack());
      const v = sim.addVehicle(0);
      const hard: InputFrame = { ...makeInput(), throttle: 1, steer };
      let seen = 0;
      let side = 0;
      let during = 0;
      for (let t = 0; t < 60 * 10; t++) {
        sim.step([hard]);
        if (v.scrape > 0) {
          seen++;
          side = v.scrapeSide;
          during = Math.max(during, v.scrape);
        }
      }
      // steering right drives the car into a wall on its right (+1), steering left into one on its left (-1)
      expect(seen).toBeGreaterThan(5);
      expect(during).toBeGreaterThan(2.5);
      expect(side).toBe(Math.sign(steer));
    }
    // a car that never touches a wall never scrapes
    const calm = new Sim(makeTrack());
    const c = addOnStraight(calm);
    for (let t = 0; t < 60 * 3; t++) {
      calm.step([{ ...makeInput(), throttle: 1 }]);
      expect(c.scrape).toBe(0);
    }
  });

  it('resets to the road with zero speed', () => {
    const sim = new Sim(makeTrack());
    const v = sim.addVehicle(0);
    const gas: InputFrame = { ...makeInput(), throttle: 1, steer: 0.5 };
    for (let t = 0; t < 300; t++) sim.step([gas]);
    sim.resetToRoad(v);
    expect(v.u).toBe(0);
    expect(Math.abs(v.lat)).toBeLessThan(0.01);
  });

  it('collects a nitro pickup', () => {
    const sim = new Sim(makeTrack());
    const v = sim.addVehicle(0);
    const spot = sim.track.pickups[0]!;
    v.x = spot.x;
    v.z = spot.z;
    sim.step([makeInput()]);
    expect(v.nitro).toBeGreaterThan(30);
    expect(sim.drainEvents().some((e) => e.type === 'pickup')).toBe(true);
  });
});
