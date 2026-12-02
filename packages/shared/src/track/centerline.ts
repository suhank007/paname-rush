import { lerpAngle, mod, wrapPi } from '../math';

/**
 * Coordinate conventions (see docs/PHASE0_PLAN.md §4):
 *   metres; x = east, y = up, z = south.
 *   heading `h` is the angle from +Z towards +X, so forward = (sin h, cos h).
 *   right of travel = (-cos h, sin h). Increasing h turns LEFT.
 *   `s` is arc length along the centreline; `lat` is lateral offset, positive = right of travel.
 */

export interface ControlPointInput {
  readonly p: readonly [number, number, number];
  /** [left, right] drivable half-width in metres. */
  readonly w: readonly [number, number];
}

export interface CenterSample {
  x: number;
  y: number;
  z: number;
  h: number;
  halfL: number;
  halfR: number;
  /** Signed curvature in 1/m. Positive = turning left. */
  curv: number;
  /** Rise over horizontal run along the direction of travel (0.05 = a 5 % climb). */
  slope: number;
  s: number;
}

export const makeSample = (): CenterSample => ({ x: 0, y: 0, z: 0, h: 0, halfL: 0, halfR: 0, curv: 0, slope: 0, s: 0 });

export interface Projection {
  s: number;
  lat: number;
  dist: number;
  index: number;
}

export const makeProjection = (): Projection => ({ s: 0, lat: 0, dist: 0, index: 0 });

const ALPHA = 0.5; // centripetal Catmull-Rom
const DENSE_STEP = 0.25;

type P3 = [number, number, number];

function knot(t: number, a: P3, b: P3): number {
  const d = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  return t + Math.max(Math.pow(d, ALPHA), 1e-4);
}

/** Barry-Goldman evaluation of a centripetal Catmull-Rom segment between p1 and p2 at u in [0, 1]. */
function evalSegment(p0: P3, p1: P3, p2: P3, p3: P3, u: number, out: P3): void {
  const t0 = 0;
  const t1 = knot(t0, p0, p1);
  const t2 = knot(t1, p1, p2);
  const t3 = knot(t2, p2, p3);
  const t = t1 + (t2 - t1) * u;
  for (let c = 0; c < 3; c++) {
    const a1 = ((t1 - t) / (t1 - t0)) * p0[c]! + ((t - t0) / (t1 - t0)) * p1[c]!;
    const a2 = ((t2 - t) / (t2 - t1)) * p1[c]! + ((t - t1) / (t2 - t1)) * p2[c]!;
    const a3 = ((t3 - t) / (t3 - t2)) * p2[c]! + ((t - t2) / (t3 - t2)) * p3[c]!;
    const b1 = ((t2 - t) / (t2 - t0)) * a1 + ((t - t0) / (t2 - t0)) * a2;
    const b2 = ((t3 - t) / (t3 - t1)) * a2 + ((t - t1) / (t3 - t1)) * a3;
    out[c] = ((t2 - t) / (t2 - t1)) * b1 + ((t - t1) / (t2 - t1)) * b2;
  }
}

/**
 * Arc-length-uniform sample table of a centripetal Catmull-Rom spline.
 * The same code runs on the client and (later) the server, so queries are identical.
 */
export class Centerline {
  readonly closed: boolean;
  readonly count: number;
  readonly step: number;
  readonly length: number;
  readonly x: Float64Array;
  readonly y: Float64Array;
  readonly z: Float64Array;
  readonly h: Float64Array;
  readonly halfL: Float64Array;
  readonly halfR: Float64Array;
  readonly curv: Float64Array;
  /** Rise over horizontal run along the direction of travel. */
  readonly slope: Float64Array;

  constructor(points: readonly ControlPointInput[], closed: boolean, spacing = 1) {
    const n = points.length;
    if (n < (closed ? 3 : 2)) throw new Error('Centerline needs at least ' + (closed ? 3 : 2) + ' control points');
    this.closed = closed;

    const P = (i: number): P3 => {
      const q = closed ? points[mod(i, n)]! : points[Math.min(Math.max(i, 0), n - 1)]!;
      return [q.p[0], q.p[1], q.p[2]];
    };
    const W = (i: number): readonly [number, number] => (closed ? points[mod(i, n)]! : points[Math.min(Math.max(i, 0), n - 1)]!).w;

    // --- dense polyline ---
    const dx: number[] = [];
    const dy: number[] = [];
    const dz: number[] = [];
    const dl: number[] = [];
    const dr: number[] = [];
    const segs = closed ? n : n - 1;
    const tmp: P3 = [0, 0, 0];
    for (let seg = 0; seg < segs; seg++) {
      const p1 = P(seg);
      const p2 = P(seg + 1);
      let p0 = P(seg - 1);
      let p3 = P(seg + 2);
      if (!closed && seg === 0) p0 = [2 * p1[0] - p2[0], 2 * p1[1] - p2[1], 2 * p1[2] - p2[2]];
      if (!closed && seg === segs - 1) p3 = [2 * p2[0] - p1[0], 2 * p2[1] - p1[1], 2 * p2[2] - p1[2]];
      const chord = Math.hypot(p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]);
      const sub = Math.max(8, Math.ceil(chord / DENSE_STEP));
      const w1 = W(seg);
      const w2 = W(seg + 1);
      const last = !closed && seg === segs - 1;
      const kMax = last ? sub : sub - 1;
      for (let k = 0; k <= kMax; k++) {
        const u = k / sub;
        evalSegment(p0, p1, p2, p3, u, tmp);
        dx.push(tmp[0]);
        dy.push(tmp[1]);
        dz.push(tmp[2]);
        dl.push(w1[0] + (w2[0] - w1[0]) * u);
        dr.push(w1[1] + (w2[1] - w1[1]) * u);
      }
    }
    if (closed) {
      dx.push(dx[0]!);
      dy.push(dy[0]!);
      dz.push(dz[0]!);
      dl.push(dl[0]!);
      dr.push(dr[0]!);
    }

    // --- cumulative length ---
    const m = dx.length;
    const cum = new Float64Array(m);
    for (let i = 1; i < m; i++) {
      cum[i] = cum[i - 1]! + Math.hypot(dx[i]! - dx[i - 1]!, dy[i]! - dy[i - 1]!, dz[i]! - dz[i - 1]!);
    }
    const total = cum[m - 1]!;

    // --- uniform resample ---
    const count = closed ? Math.max(8, Math.round(total / spacing)) : Math.max(2, Math.ceil(total / spacing) + 1);
    const step = closed ? total / count : total / (count - 1);
    this.count = count;
    this.step = step;
    this.length = total;
    this.x = new Float64Array(count);
    this.y = new Float64Array(count);
    this.z = new Float64Array(count);
    this.halfL = new Float64Array(count);
    this.halfR = new Float64Array(count);
    this.h = new Float64Array(count);
    this.curv = new Float64Array(count);
    this.slope = new Float64Array(count);

    let j = 0;
    for (let i = 0; i < count; i++) {
      const s = i * step;
      while (j < m - 2 && cum[j + 1]! < s) j++;
      const span = cum[j + 1]! - cum[j]!;
      const t = span > 1e-9 ? (s - cum[j]!) / span : 0;
      this.x[i] = dx[j]! + (dx[j + 1]! - dx[j]!) * t;
      this.y[i] = dy[j]! + (dy[j + 1]! - dy[j]!) * t;
      this.z[i] = dz[j]! + (dz[j + 1]! - dz[j]!) * t;
      this.halfL[i] = dl[j]! + (dl[j + 1]! - dl[j]!) * t;
      this.halfR[i] = dr[j]! + (dr[j + 1]! - dr[j]!) * t;
    }

    // --- headings + curvature ---
    const idx = (i: number): number => (closed ? mod(i, count) : Math.min(Math.max(i, 0), count - 1));
    for (let i = 0; i < count; i++) {
      const a = idx(i - 1);
      const b = idx(i + 1);
      this.h[i] = Math.atan2(this.x[b]! - this.x[a]!, this.z[b]! - this.z[a]!);
    }
    const raw = new Float64Array(count);
    for (let i = 0; i < count; i++) {
      const a = idx(i - 2);
      const b = idx(i + 2);
      raw[i] = wrapPi(this.h[b]! - this.h[a]!) / (4 * step);
    }
    for (let i = 0; i < count; i++) {
      this.curv[i] = (raw[idx(i - 1)]! + raw[i]! + raw[idx(i + 1)]!) / 3;
    }
    // grade, averaged over +-3 samples so the force on the car changes smoothly
    for (let i = 0; i < count; i++) {
      const a = idx(i - 3);
      const b = idx(i + 3);
      const run = Math.hypot(this.x[b]! - this.x[a]!, this.z[b]! - this.z[a]!);
      this.slope[i] = run > 1e-6 ? (this.y[b]! - this.y[a]!) / run : 0;
    }
  }

  /** Wraps (closed) or clamps (open) an arc length into the valid range. */
  wrapS(s: number): number {
    return this.closed ? mod(s, this.length) : Math.min(Math.max(s, 0), this.length);
  }

  /** Writes the interpolated centreline sample at arc length `s` into `out`. */
  at(s: number, out: CenterSample): CenterSample {
    const sw = this.wrapS(s);
    const f = sw / this.step;
    let i0 = Math.floor(f);
    let t = f - i0;
    if (!this.closed && i0 >= this.count - 1) {
      i0 = this.count - 2;
      t = 1;
    }
    const i1 = this.closed ? (i0 + 1) % this.count : i0 + 1;
    out.x = this.x[i0]! + (this.x[i1]! - this.x[i0]!) * t;
    out.y = this.y[i0]! + (this.y[i1]! - this.y[i0]!) * t;
    out.z = this.z[i0]! + (this.z[i1]! - this.z[i0]!) * t;
    out.h = lerpAngle(this.h[i0]!, this.h[i1]!, t);
    out.halfL = this.halfL[i0]! + (this.halfL[i1]! - this.halfL[i0]!) * t;
    out.halfR = this.halfR[i0]! + (this.halfR[i1]! - this.halfR[i0]!) * t;
    out.curv = this.curv[i0]! + (this.curv[i1]! - this.curv[i0]!) * t;
    out.slope = this.slope[i0]! + (this.slope[i1]! - this.slope[i0]!) * t;
    out.s = sw;
    return out;
  }

  /**
   * Projects a world point onto the centreline, searching near `hint` (a sample index).
   * Falls back to a global search if the point is far from the hinted region.
   */
  project(px: number, pz: number, hint: number, out: Projection, window = 10): Projection {
    let best = this.projectRange(px, pz, hint - window, hint + window, out);
    if (best > 40 * 40) {
      best = this.projectRange(px, pz, 0, this.count - 1, out);
    }
    out.dist = Math.sqrt(best);
    return out;
  }

  private projectRange(px: number, pz: number, lo: number, hi: number, out: Projection): number {
    const n = this.count;
    const segs = this.closed ? n : n - 1;
    let best = Infinity;
    for (let k = lo; k <= hi; k++) {
      let i = k;
      if (this.closed) i = mod(k, n);
      else if (i < 0 || i >= segs) continue;
      const j = this.closed ? (i + 1) % n : i + 1;
      const ax = this.x[i]!;
      const az = this.z[i]!;
      const ex = this.x[j]! - ax;
      const ez = this.z[j]! - az;
      const len2 = ex * ex + ez * ez;
      let t = len2 > 1e-12 ? ((px - ax) * ex + (pz - az) * ez) / len2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const cx = ax + ex * t;
      const cz = az + ez * t;
      const d2 = (px - cx) * (px - cx) + (pz - cz) * (pz - cz);
      if (d2 < best) {
        best = d2;
        const len = Math.sqrt(len2) || 1;
        // right of travel = (-cos h, sin h) with sin h = ex/len, cos h = ez/len
        out.lat = (px - cx) * (-ez / len) + (pz - cz) * (ex / len);
        out.index = i;
        out.s = (i + t) * this.step;
      }
    }
    return best;
  }

  /** Index of the sample nearest to arc length `s`. */
  indexAt(s: number): number {
    const f = Math.round(this.wrapS(s) / this.step);
    return this.closed ? f % this.count : Math.min(f, this.count - 1);
  }
}
