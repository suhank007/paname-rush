import { describe, expect, it } from 'vitest';
import { gateFrame } from './gate';

/** Where the gate's local +X axis points in (x, z) after a rotation of t about Y in three.js. */
const localX = (t: number): [number, number] => [Math.cos(t), -Math.sin(t)];

describe('start/finish gate', () => {
  for (const h of [0, 0.7, Math.PI / 2, 2.4, Math.PI, -1.3]) {
    it(`spans the road, not the direction of travel, at heading ${h.toFixed(2)}`, () => {
      const g = gateFrame(10, -20, h, 6, 6);
      const forward: [number, number] = [Math.sin(h), Math.cos(h)];
      const lx = localX(g.rotY);
      expect(lx[0] * forward[0] + lx[1] * forward[1]).toBeCloseTo(0, 9); // pillars are across the road
      expect(Math.abs(lx[0] * -Math.cos(h) + lx[1] * Math.sin(h))).toBeCloseTo(1, 9); // along the right-of-travel axis
    });
  }

  it('is centred on the road when the road is wider on one side', () => {
    // 4 m to the left of the centreline, 8 m to the right: the road centre is 2 m to the right of travel
    const h = 0.9;
    const g = gateFrame(0, 0, h, 4, 8);
    expect(g.x).toBeCloseTo(-2 * Math.cos(h), 9);
    expect(g.z).toBeCloseTo(2 * Math.sin(h), 9);
    expect(g.span).toBe(15); // 12 m of road plus 1.5 m of room beyond each edge
  });
});
