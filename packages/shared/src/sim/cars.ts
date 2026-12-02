import { DEFAULT_PARAMS, type VehicleParams } from './types';

/**
 * The cars of the game: nine garage cars (player and rivals) and three patrol cars (police), each with its own size, speed, acceleration, grip,
 * agility and drift character. Shapes are modelled after the owner's reference sheets (tools/blender/build_cars.py); the in-game names are generic
 * (`CAR_NAMES`), the ids keep the reference names so the sheets and the assets stay easy to match.
 *
 * `carParams(id)` turns the numbers below into the simulation's VehicleParams: the same deterministic physics as ever, with a different
 * set of constants per car. A car's drift: `drift` 0..1 sets how willingly the tail steps out (a wider slide angle is allowed), how tight the
 * drift line is and how fast the drift charges the boost.
 */

export interface CarSpec {
  id: string;
  role: 'player' | 'police';
  /** Metres. */
  length: number;
  width: number;
  height: number;
  wheelbase: number;
  wheelR: number;
  /** Top speed, km/h (before nitro). */
  top: number;
  /** Acceleration from rest, m/s². */
  acc: number;
  /** 1 = a typical street tyre; the rally and off-road cars grip more. */
  grip: number;
  /** Steering agility; below 1 a long, heavy car. */
  turn: number;
  /** 0..1: how easily the car drifts and how well it holds a drift. */
  drift: number;
  /** Nitro top-speed multiplier on top of `top`. */
  nitro?: number;
  /** Heavy armour: bounces less off walls and cars. */
  armoured?: boolean;
  /** Points to unlock in the garage. */
  cost: number;
  /** Front wheels lift at the green light (the 1970 Charger only). */
  wheelie?: boolean;
  /** Paint ids and colours; the first is the car's own paint. */
  paints: ReadonlyArray<readonly [string, string]>;
}

export const CAR_SPECS: readonly CarSpec[] = [
  {
    id: 'chevelle', role: 'player', length: 4.97, width: 1.9, height: 1.33, wheelbase: 2.871, wheelR: 0.36,
    top: 168, acc: 17.5, grip: 0.95, turn: 0.88, drift: 0.6, cost: 0,
    paints: [['chevelle_black', '#17181c'], ['chevelle_red', '#a3141c'], ['chevelle_cream', '#e7dcc0'], ['chevelle_blue', '#1d3f8f']],
  },
  {
    id: 'charger', role: 'player', length: 5.28, width: 1.95, height: 1.35, wheelbase: 3.035, wheelR: 0.375,
    top: 176, acc: 19.5, grip: 0.93, turn: 0.86, drift: 0.7, nitro: 1.42, cost: 0, wheelie: true,
    paints: [['charger_black', '#0e0f12'], ['charger_orange', '#d9531a'], ['charger_green', '#1f5b3a'], ['charger_white', '#e9eaec']],
  },
  {
    id: 'eclipse', role: 'player', length: 4.39, width: 1.73, height: 1.3, wheelbase: 2.541, wheelR: 0.33,
    top: 160, acc: 18.5, grip: 1.02, turn: 1.08, drift: 0.6, cost: 350,
    paints: [['eclipse_lime', '#8dd01c'], ['eclipse_red', '#c4161f'], ['eclipse_blue', '#1f5fd6'], ['eclipse_silver', '#b8bcc2']],
  },
  {
    id: 'evo', role: 'player', length: 4.35, width: 1.76, height: 1.45, wheelbase: 2.638, wheelR: 0.34,
    top: 172, acc: 20.5, grip: 1.12, turn: 1.1, drift: 0.45, cost: 500,
    paints: [['evo_yellow', '#e6c41c'], ['evo_white', '#eceef0'], ['evo_red', '#c4161f'], ['evo_blue', '#1f4fd0']],
  },
  {
    id: 'supra', role: 'player', length: 4.51, width: 1.81, height: 1.27, wheelbase: 2.595, wheelR: 0.352,
    top: 190, acc: 21, grip: 1.0, turn: 1.02, drift: 0.95, cost: 900,
    paints: [['supra_orange', '#f26b16'], ['supra_red', '#c4161f'], ['supra_yellow', '#e8c21a'], ['supra_white', '#eceef0']],
  },
  {
    id: 'r34', role: 'player', length: 4.6, width: 1.785, height: 1.36, wheelbase: 2.646, wheelR: 0.345,
    top: 186, acc: 20.5, grip: 1.05, turn: 1.04, drift: 0.85, cost: 1100,
    paints: [['r34_silver', '#c2c5cb'], ['r34_blue', '#1d3fcf'], ['r34_black', '#16171b'], ['r34_white', '#eceef0']],
  },
  {
    id: 'daytona', role: 'player', length: 5.82, width: 1.95, height: 1.51, wheelbase: 3.02, wheelR: 0.36,
    top: 198, acc: 16.5, grip: 0.95, turn: 0.86, drift: 0.5, cost: 1500,
    paints: [['daytona_black', '#14151a'], ['daytona_red', '#b3121a'], ['daytona_yellow', '#e6b81a'], ['daytona_blue', '#1b3d8f']],
  },
  {
    id: 'offroad', role: 'player', length: 5.28, width: 1.95, height: 1.57, wheelbase: 3.035, wheelR: 0.47,
    top: 142, acc: 15.5, grip: 1.12, turn: 0.9, drift: 0.55, cost: 1800,
    paints: [['offroad_charcoal', '#33353a'], ['offroad_sand', '#c9a766'], ['offroad_olive', '#5d6b3a'], ['offroad_red', '#a3281c']],
  },
  {
    id: 'ice', role: 'player', length: 5.28, width: 2.02, height: 1.4, wheelbase: 3.035, wheelR: 0.37,
    top: 150, acc: 14, grip: 1.0, turn: 0.78, drift: 0.4, nitro: 1.6, armoured: true, cost: 2400,
    paints: [['ice_gunmetal', '#585a5f'], ['ice_rust', '#7a4a2e'], ['ice_dark', '#26272a'], ['ice_steel', '#8d949c']],
  },
  {
    id: 'patrol_hatch', role: 'police', length: 4.25, width: 1.8, height: 1.56, wheelbase: 2.656, wheelR: 0.33,
    top: 168, acc: 19, grip: 1.08, turn: 1.12, drift: 0.5, cost: 0,
    paints: [['patrol_white', '#eef0f2']],
  },
  {
    id: 'patrol_estate', role: 'police', length: 4.63, width: 1.81, height: 1.55, wheelbase: 2.778, wheelR: 0.346,
    top: 162, acc: 18, grip: 1.05, turn: 1.0, drift: 0.5, cost: 0,
    paints: [['patrol_white', '#eef0f2']],
  },
  {
    id: 'patrol_suv', role: 'police', length: 4.64, width: 1.84, height: 1.75, wheelbase: 2.824, wheelR: 0.39,
    top: 156, acc: 17.5, grip: 1.0, turn: 0.95, drift: 0.45, cost: 0,
    paints: [['patrol_white', '#eef0f2']],
  },
];

/** Generic in-game names (no brands). Swap the right-hand side for the real model names if the owner decides to use them. */
export const CAR_NAMES: Readonly<Record<string, { en: string; fr: string }>> = {
  chevelle: { en: 'Strongarm 70', fr: 'Bras de fer 70' },
  charger: { en: 'Blower Coupe 70', fr: 'Coupé Soufflant 70' },
  eclipse: { en: 'Green Flash 95', fr: 'Éclair Vert 95' },
  evo: { en: 'Rally Four 01', fr: 'Rallye Quatre 01' },
  supra: { en: 'Orange Drop 94', fr: 'Goutte Orange 94' },
  r34: { en: 'Silver Blade 99', fr: 'Lame d’Argent 99' },
  daytona: { en: 'Wingback 69', fr: 'Aileron 69' },
  offroad: { en: 'Dune Coupe', fr: 'Coupé des Dunes' },
  ice: { en: 'Frost Jet', fr: 'Jet de Givre' },
  patrol_hatch: { en: 'Patrol hatchback', fr: 'Berline de patrouille' },
  patrol_estate: { en: 'Patrol estate', fr: 'Break de patrouille' },
  patrol_suv: { en: 'Patrol SUV', fr: 'SUV de patrouille' },
};

/** One-line garage descriptions. */
export const CAR_DESC: Readonly<Record<string, { en: string; fr: string }>> = {
  chevelle: { en: 'Honest muscle. Strong pick-up, a little tail-happy, easy to love.', fr: 'Du muscle honnête. Belle reprise, un peu survireur, facile à aimer.' },
  charger: { en: 'Supercharged and loud. Rears up on the green light. Big pick-up, wide slides.', fr: 'Suralimentée et bruyante. Se cabre au feu vert. Grosse reprise, grandes glissades.' },
  eclipse: { en: 'Light and agile. Turns in on a coin and loves a quick flick.', fr: 'Légère et agile. Tourne sur un mouchoir, adore les changements d’appui.' },
  evo: { en: 'Rally grip. Sticks to the road, fastest out of a corner, drifts less.', fr: 'Adhérence de rallye. Collée à la route, la plus vive en sortie de virage, drifte moins.' },
  supra: { en: 'The drift queen. Holds a slide forever and charges the boost fast.', fr: 'La reine du drift. Tient une glissade à l’infini et charge vite le turbo.' },
  r34: { en: 'Balanced and fast. Great in a drift, great in a straight line.', fr: 'Équilibrée et rapide. Superbe en drift comme en ligne droite.' },
  daytona: { en: 'The fastest in a straight line. Long, heavy and wide in the corners.', fr: 'La plus rapide en ligne droite. Longue, lourde et large dans les virages.' },
  offroad: { en: 'Lifted and tough. Grips everything, tops out low.', fr: 'Surélevée et solide. S’accroche partout, vitesse de pointe plus basse.' },
  ice: { en: 'Armoured, with a jet at the back. Shrugs off bullets, slow to turn, huge nitro.', fr: 'Blindée, avec un réacteur à l’arrière. Encaisse les balles, lente à tourner, nitro énorme.' },
};

export const PLAYER_CARS: readonly CarSpec[] = CAR_SPECS.filter((c) => c.role === 'player');
export const POLICE_CARS: readonly CarSpec[] = CAR_SPECS.filter((c) => c.role === 'police');
export const DEFAULT_CAR = 'chevelle';

/** Every paint id -> colour. */
export const PAINT_HEX: Readonly<Record<string, string>> = Object.fromEntries(CAR_SPECS.flatMap((c) => c.paints.map(([id, hex]) => [id, hex] as const)));

export const carSpec = (id: string): CarSpec | undefined => CAR_SPECS.find((c) => c.id === id);

const cache = new Map<string, VehicleParams>();

/** The simulation constants of a car (deterministic; cached). */
export function carParams(id: string): VehicleParams {
  const hit = cache.get(id);
  if (hit) return hit;
  const c = carSpec(id);
  if (!c) return DEFAULT_PARAMS;
  const d = DEFAULT_PARAMS;
  const maxSpeed = c.top / 3.6;
  // three circles along the car stand in for its body; they cover a little less than the full length so a long car does not wedge in a bend (the nose may brush a wall)
  const radius = c.width / 2 - 0.04;
  const p: VehicleParams = {
    ...d,
    wheelbase: c.wheelbase,
    maxSpeed,
    accel: c.acc,
    brake: 30 + 6 * c.grip,
    // street cars out-grip the toy: a wider band of speeds where the tyres hold, so a 190 km/h car is still steerable
    gripNormal: d.gripNormal * 1.3 * c.grip,
    gripDrift: d.gripDrift * 1.3 * c.grip,
    kLatNormal: d.kLatNormal * (0.9 + 0.1 * c.grip),
    kLatDrift: 8.2 - 2.4 * c.drift,
    turnRadiusLow: 6.0 / c.turn,
    turnRadiusHigh: (d.turnRadiusHigh * Math.pow(maxSpeed / d.maxSpeed, 1.5)) / c.turn,
    maxYawRate: d.maxYawRate * (0.9 + 0.1 * c.turn),
    yawAccel: d.yawAccel * c.turn,
    driftRadiusScale: 0.88 - 0.14 * c.drift,
    driftChargeRate: 78 + 38 * c.drift,
    slipSoft: 0.46 + 0.14 * c.drift,
    slipHard: 0.86 + 0.2 * c.drift,
    driftMinSpeed: 12,
    nitroSpeed: c.nitro ?? d.nitroSpeed,
    bodyRadius: radius,
    bodyOffset: Math.max(0.4, c.length * 0.42 - radius - 0.1),
    restitution: c.armoured ? 0.12 : d.restitution,
  };
  cache.set(id, p);
  return p;
}

/** Garage bars, 0..100, from the same numbers the simulation uses. */
export function carStats(id: string): { speed: number; accel: number; grip: number; steer: number; drift: number } {
  const c = carSpec(id);
  const f = (v: number, lo: number, hi: number): number => Math.round(Math.max(8, Math.min(100, ((v - lo) / (hi - lo)) * 92 + 8)));
  if (!c) return { speed: 50, accel: 50, grip: 50, steer: 50, drift: 50 };
  return { speed: f(c.top, 130, 205), accel: f(c.acc, 13, 22), grip: f(c.grip, 0.84, 1.14), steer: f(c.turn, 0.7, 1.14), drift: f(c.drift, 0.3, 1) };
}
