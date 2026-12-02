import { describe, expect, it } from 'vitest';
import { Autopilot } from '../ai/autopilot';
import { Race } from '../race/race';
import { buildTestTrack } from '../track/testTrack';
import { parseTrack } from '../track/schema';
import { Track } from '../track/track';
import { carParams, carStats, CAR_SPECS, PLAYER_CARS, POLICE_CARS } from './cars';
import { makeInput } from './types';

const track = new Track(parseTrack(buildTestTrack()));

describe('cars', () => {
  it('nine garage cars and three patrol cars, each with its own numbers', () => {
    expect(PLAYER_CARS).toHaveLength(9);
    expect(POLICE_CARS).toHaveLength(3);
    expect(new Set(CAR_SPECS.map((c) => c.top)).size).toBeGreaterThanOrEqual(10);
    expect(new Set(CAR_SPECS.map((c) => c.acc)).size).toBeGreaterThanOrEqual(10);
    for (const c of CAR_SPECS) {
      const p = carParams(c.id);
      for (const v of Object.values(p)) expect(Number.isFinite(v)).toBe(true);
      expect(p.bodyRadius * 2).toBeLessThanOrEqual(c.width); // the collision body is no wider than the car
      expect(p.bodyOffset * 2 + p.bodyRadius * 2).toBeLessThanOrEqual(c.length + 0.01);
      expect(p.maxSpeed).toBeCloseTo(c.top / 3.6, 6);
    }
  });

  it('the fastest car is the Daytona, the best drifters are the Supra and the R34, the heaviest turns widest', () => {
    const byTop = [...PLAYER_CARS].sort((a, b) => b.top - a.top);
    expect(byTop[0]!.id).toBe('daytona');
    const drift = [...PLAYER_CARS].sort((a, b) => carParams(a.id).kLatDrift - carParams(b.id).kLatDrift);
    expect(drift.slice(0, 2).map((c) => c.id).sort()).toEqual(['r34', 'supra']);
    expect(carParams('daytona').turnRadiusLow).toBeGreaterThan(carParams('evo').turnRadiusLow);
    expect(carStats('supra').drift).toBeGreaterThan(carStats('ice').drift);
  });

  it('only the 1970 Charger lifts its front wheels at the start', () => {
    expect(CAR_SPECS.filter((c) => c.wheelie).map((c) => c.id)).toEqual(['charger']);
  });

  it('every car can be driven round the test track by the autopilot with its own constants', () => {
    for (const c of PLAYER_CARS) {
      const race = new Race(track, { laps: 1, difficulty: 'normal', seed: 9, rivals: 0, playerCar: c.id, combat: false });
      const pilot = new Autopilot(track, { skill: 0.9, drift: 'tight' }, carParams(c.id));
      const input = makeInput();
      let t = 0;
      for (; t < 60 * 240 && !race.playerFinished; t++) {
        pilot.drive(race.player, input);
        race.step(input);
      }
      expect(race.playerFinished, `${c.id} should finish a lap`).toBe(true);
    }
  });
});
