/** Pure maths of the motion graphics (no DOM, no three), so it can be tested: speed lines, the descent camera, landmark banners. */

export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
export const easeOutCubic = (t: number): number => 1 - Math.pow(1 - clamp01(t), 3);
export const easeInOutCubic = (t: number): number => {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};

/** Speeds (m/s) between which the speed lines fade in: nothing below about 86 km/h, full at the car's top speed. */
const LINES_FROM = 24;
const LINES_FULL = 36;

/** 0..1 strength of the speed lines for a speed in m/s; a boost or nitro lifts it so the burst reads even at moderate speed. */
export function speedLinesLevel(speed: number, boosting: boolean): number {
  const base = clamp01((speed - LINES_FROM) / (LINES_FULL - LINES_FROM));
  return boosting ? Math.max(base, 0.55 + 0.45 * clamp01(speed / LINES_FULL)) : base;
}

export interface V3 {
  x: number;
  y: number;
  z: number;
}

/** How long the descent from the aerial view to the chase camera takes, seconds. */
export const INTRO_SECONDS = 2.8;

/**
 * The camera during the descent: it starts at `from` (high above and behind the car, or wherever the menu's orbit left it) and swings round
 * the car while it comes down onto the chase camera, arriving exactly on the pose the chase camera has (`rig`, looking along `rigDir`).
 * `t` is 0..1 progress; the result is written to `out`.
 */
export function introPose(t: number, car: V3, from: V3, rig: V3, rigDir: V3, out: { pos: V3; look: V3; fov: number }, rigFov: number): void {
  const e = easeInOutCubic(t);
  // swing the path round the car in the middle of the move (no swing at either end), so it is an arc and not a straight slide
  const a = Math.sin(Math.PI * e) * 0.6;
  const ox = from.x - car.x;
  const oz = from.z - car.z;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const sx = car.x + ox * c - oz * s;
  const sz = car.z + ox * s + oz * c;
  out.pos.x = sx + (rig.x - sx) * e;
  out.pos.y = from.y + (rig.y - from.y) * e;
  out.pos.z = sz + (rig.z - sz) * e;
  // looks at the car while high, and along the chase camera's own line of sight by the end
  const lx = rig.x + rigDir.x * 30;
  const ly = rig.y + rigDir.y * 30;
  const lz = rig.z + rigDir.z * 30;
  out.look.x = car.x + (lx - car.x) * e;
  out.look.y = car.y + 1.2 + (ly - car.y - 1.2) * e;
  out.look.z = car.z + (lz - car.z) * e;
  out.fov = 84 + (rigFov - 84) * e;
}

export interface LandmarkSpot {
  id: string;
  x: number;
  z: number;
}

/** The nearest landmark within `radius` metres that has not been announced yet, or null. */
export function landmarkNear(x: number, z: number, list: readonly LandmarkSpot[], shown: ReadonlySet<string>, radius = 140): string | null {
  let best: string | null = null;
  let bestD = radius;
  for (const l of list) {
    if (shown.has(l.id)) continue;
    const d = Math.hypot(l.x - x, l.z - z);
    if (d < bestD) {
      bestD = d;
      best = l.id;
    }
  }
  return best;
}

/** Names of the landmark models, as a driver would read them on a sign. */
export const LANDMARK_NAMES: Readonly<Record<string, { en: string; fr: string }>> = {
  eiffel_tower: { en: 'Eiffel Tower', fr: 'Tour Eiffel' },
  arc_de_triomphe: { en: 'Arc de Triomphe', fr: 'Arc de Triomphe' },
  notre_dame: { en: 'Notre-Dame', fr: 'Notre-Dame' },
  sacre_coeur: { en: 'Sacré-Cœur', fr: 'Sacré-Cœur' },
  opera_garnier: { en: 'Opéra Garnier', fr: 'Opéra Garnier' },
  moulin_rouge_windmill: { en: 'Moulin Rouge', fr: 'Moulin Rouge' },
  louvre_pyramid: { en: 'Louvre Pyramid', fr: 'Pyramide du Louvre' },
  obelisque_concorde: { en: 'Obelisk, Place de la Concorde', fr: 'Obélisque, place de la Concorde' },
  pont_alexandre_iii: { en: 'Pont Alexandre III', fr: 'Pont Alexandre III' },
  bastille_column: { en: 'Bastille Column', fr: 'Colonne de Juillet' },
};
