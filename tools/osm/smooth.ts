import { dist, type Pt } from './geo';

/** Closed polyline helpers. `poly` never repeats its first point at the end. */

export function pathLength(poly: Pt[], closed = true): number {
  let len = 0;
  const n = poly.length;
  for (let i = 0; i < (closed ? n : n - 1); i++) len += dist(poly[i]!, poly[(i + 1) % n]!);
  return len;
}

/** Resamples to (nearly) uniform spacing; returns the new points and the source-vertex index each one came from. */
export function resampleClosed(poly: Pt[], step: number): { pts: Pt[]; src: number[] } {
  const n = poly.length;
  const total = pathLength(poly);
  const count = Math.max(8, Math.round(total / step));
  const d = total / count;
  const pts: Pt[] = [];
  const src: number[] = [];
  let seg = 0;
  let segStart = 0;
  let segLen = dist(poly[0]!, poly[1 % n]!);
  for (let k = 0; k < count; k++) {
    const target = k * d;
    while (segStart + segLen < target && seg < n - 1) {
      segStart += segLen;
      seg++;
      segLen = dist(poly[seg]!, poly[(seg + 1) % n]!);
    }
    const a = poly[seg]!;
    const b = poly[(seg + 1) % n]!;
    const t = segLen > 1e-9 ? (target - segStart) / segLen : 0;
    pts.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    src.push(t < 0.5 ? seg : (seg + 1) % n);
  }
  return { pts, src };
}

/** Gaussian smoothing along the arc length of a uniformly sampled closed polyline (wraps around). */
export function smoothClosed(pts: Pt[], stepM: number, sigmaM: number): Pt[] {
  const n = pts.length;
  const half = Math.max(1, Math.ceil((3 * sigmaM) / stepM));
  const w: number[] = [];
  for (let k = -half; k <= half; k++) w.push(Math.exp(-((k * stepM) ** 2) / (2 * sigmaM * sigmaM)));
  const wSum = w.reduce((a, b) => a + b, 0);
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    let x = 0;
    let z = 0;
    for (let k = -half; k <= half; k++) {
      const p = pts[(((i + k) % n) + n) % n]!;
      const wk = w[k + half]!;
      x += p[0] * wk;
      z += p[1] * wk;
    }
    out.push([x / wSum, z / wSum]);
  }
  return out;
}

/** Radius of curvature (metres) at every sample, from the circle through the points `span` metres either side. */
export function radii(pts: Pt[], stepM: number, spanM = 5): number[] {
  const n = pts.length;
  const m = Math.max(1, Math.round(spanM / stepM));
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = pts[(((i - m) % n) + n) % n]!;
    const b = pts[i]!;
    const c = pts[(i + m) % n]!;
    const ab = dist(a, b);
    const bc = dist(b, c);
    const ca = dist(c, a);
    const area2 = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]));
    out.push(area2 < 1e-9 ? Infinity : (ab * bc * ca) / (2 * area2));
  }
  return out;
}

export const minOf = (v: number[]): number => v.reduce((a, b) => (b < a ? b : a), Infinity);

/** Circular moving average (used to smooth widths). */
export function smoothValues(v: number[], stepM: number, windowM: number): number[] {
  const n = v.length;
  const h = Math.max(1, Math.round(windowM / stepM / 2));
  return v.map((_, i) => {
    let s = 0;
    for (let k = -h; k <= h; k++) s += v[(((i + k) % n) + n) % n]!;
    return s / (2 * h + 1);
  });
}

/** Removes immediate back-tracking (A-B-A) from a node path. */
export function trimSpurs<T>(path: T[]): T[] {
  const out: T[] = [];
  for (const p of path) {
    if (out.length >= 2 && out[out.length - 2] === p) out.pop();
    else if (out[out.length - 1] !== p) out.push(p);
  }
  return out;
}
