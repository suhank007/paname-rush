import { z } from 'zod';
import { hashSeed, Rng } from '../rng';

/**
 * The player's persistent profile: points, unlocks, best times, stats, the daily challenge, settings and the last setup
 * choices. Pure data + functions (no storage, no clock): the client reads and writes it, a future server could too.
 * Versioned: `migrate` upgrades anything older and refuses anything newer without destroying it.
 */
export const SAVE_VERSION = 2;

export const DIFFICULTIES = ['easy', 'normal', 'hard'] as const;
export const TIMES = ['morning', 'sunset', 'night'] as const;

const SetupSchema = z.object({
  track: z.string().default(''),
  laps: z.union([z.literal(1), z.literal(3), z.literal(5)]).default(3),
  difficulty: z.enum(DIFFICULTIES).default('normal'),
  tod: z.enum(TIMES).default('morning'),
  weather: z.enum(['clear', 'rain']).default('clear'),
  action: z.boolean().default(true),
  strong: z.boolean().default(false),
});
export type SavedSetup = z.infer<typeof SetupSchema>;

const SettingsSchema = z.object({
  master: z.number().min(0).max(1).default(0.8),
  sfx: z.number().min(0).max(1).default(1),
  music: z.number().min(0).max(1).default(0.6),
  quality: z.enum(['auto', 'high', 'low']).default('auto'),
  lang: z.enum(['en', 'fr']).nullable().default(null),
  touchControls: z.enum(['auto', 'on', 'off']).default('auto'),
  reduceMotion: z.boolean().default(false),
});
export type Settings = z.infer<typeof SettingsSchema>;

const StatsSchema = z.object({
  races: z.number().int().min(0).default(0),
  wins: z.number().int().min(0).default(0),
  podiums: z.number().int().min(0).default(0),
  kos: z.number().int().min(0).default(0),
  busts: z.number().int().min(0).default(0),
  seconds: z.number().min(0).default(0),
});
export type Stats = z.infer<typeof StatsSchema>;

const DailySchema = z.object({
  /** The day (YYYY-MM-DD, UTC) this state belongs to. */
  date: z.string().default(''),
  done: z.boolean().default(false),
  /** Consecutive days with a completed challenge, and the last day it was completed. */
  streak: z.number().int().min(0).default(0),
  lastDone: z.string().default(''),
});
export type DailyState = z.infer<typeof DailySchema>;

export const SaveSchema = z.object({
  version: z.literal(SAVE_VERSION),
  points: z.number().int().min(0).default(0),
  earned: z.number().int().min(0).default(0),
  vehicles: z.array(z.string()).default(['tuktuk']),
  /** Paint (livery) ids owned per vehicle. */
  paints: z.record(z.string(), z.array(z.string())).default({}),
  vehicle: z.string().default('tuktuk'),
  paint: z.record(z.string(), z.string()).default({}),
  bestLap: z.record(z.string(), z.number()).default({}),
  stats: StatsSchema.default({ races: 0, wins: 0, podiums: 0, kos: 0, busts: 0, seconds: 0 }),
  daily: DailySchema.default({ date: '', done: false, streak: 0, lastDone: '' }),
  settings: SettingsSchema.default({ master: 0.8, sfx: 1, music: 0.6, quality: 'auto', lang: null, touchControls: 'auto', reduceMotion: false }),
  setup: SetupSchema.default({ track: '', laps: 3, difficulty: 'normal', tod: 'morning', weather: 'clear', action: true, strong: false }),
});
export type Save = z.infer<typeof SaveSchema>;

export const defaultSave = (): Save => SaveSchema.parse({ version: SAVE_VERSION });

export interface MigrationResult {
  save: Save;
  /** 'fresh' (nothing stored), 'ok' (current version), 'upgraded' (older), 'corrupt' (unreadable, replaced), 'newer' (made by a newer game, left alone). */
  status: 'fresh' | 'ok' | 'upgraded' | 'corrupt' | 'newer';
}

/**
 * Turns whatever was stored into a valid current save. v1 was only the setup screen's choices ({ v: 1, track, laps, ... }).
 * A save from a NEWER game version is not parsed or rewritten: the caller keeps the raw text and plays with a default save.
 */
export function migrate(raw: unknown): MigrationResult {
  if (raw === null || raw === undefined) return { save: defaultSave(), status: 'fresh' };
  if (typeof raw !== 'object' || Array.isArray(raw)) return { save: defaultSave(), status: 'corrupt' };
  const o = raw as Record<string, unknown>;
  if (typeof o['version'] === 'number' && o['version'] > SAVE_VERSION) return { save: defaultSave(), status: 'newer' };
  if (o['version'] === SAVE_VERSION) {
    const r = SaveSchema.safeParse(o);
    return r.success ? { save: r.data, status: 'ok' } : { save: defaultSave(), status: 'corrupt' };
  }
  if (o['v'] === 1) {
    // v1: the setup choices only
    const setup = SetupSchema.safeParse({ track: o['track'], laps: o['laps'], difficulty: o['difficulty'], tod: o['tod'], weather: o['weather'] });
    const save = defaultSave();
    if (setup.success) save.setup = setup.data;
    return { save, status: 'upgraded' };
  }
  return { save: defaultSave(), status: 'corrupt' };
}

// ------------------------------------------------------------------------------------------------ vehicles

export interface VehicleDef {
  id: string;
  /** Points to unlock. */
  cost: number;
  /** Paint ids (the first is free with the vehicle); costs for the others are `paintCost`. */
  paints: readonly string[];
  /** Small tuning offsets for the player's own car only (rivals always drive stock tuk-tuks): fractions around 1. */
  tune: { maxSpeed: number; accel: number; grip: number; steer: number };
}

/** The garage. Original die-cast-style toy racers (no real brands, no Mattel / Hot Wheels marks) plus the tuk-tuk. */
export const VEHICLES: readonly VehicleDef[] = [
  { id: 'tuktuk', cost: 0, paints: ['default_cobalt', 'haussmann_cream', 'metro_green', 'tricolore', 'pigalle_red', 'seine_blue', 'eiffel_bronze', 'night_neon', 'zinc_roof'], tune: { maxSpeed: 1, accel: 1, grip: 1, steer: 1 } },
  { id: 'montmartre_mini', cost: 600, paints: ['sunny', 'mint', 'coral', 'plum'], tune: { maxSpeed: 0.96, accel: 1.08, grip: 1.05, steer: 1.12 } },
  { id: 'paname_rocket', cost: 1200, paints: ['flame', 'ice', 'lime', 'violet'], tune: { maxSpeed: 1.07, accel: 1.02, grip: 0.95, steer: 0.97 } },
  { id: 'metro_muscle', cost: 2200, paints: ['racing', 'graphite', 'bordeaux', 'gold'], tune: { maxSpeed: 1.03, accel: 1.12, grip: 0.97, steer: 0.95 } },
  { id: 'seine_streak', cost: 3500, paints: ['pearl', 'azure', 'sunset', 'jade'], tune: { maxSpeed: 1.05, accel: 1.05, grip: 1.02, steer: 1.03 } },
];

export const PAINT_COST = 150;
/** The first three tuk-tuk liveries are free. */
export const FREE_TUKTUK_PAINTS = 3;

export const vehicleDef = (id: string): VehicleDef | undefined => VEHICLES.find((v) => v.id === id);

export function ownsVehicle(save: Save, id: string): boolean {
  return save.vehicles.includes(id);
}

export function ownsPaint(save: Save, vehicle: string, paint: string): boolean {
  const def = vehicleDef(vehicle);
  if (!def) return false;
  const i = def.paints.indexOf(paint);
  if (i < 0) return false;
  if (i === 0) return ownsVehicle(save, vehicle);
  if (vehicle === 'tuktuk' && i < FREE_TUKTUK_PAINTS) return true;
  return (save.paints[vehicle] ?? []).includes(paint);
}

export type PurchaseResult = 'ok' | 'already' | 'poor' | 'unknown' | 'locked';

/** Buys a vehicle with points. Idempotent: buying what you own is a no-op (no charge). */
export function buyVehicle(save: Save, id: string): PurchaseResult {
  const def = vehicleDef(id);
  if (!def) return 'unknown';
  if (ownsVehicle(save, id)) return 'already';
  if (save.points < def.cost) return 'poor';
  save.points -= def.cost;
  save.vehicles.push(id);
  return 'ok';
}

export function buyPaint(save: Save, vehicle: string, paint: string): PurchaseResult {
  const def = vehicleDef(vehicle);
  if (!def || !def.paints.includes(paint)) return 'unknown';
  if (!ownsVehicle(save, vehicle)) return 'locked';
  if (ownsPaint(save, vehicle, paint)) return 'already';
  if (save.points < PAINT_COST) return 'poor';
  save.points -= PAINT_COST;
  (save.paints[vehicle] ??= []).push(paint);
  return 'ok';
}

/** Chooses a vehicle and paint; only owned ones can be chosen. */
export function selectVehicle(save: Save, vehicle: string, paint?: string): boolean {
  const def = vehicleDef(vehicle);
  if (!def || !ownsVehicle(save, vehicle)) return false;
  const p = paint ?? save.paint[vehicle] ?? def.paints[0]!;
  if (!ownsPaint(save, vehicle, p)) return false;
  save.vehicle = vehicle;
  save.paint[vehicle] = p;
  return true;
}

// ------------------------------------------------------------------------------------------------- points

export interface RaceResult {
  track: string;
  position: number;
  racers: number;
  difficulty: 'easy' | 'normal' | 'hard';
  weather: 'clear' | 'rain';
  action: boolean;
  laps: number;
  kos: number;
  busts: number;
  bestLap: number | null;
  /** Seconds from the green light to the player's finish. */
  time: number;
}

export interface AwardLine {
  key: 'position' | 'kos' | 'bestLap' | 'rain' | 'difficulty' | 'daily' | 'clean';
  points: number;
}

export interface Award {
  total: number;
  lines: AwardLine[];
  newBestLap: boolean;
}

const POSITION_POINTS = [120, 90, 70, 55, 40, 30, 20, 10] as const;
const DIFFICULTY_MULT = { easy: 0.8, normal: 1, hard: 1.3 } as const;

/** Points for a finished race, before the daily challenge. Pure: does not touch the save. */
export function scoreRace(save: Save, r: RaceResult): Award {
  const lines: AwardLine[] = [];
  const base = POSITION_POINTS[Math.min(POSITION_POINTS.length, Math.max(1, r.position)) - 1]! * (r.laps / 3 < 0.5 ? 0.5 : r.laps / 3 > 1.5 ? 1.5 : r.laps / 3);
  lines.push({ key: 'position', points: Math.round(base) });
  if (r.action && r.kos > 0) lines.push({ key: 'kos', points: Math.min(30, r.kos * 3) });
  if (r.action && r.busts === 0 && r.kos >= 3) lines.push({ key: 'clean', points: 15 });
  const prev = save.bestLap[r.track];
  const newBestLap = r.bestLap !== null && (prev === undefined || r.bestLap < prev);
  if (newBestLap && prev !== undefined) lines.push({ key: 'bestLap', points: 25 });
  let sub = lines.reduce((a, l) => a + l.points, 0);
  if (r.weather === 'rain') {
    const bonus = Math.round(sub * 0.2);
    lines.push({ key: 'rain', points: bonus });
    sub += bonus;
  }
  const mult = DIFFICULTY_MULT[r.difficulty];
  if (mult !== 1) {
    const diff = Math.round(sub * (mult - 1));
    lines.push({ key: 'difficulty', points: diff });
    sub += diff;
  }
  return { total: Math.max(0, sub), lines, newBestLap };
}

/** Applies a finished race to the save: points, stats, best lap. Returns the award. */
export function applyRace(save: Save, r: RaceResult, award: Award = scoreRace(save, r)): Award {
  save.points += award.total;
  save.earned += award.total;
  save.stats.races++;
  if (r.position === 1) save.stats.wins++;
  if (r.position <= 3) save.stats.podiums++;
  save.stats.kos += r.action ? r.kos : 0;
  save.stats.busts += r.busts;
  save.stats.seconds += r.time;
  if (r.bestLap !== null && (save.bestLap[r.track] === undefined || r.bestLap < save.bestLap[r.track]!)) save.bestLap[r.track] = r.bestLap;
  return award;
}

// ------------------------------------------------------------------------------------------ daily challenge

export type ChallengeKind = 'ko' | 'podium' | 'rainFinish' | 'hardFinish' | 'quickLap';

export interface Challenge {
  date: string;
  kind: ChallengeKind;
  /** A number to reach (KOs, a position, a lap time in seconds...). */
  target: number;
  /** The route the challenge is on, when it is route-specific ('' = any). */
  track: string;
  reward: number;
}

/** UTC calendar day as YYYY-MM-DD. */
export const dayKey = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/** The same challenge for everyone on a given day. `tracks` are the playable track ids. */
export function dailyChallenge(date: string, tracks: readonly string[]): Challenge {
  const rng = new Rng(hashSeed(`paname-daily-${date}`));
  const kinds: ChallengeKind[] = ['ko', 'podium', 'rainFinish', 'hardFinish', 'quickLap'];
  const kind = rng.pick(kinds);
  const track = kind === 'podium' || kind === 'quickLap' ? (tracks.length ? rng.pick(tracks) : '') : '';
  const target = kind === 'ko' ? rng.int(5, 13) : kind === 'podium' ? 3 : kind === 'rainFinish' ? 4 : kind === 'hardFinish' ? 5 : rng.int(55, 80);
  return { date, kind, target, track, reward: 150 };
}

export function challengeDone(c: Challenge, r: RaceResult): boolean {
  switch (c.kind) {
    case 'ko':
      return r.action && r.kos >= c.target;
    case 'podium':
      return r.position <= c.target && (c.track === '' || r.track === c.track);
    case 'rainFinish':
      return r.weather === 'rain' && r.position <= c.target;
    case 'hardFinish':
      return r.difficulty === 'hard' && r.position <= c.target;
    case 'quickLap':
      return r.bestLap !== null && r.bestLap <= c.target && (c.track === '' || r.track === c.track);
  }
}

/**
 * Completes today's challenge if the race satisfies it: pays the reward once per day and keeps the streak
 * (consecutive UTC days). Returns the reward paid (0 if none).
 */
export function applyDaily(save: Save, c: Challenge, r: RaceResult): number {
  if (save.daily.date !== c.date) save.daily = { ...save.daily, date: c.date, done: false };
  if (save.daily.done || !challengeDone(c, r)) return 0;
  const yesterday = dayKey(Date.parse(`${c.date}T00:00:00Z`) - 86_400_000);
  save.daily.streak = save.daily.lastDone === yesterday ? save.daily.streak + 1 : 1;
  save.daily.lastDone = c.date;
  save.daily.done = true;
  const bonus = c.reward + Math.min(save.daily.streak - 1, 6) * 25;
  save.points += bonus;
  save.earned += bonus;
  return bonus;
}
