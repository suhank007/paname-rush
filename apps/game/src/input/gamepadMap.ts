import type { InputFrame } from '@paname/shared';
import type { BindingId } from './bindings';

/** What one frame of a standard-mapping gamepad says. Pure so it can be tested without a controller. */
export interface PadSnapshot {
  axes: readonly number[];
  /** Button values 0..1 (index per the W3C "standard" gamepad mapping). */
  buttons: readonly number[];
}

export const PAD = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, BACK: 8, START: 9, L3: 10, R3: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 } as const;

/** Which pad button drives each held input. mapPad and the controls guide both read this. */
export const PAD_HELD = { gas: PAD.RT, brake: PAD.LT, nitro: PAD.A, drift: PAD.LB, punch: PAD.X, kick: PAD.B, fire: PAD.Y, rocket: PAD.RB, swap: PAD.L3 } as const;

export type PadAction = 'pause' | 'camera' | 'horn' | 'reset';
/** Buttons that fire one action when pressed (edge triggered). */
export const PAD_EDGES: ReadonlyArray<readonly [number, PadAction]> = [
  [PAD.START, 'pause'],
  [PAD.UP, 'camera'],
  [PAD.R3, 'camera'],
  [PAD.DOWN, 'horn'],
  [PAD.BACK, 'reset'],
];

const PAD_NAME: Record<number, string> = { 0: 'A', 1: 'B', 2: 'X', 3: 'Y', 4: 'LB', 5: 'RB', 6: 'LT', 7: 'RT', 8: 'Back', 9: 'Start', 10: 'L3', 11: 'R3', 12: 'D-pad ↑', 13: 'D-pad ↓', 14: 'D-pad ←', 15: 'D-pad →' };

/** What to show for each action on a gamepad, read from the same constants the mapping uses. */
export function padGuide(): Array<{ id: BindingId; control: string }> {
  const out: Array<{ id: BindingId; control: string }> = [
    { id: 'left', control: 'Left stick / D-pad ←' },
    { id: 'right', control: 'Left stick / D-pad →' },
  ];
  for (const [id, b] of Object.entries(PAD_HELD)) out.push({ id: id as BindingId, control: PAD_NAME[b]! });
  for (const action of ['camera', 'horn', 'reset', 'pause'] as const) {
    const buttons = PAD_EDGES.filter(([, a]) => a === action).map(([b]) => PAD_NAME[b]!);
    out.push({ id: action, control: buttons.join(' / ') });
  }
  return out;
}

const DEADZONE = 0.16;

/** Radial-free single-axis deadzone with a gentle curve: small stick movements are fine, the full stick is full lock. */
export function stickAxis(v: number): number {
  const a = Math.abs(v);
  if (a < DEADZONE) return 0;
  const n = (a - DEADZONE) / (1 - DEADZONE);
  return Math.sign(v) * Math.min(1, n * n * 0.35 + n * 0.65);
}

const btn = (p: PadSnapshot, i: number): number => p.buttons[i] ?? 0;
const down = (p: PadSnapshot, i: number): boolean => btn(p, i) > 0.5;

/**
 * Standard mapping: left stick (or D-pad) steers; RT gas, LT brake; A nitro; LB drift; X punch, B kick, Y fire (machine gun), RB rocket, L3 swap weapon.
 * Returns true when the pad is doing something (so an idle pad never overrides the keyboard).
 */
export function mapPad(p: PadSnapshot, out: InputFrame): boolean {
  const stick = stickAxis(p.axes[0] ?? 0);
  const dpad = (down(p, PAD.RIGHT) ? 1 : 0) - (down(p, PAD.LEFT) ? 1 : 0);
  const steer = Math.abs(stick) > 0 ? stick : dpad;
  const gas = btn(p, PAD_HELD.gas);
  const brake = btn(p, PAD_HELD.brake);
  const active = steer !== 0 || gas > 0.05 || brake > 0.05 || Object.values(PAD_HELD).some((i) => i !== PAD_HELD.gas && i !== PAD_HELD.brake && down(p, i));
  if (!active) return false;
  out.steer = steer;
  out.throttle = gas > 0.05 ? gas : 0;
  out.brake = brake > 0.05 ? brake : 0;
  out.nitro = down(p, PAD_HELD.nitro);
  out.drift = down(p, PAD_HELD.drift);
  out.punch = down(p, PAD_HELD.punch);
  out.kick = down(p, PAD_HELD.kick);
  out.fire = down(p, PAD_HELD.fire);
  out.swap = down(p, PAD_HELD.swap);
  out.rocket = down(p, PAD_HELD.rocket);
  return true;
}
