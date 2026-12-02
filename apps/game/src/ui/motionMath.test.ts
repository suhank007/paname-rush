import { describe, expect, it } from 'vitest';
import { LANDMARK_NAMES, easeInOutCubic, easeOutCubic, introPose, landmarkNear, speedLinesLevel } from './motionMath';

describe('speed lines', () => {
  it('stay off at city speeds, build up with speed, and a boost lifts them', () => {
    expect(speedLinesLevel(10, false)).toBe(0);
    expect(speedLinesLevel(24, false)).toBe(0);
    const mid = speedLinesLevel(30, false);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
    expect(speedLinesLevel(36, false)).toBe(1);
    expect(speedLinesLevel(60, false)).toBe(1);
    expect(speedLinesLevel(20, true)).toBeGreaterThan(0.5); // a nitro burst reads even at moderate speed
    expect(speedLinesLevel(20, true)).toBeGreaterThan(speedLinesLevel(20, false));
  });
});

describe('easing', () => {
  it('runs from 0 to 1 and never leaves that range', () => {
    for (const f of [easeOutCubic, easeInOutCubic]) {
      expect(f(0)).toBe(0);
      expect(f(1)).toBe(1);
      expect(f(-3)).toBe(0);
      expect(f(5)).toBe(1);
      let prev = -1;
      for (let t = 0; t <= 1; t += 0.05) {
        expect(f(t)).toBeGreaterThanOrEqual(prev);
        prev = f(t);
      }
    }
  });
});

describe('the descent camera', () => {
  const car = { x: 100, y: 5, z: -40 };
  const from = { x: 60, y: 100, z: 20 };
  const rig = { x: 100, y: 8, z: -47 };
  const dir = { x: 0, y: -0.1, z: 1 };
  const out = { pos: { x: 0, y: 0, z: 0 }, look: { x: 0, y: 0, z: 0 }, fov: 0 };

  it('starts high at the aerial position looking at the car, and ends exactly on the chase camera with its own view and field of view', () => {
    introPose(0, car, from, rig, dir, out, 66);
    expect(out.pos.x).toBeCloseTo(from.x, 6);
    expect(out.pos.y).toBeCloseTo(from.y, 6);
    expect(out.pos.z).toBeCloseTo(from.z, 6);
    expect(out.look.x).toBeCloseTo(car.x, 6);
    expect(out.look.y).toBeCloseTo(car.y + 1.2, 6);
    expect(out.fov).toBeCloseTo(84, 6);
    introPose(1, car, from, rig, dir, out, 66);
    expect(out.pos).toEqual({ x: rig.x, y: rig.y, z: rig.z });
    expect(out.look.x).toBeCloseTo(rig.x + dir.x * 30, 6);
    expect(out.look.y).toBeCloseTo(rig.y + dir.y * 30, 6);
    expect(out.look.z).toBeCloseTo(rig.z + dir.z * 30, 6);
    expect(out.fov).toBeCloseTo(66, 6);
  });

  it('comes down smoothly: the height never rises and no frame jumps far from the one before', () => {
    let prevY = Infinity;
    let px = from.x;
    let pz = from.z;
    for (let i = 0; i <= 100; i++) {
      introPose(i / 100, car, from, rig, dir, out, 66);
      expect(out.pos.y).toBeLessThanOrEqual(prevY + 1e-9);
      prevY = out.pos.y;
      if (i > 0) expect(Math.hypot(out.pos.x - px, out.pos.z - pz)).toBeLessThan(8);
      px = out.pos.x;
      pz = out.pos.z;
    }
  });
});

describe('landmark banners', () => {
  const spots = [
    { id: 'eiffel_tower', x: -4055, z: -597 },
    { id: 'notre_dame', x: -5, z: -4 },
  ];
  it('names the nearest landmark within range, once', () => {
    expect(landmarkNear(-3980, -556, spots, new Set())).toBe('eiffel_tower');
    expect(landmarkNear(-3980, -556, spots, new Set(['eiffel_tower']))).toBeNull();
    expect(landmarkNear(-2000, -556, spots, new Set())).toBeNull(); // too far
    expect(landmarkNear(-60, 90, spots, new Set())).toBe('notre_dame');
  });
  it('has an English and a French name for every landmark model', () => {
    for (const [id, n] of Object.entries(LANDMARK_NAMES)) {
      expect(n.en.length, id).toBeGreaterThan(2);
      expect(n.fr.length, id).toBeGreaterThan(2);
    }
  });
});
