import type { InputFrame } from '@paname/shared';

/** What one frame of a standard-mapping gamepad says. Pure so it can be tested without a controller. */
export interface PadSnapshot {
  axes: readonly number[];
  /** Button values 0..1 (index per the W3C "standard" gamepad mapping). */
  buttons: readonly number[];
}

export const PAD = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, BACK: 8, START: 9, L3: 10, R3: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 } as const;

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
 * Standard mapping: left stick (or D-pad) steers; RT gas, LT brake; A nitro; LB drift; X punch, B kick, Y fire, RB swap weapon.
 * Returns true when the pad is doing something (so an idle pad never overrides the keyboard).
 */
export function mapPad(p: PadSnapshot, out: InputFrame): boolean {
  const stick = stickAxis(p.axes[0] ?? 0);
  const dpad = (down(p, PAD.RIGHT) ? 1 : 0) - (down(p, PAD.LEFT) ? 1 : 0);
  const steer = Math.abs(stick) > 0 ? stick : dpad;
  const gas = btn(p, PAD.RT);
  const brake = btn(p, PAD.LT);
  const active = steer !== 0 || gas > 0.05 || brake > 0.05 || [PAD.A, PAD.B, PAD.X, PAD.Y, PAD.LB, PAD.RB].some((i) => down(p, i));
  if (!active) return false;
  out.steer = steer;
  out.throttle = gas > 0.05 ? gas : 0;
  out.brake = brake > 0.05 ? brake : 0;
  out.nitro = down(p, PAD.A);
  out.drift = down(p, PAD.LB);
  out.punch = down(p, PAD.X);
  out.kick = down(p, PAD.B);
  out.fire = down(p, PAD.Y);
  out.swap = down(p, PAD.RB);
  return true;
}
