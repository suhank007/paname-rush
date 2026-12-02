/**
 * Placement of the start/finish gate. Conventions (packages/shared/src/track/centerline.ts): heading h runs from +Z toward +X,
 * forward = (sin h, cos h) in (x, z), right of travel = (-cos h, sin h), and the road spans -halfL to +halfR across the
 * centreline. The gate's pillars and banner lie along its local X axis, which three.js turns to (cos t, -sin t) in (x, z) for a
 * rotation of t about Y, so the gate must be turned by h (not h + 90 degrees, which lays it along the road like a block).
 */
export interface GateFrame {
  /** World x and z of the gate's centre (the middle of the road, not of the centreline). */
  x: number;
  z: number;
  /** Rotation about Y. */
  rotY: number;
  /** Width between the pillars, metres. */
  span: number;
}

export function gateFrame(x: number, z: number, h: number, halfL: number, halfR: number): GateFrame {
  const mid = (halfR - halfL) / 2;
  return { x: x - mid * Math.cos(h), z: z + mid * Math.sin(h), rotY: h, span: halfL + halfR + 3 };
}
