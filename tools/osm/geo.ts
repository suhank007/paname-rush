/** Local tangent-plane projection around an origin: x = east, z = south (so -z is north), metres. */
const R = 6371008.8;
const RAD = Math.PI / 180;

export type Pt = [number, number];

export class Projection {
  private readonly cosLat: number;

  constructor(
    readonly lat0: number,
    readonly lon0: number,
  ) {
    this.cosLat = Math.cos(lat0 * RAD);
  }

  toLocal(lat: number, lon: number): Pt {
    return [R * this.cosLat * (lon - this.lon0) * RAD, -R * (lat - this.lat0) * RAD];
  }

  toGeo(x: number, z: number): { lat: number; lon: number } {
    return { lat: this.lat0 - z / (R * RAD), lon: this.lon0 + x / (R * this.cosLat * RAD) };
  }
}

export const dist = (a: Pt, b: Pt): number => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Signed area in x-z space (positive when the ring runs "counter-clockwise" as plotted with x right, z down it is clockwise on screen). */
export function ringArea(ring: Pt[]): number {
  let a = 0;
  for (let i = 0, n = ring.length; i < n; i++) {
    const p = ring[i]!;
    const q = ring[(i + 1) % n]!;
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}

export function pointInRing(p: Pt, ring: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!;
    const b = ring[j]!;
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

export function bboxOf(pts: Pt[]): { minX: number; minZ: number; maxX: number; maxZ: number } {
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  for (const [x, z] of pts) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  return { minX, minZ, maxX, maxZ };
}

export const round = (v: number, d = 2): number => {
  const f = 10 ** d;
  return Math.round(v * f) / f;
};
