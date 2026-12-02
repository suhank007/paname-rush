import { describe, expect, it } from 'vitest';
import {
  applyDaily,
  applyRace,
  buyPaint,
  buyVehicle,
  challengeDone,
  dailyChallenge,
  dayKey,
  defaultSave,
  migrate,
  ownsPaint,
  SAVE_VERSION,
  scoreRace,
  selectVehicle,
  VEHICLES,
  type RaceResult,
} from './save';

const result = (over: Partial<RaceResult> = {}): RaceResult => ({ track: '02-bourse-sentier', position: 1, racers: 8, difficulty: 'normal', weather: 'clear', action: true, laps: 3, kos: 0, busts: 0, bestLap: 60, time: 190, ...over });
const TRACKS = ['01-a', '02-bourse-sentier', '03-c'];

describe('save migration', () => {
  it('starts fresh, upgrades the v1 setup-only save, keeps a current save, and survives garbage', () => {
    expect(migrate(null).status).toBe('fresh');
    expect(migrate(null).save.version).toBe(SAVE_VERSION);
    const v1 = migrate({ v: 1, track: '18-montmartre', laps: 5, difficulty: 'hard', tod: 'night', weather: 'rain' });
    expect(v1.status).toBe('upgraded');
    expect(v1.save.setup).toMatchObject({ track: '18-montmartre', laps: 5, difficulty: 'hard', tod: 'night', weather: 'rain', action: true, strong: false });
    expect(v1.save.points).toBe(0);
    const s = defaultSave();
    s.points = 321;
    s.bestLap['x'] = 61.5;
    const again = migrate(JSON.parse(JSON.stringify(s)));
    expect(again.status).toBe('ok');
    expect(again.save).toEqual(s);
    for (const junk of ['nope', 42, [], { version: 2, points: -5 }, { v: 7 }]) expect(migrate(junk).status).toBe('corrupt');
  });

  it('does not touch a save written by a newer game', () => {
    const r = migrate({ version: SAVE_VERSION + 1, points: 99999 });
    expect(r.status).toBe('newer');
    expect(r.save.points).toBe(0);
  });

  it('fills in fields added later (missing keys take defaults)', () => {
    const r = migrate({ version: 2, points: 10 });
    expect(r.status).toBe('ok');
    expect(r.save.settings.master).toBeGreaterThan(0);
    expect(r.save.vehicles).toEqual(['tuktuk']);
  });
});

describe('garage', () => {
  it('buys a vehicle once, refuses when short of points, and only lets you pick what you own', () => {
    const s = defaultSave();
    const mini = VEHICLES.find((v) => v.id === 'montmartre_mini')!;
    expect(buyVehicle(s, 'montmartre_mini')).toBe('poor');
    expect(selectVehicle(s, 'montmartre_mini')).toBe(false);
    s.points = mini.cost + 50;
    expect(buyVehicle(s, 'montmartre_mini')).toBe('ok');
    expect(s.points).toBe(50);
    expect(buyVehicle(s, 'montmartre_mini')).toBe('already');
    expect(s.points).toBe(50);
    expect(buyVehicle(s, 'nonexistent')).toBe('unknown');
    expect(selectVehicle(s, 'montmartre_mini')).toBe(true);
    expect(s.vehicle).toBe('montmartre_mini');
  });

  it('paints: the first is free with the car, three tuk-tuk liveries are free, others cost points', () => {
    const s = defaultSave();
    expect(ownsPaint(s, 'tuktuk', 'default_cobalt')).toBe(true);
    expect(ownsPaint(s, 'tuktuk', 'metro_green')).toBe(true);
    expect(ownsPaint(s, 'tuktuk', 'night_neon')).toBe(false);
    expect(buyPaint(s, 'tuktuk', 'night_neon')).toBe('poor');
    s.points = 200;
    expect(buyPaint(s, 'tuktuk', 'night_neon')).toBe('ok');
    expect(s.points).toBe(50);
    expect(selectVehicle(s, 'tuktuk', 'night_neon')).toBe(true);
    expect(buyPaint(s, 'paname_rocket', 'ice')).toBe('locked');
    expect(selectVehicle(s, 'tuktuk', 'seine_blue')).toBe(false);
  });
});

describe('points', () => {
  it('pays by position, laps, KOs, new best laps, rain and difficulty', () => {
    const s = defaultSave();
    expect(scoreRace(s, result({ position: 1 })).total).toBe(120);
    expect(scoreRace(s, result({ position: 8 })).total).toBe(10);
    expect(scoreRace(s, result({ position: 1, laps: 1 })).total).toBe(60); // a one-lap race pays half
    const ko = scoreRace(s, result({ position: 4, kos: 20 }));
    expect(ko.lines.find((l) => l.key === 'kos')!.points).toBe(30); // capped
    expect(scoreRace(s, result({ kos: 5, action: false })).lines.some((l) => l.key === 'kos')).toBe(false);
    const hard = scoreRace(s, result({ difficulty: 'hard' }));
    expect(hard.total).toBe(156);
    expect(scoreRace(s, result({ difficulty: 'easy' })).total).toBe(96);
    expect(scoreRace(s, result({ weather: 'rain' })).total).toBe(144);
  });

  it('records stats and best laps and pays a bonus only for beating an existing best', () => {
    const s = defaultSave();
    const first = applyRace(s, result({ bestLap: 60 }));
    expect(first.newBestLap).toBe(true);
    expect(first.lines.some((l) => l.key === 'bestLap')).toBe(false); // nothing to beat the first time
    const faster = applyRace(s, result({ bestLap: 58, position: 2 }));
    expect(faster.lines.find((l) => l.key === 'bestLap')!.points).toBe(25);
    const slower = applyRace(s, result({ bestLap: 70 }));
    expect(slower.newBestLap).toBe(false);
    expect(s.bestLap['02-bourse-sentier']).toBe(58);
    expect(s.stats.races).toBe(3);
    expect(s.stats.wins).toBe(2);
    expect(s.points).toBe(s.earned);
  });
});

describe('daily challenge', () => {
  it('is the same for everyone on a day and changes from day to day', () => {
    expect(dailyChallenge('2026-12-01', TRACKS)).toEqual(dailyChallenge('2026-12-01', TRACKS));
    const kinds = new Set(Array.from({ length: 40 }, (_, i) => dailyChallenge(dayKey(Date.UTC(2026, 11, 1 + i)), TRACKS).kind));
    expect(kinds.size).toBeGreaterThanOrEqual(4);
    expect(dayKey(Date.UTC(2026, 11, 1, 23, 59))).toBe('2026-12-01');
  });

  it('judges each kind of challenge', () => {
    const base = { date: '2026-12-01', reward: 150 };
    expect(challengeDone({ ...base, kind: 'ko', target: 6, track: '' }, result({ kos: 6 }))).toBe(true);
    expect(challengeDone({ ...base, kind: 'ko', target: 6, track: '' }, result({ kos: 5 }))).toBe(false);
    expect(challengeDone({ ...base, kind: 'podium', target: 3, track: '02-bourse-sentier' }, result({ position: 3 }))).toBe(true);
    expect(challengeDone({ ...base, kind: 'podium', target: 3, track: '01-a' }, result({ position: 1 }))).toBe(false);
    expect(challengeDone({ ...base, kind: 'rainFinish', target: 4, track: '' }, result({ weather: 'rain', position: 4 }))).toBe(true);
    expect(challengeDone({ ...base, kind: 'hardFinish', target: 5, track: '' }, result({ difficulty: 'normal' }))).toBe(false);
    expect(challengeDone({ ...base, kind: 'quickLap', target: 62, track: '' }, result({ bestLap: 61 }))).toBe(true);
  });

  it('pays once per day, and builds a streak over consecutive days only', () => {
    const s = defaultSave();
    const day = (d: number): string => dayKey(Date.UTC(2026, 11, d));
    const win = (date: string) => ({ date, kind: 'podium' as const, target: 3, track: '', reward: 150 });
    expect(applyDaily(s, win(day(1)), result({ position: 9 }))).toBe(0);
    expect(applyDaily(s, win(day(1)), result())).toBe(150);
    expect(applyDaily(s, win(day(1)), result())).toBe(0); // already paid today
    expect(s.daily.streak).toBe(1);
    expect(applyDaily(s, win(day(2)), result())).toBe(175); // streak 2: +25
    expect(applyDaily(s, win(day(5)), result())).toBe(150); // a gap resets the streak
    expect(s.daily.streak).toBe(1);
  });
});
