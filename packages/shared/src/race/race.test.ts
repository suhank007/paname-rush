import { describe, expect, it } from 'vitest';
import { Autopilot } from '../ai/autopilot';
import { SIM_DT } from '../sim/sim';
import { makeInput } from '../sim/types';
import { makeSample } from '../track/centerline';
import { parseTrack } from '../track/schema';
import { buildTestTrack } from '../track/testTrack';
import { Track } from '../track/track';
import { COUNTDOWN_TICKS, Race, type Difficulty } from './race';

const track = new Track(parseTrack(buildTestTrack()));

/** Runs a race with the player driven by an autopilot until the player finishes, then fast-forwards the rest. */
function runRace(difficulty: Difficulty, seed: number, laps = 3, playerSkill = 0.95): Race {
  const race = new Race(track, { laps, difficulty, seed });
  const ap = new Autopilot(track, { skill: playerSkill, drift: 'tight' });
  const input = makeInput();
  for (let t = 0; t < 60 * 300 && !race.playerFinished; t++) {
    ap.drive(race.player, input);
    race.step(input);
  }
  race.finishAll(150);
  return race;
}

const summary = (race: Race): string =>
  JSON.stringify(race.standings().map((s) => [s.racer.index, s.position, race.finishTime(s.racer.index), s.racer.lapTimes]));

describe('race: countdown and start', () => {
  it('holds every car on the grid until the lights go out, then raises "go"', () => {
    const race = new Race(track, { laps: 1, difficulty: 'normal', seed: 1 });
    const start = race.sim.vehicles.map((v) => [v.x, v.z]);
    const full = { ...makeInput(), throttle: 1 };
    const events: string[] = [];
    for (let t = 0; t < COUNTDOWN_TICKS - 1; t++) {
      race.step(full);
      for (const e of race.drainEvents()) events.push(`${e.type}:${e.value}`);
    }
    expect(race.phase).toBe('countdown');
    race.sim.vehicles.forEach((v, i) => {
      expect(Math.hypot(v.x - start[i]![0]!, v.z - start[i]![1]!)).toBeLessThan(0.01);
    });
    expect(events).toEqual(['countdown:3', 'countdown:2', 'countdown:1']);
    race.step(full);
    expect(race.phase).toBe('racing');
    expect(race.drainEvents().some((e) => e.type === 'go')).toBe(true);
  });

  it('places the player in the requested grid slot and the rivals around them', () => {
    const race = new Race(track, { laps: 1, difficulty: 'easy', seed: 3, playerSlot: 2 });
    expect(race.playerIndex).toBe(2);
    expect(race.racers.filter((r) => r.isPlayer)).toHaveLength(1);
    expect(race.racers).toHaveLength(8);
    expect(new Set(race.racers.map((r) => r.name)).size).toBe(8); // rivals have distinct names, the player has ''
  });
});

describe('race: full 3-lap, 8-car race (Phase 2 exit gate)', () => {
  it('is deterministic: same config, same standings, times and lap splits', () => {
    expect(summary(runRace('normal', 7))).toBe(summary(runRace('normal', 7)));
  });

  it('different seeds give different races', () => {
    expect(summary(runRace('normal', 7))).not.toBe(summary(runRace('normal', 8)));
  });

  it('every racer finishes all laps and standings are a clean permutation', () => {
    const race = runRace('normal', 11);
    expect(race.phase).toBe('finished');
    const st = race.standings();
    expect(st.map((s) => s.position)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(new Set(st.map((s) => s.racer.index)).size).toBe(8);
    for (const s of st) {
      expect(s.finished).toBe(true);
      expect(s.racer.lapTimes).toHaveLength(3);
      const t = race.finishTime(s.racer.index)!;
      expect(t).toBeGreaterThan(90);
      expect(t).toBeLessThan(160);
      expect(s.racer.lapTimes.reduce((a, b) => a + b, 0)).toBeCloseTo(t, 1);
    }
    // finishers are ordered by time
    const times = st.map((s) => race.finishTime(s.racer.index)!);
    expect([...times].sort((a, b) => a - b)).toEqual(times);
  });

  it('rivals stay on the road', () => {
    const race = new Race(track, { laps: 1, difficulty: 'hard', seed: 5 });
    const ap = new Autopilot(track, { skill: 1 });
    const input = makeInput();
    const tmp = makeSample();
    let worst = -Infinity;
    for (let t = 0; t < 60 * 70; t++) {
      ap.drive(race.player, input);
      race.step(input);
      for (const v of race.sim.vehicles) {
        track.centerline.at(v.s, tmp);
        worst = Math.max(worst, Math.abs(v.lat) - Math.max(tmp.halfL, tmp.halfR));
      }
    }
    expect(worst).toBeLessThan(2.5);
  });
});

describe('race: difficulty tiers', () => {
  it('rivals get faster from easy to normal to hard', () => {
    const meanRival = (d: Difficulty): number => {
      const race = runRace(d, 21);
      const times = race.racers.filter((r) => !r.isPlayer).map((r) => race.finishTime(r.index)!);
      return times.reduce((a, b) => a + b, 0) / times.length;
    };
    const easy = meanRival('easy');
    const normal = meanRival('normal');
    const hard = meanRival('hard');
    expect(easy).toBeGreaterThan(normal + 3);
    expect(normal).toBeGreaterThan(hard + 0.5);
  });
});

describe('race: edge cases', () => {
  it('a player who never moves ends last and unfinished while the rivals all finish', () => {
    const race = new Race(track, { laps: 1, difficulty: 'normal', seed: 2 });
    const idle = makeInput();
    for (let t = 0; t < 60 * 200 && race.racers.some((r) => !r.isPlayer && !r.finished); t++) race.step(idle);
    race.finishAll(5);
    expect(race.racers.filter((r) => !r.isPlayer).every((r) => r.finished)).toBe(true);
    expect(race.playerFinished).toBe(false);
    expect(race.position(race.playerIndex)).toBe(8);
  });

  it('lap logging only counts forward progress: reversing over the line is not a lap', () => {
    const race = new Race(track, { laps: 3, difficulty: 'easy', seed: 4, rivals: 0 });
    const back = { ...makeInput(), brake: 1 };
    for (let t = 0; t < COUNTDOWN_TICKS + 60 * 20; t++) race.step(back);
    expect(race.lapsDone(race.playerIndex)).toBe(0);
    expect(race.playerFinished).toBe(false);
  });

  it('a one-lap race with no rivals finishes in about one autopilot lap', () => {
    const race = new Race(track, { laps: 1, difficulty: 'easy', seed: 1, rivals: 0 });
    const ap = new Autopilot(track, { skill: 1 });
    const input = makeInput();
    while (!race.playerFinished && race.time < 100) {
      ap.drive(race.player, input);
      race.step(input);
    }
    expect(race.playerFinished).toBe(true);
    expect(race.finishTime(0)!).toBeGreaterThan(35);
    expect(race.finishTime(0)!).toBeLessThan(50);
    expect(race.time).toBeCloseTo(race.finishTime(0)!, 1);
    expect(SIM_DT).toBeCloseTo(1 / 60, 8);
  });
});
