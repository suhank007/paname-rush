import { describe, expect, it } from 'vitest';
import { makeInput } from '@paname/shared';
import { mapPad, PAD, stickAxis } from './gamepadMap';

const snap = (axes: number[] = [0, 0, 0, 0], pressed: Partial<Record<number, number>> = {}): { axes: number[]; buttons: number[] } => ({
  axes,
  buttons: Array.from({ length: 17 }, (_, i) => pressed[i] ?? 0),
});

describe('gamepad mapping', () => {
  it('ignores an idle or drifting stick so the keyboard keeps control', () => {
    const out = makeInput();
    expect(mapPad(snap([0.1, 0, 0, 0]), out)).toBe(false);
    expect(mapPad(snap(), out)).toBe(false);
  });

  it('applies a deadzone and a gentle curve to the stick', () => {
    expect(stickAxis(0.1)).toBe(0);
    expect(stickAxis(0.5)).toBeGreaterThan(0.1);
    expect(stickAxis(0.5)).toBeLessThan(0.5);
    expect(stickAxis(1)).toBeCloseTo(1, 6);
    expect(stickAxis(-1)).toBeCloseTo(-1, 6);
  });

  it('steers with the stick or the D-pad, with analogue gas and brake', () => {
    const a = makeInput();
    expect(mapPad(snap([1, 0, 0, 0], { [PAD.RT]: 0.6 }), a)).toBe(true);
    expect(a.steer).toBeCloseTo(1, 6);
    expect(a.throttle).toBeCloseTo(0.6, 6);
    const b = makeInput();
    mapPad(snap([0, 0, 0, 0], { [PAD.LEFT]: 1, [PAD.LT]: 1 }), b);
    expect(b.steer).toBe(-1);
    expect(b.brake).toBe(1);
  });

  it('maps the action buttons: A nitro, LB drift, X punch, B kick, Y fire, RB rocket, L3 swap', () => {
    const o = makeInput();
    mapPad(snap([0, 0, 0, 0], { [PAD.A]: 1, [PAD.LB]: 1, [PAD.X]: 1, [PAD.B]: 1, [PAD.Y]: 1, [PAD.RB]: 1, [PAD.L3]: 1 }), o);
    expect(o).toMatchObject({ nitro: true, drift: true, punch: true, kick: true, fire: true, swap: true, rocket: true });
  });
});
