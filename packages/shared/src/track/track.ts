import { mod } from '../math';
import { Centerline, makeSample, type CenterSample } from './centerline';
import type { SurfaceType, TrackData } from './schema';
import type { FreeGround } from '../world/ground';

export interface Contact {
  nx: number;
  nz: number;
  depth: number;
}

export interface GridPose {
  x: number;
  z: number;
  h: number;
  /** Arc length of the slot (negative = behind the finish line, before wrapping). */
  s: number;
}

export interface PickupSpot {
  x: number;
  z: number;
  s: number;
}

const CELL = 12;
const cellKey = (cx: number, cz: number): number => (cx + 32768) * 65536 + (cz + 32768);

/** Runtime view of a track: centreline lookup table, surfaces, collision world, grid and pickups. */
export class Track {
  readonly data: TrackData;
  readonly centerline: Centerline;
  readonly length: number;
  readonly closed: boolean;
  readonly checkpoints: readonly number[];
  readonly pickups: readonly PickupSpot[];
  /**
   * Set on a free-roam city: the car then drives on the world's own ground (heights, walls, bridges) and has no race line to follow, so
   * progress, the corridor and the centreline grade are not used.
   */
  ground: FreeGround | null = null;
  /** With `ground`: this track is also a race route, so progress along it is still measured (a free-roam map has no route: false). */
  routeRace = false;

  private readonly segs: Float64Array; // x1,z1,x2,z2 per wall segment
  private readonly circles: Float64Array; // x,z,r per obstacle
  private readonly buckets = new Map<number, number[]>();
  private readonly segCount: number;

  constructor(data: TrackData) {
    this.data = data;
    this.closed = data.spline.closed;
    this.centerline = new Centerline(data.spline.points, data.spline.closed, 1);
    this.length = this.centerline.length;
    this.checkpoints = data.checkpoints.map((c) => c.s).sort((a, b) => a - b);

    const tmp = makeSample();
    this.pickups = data.pickups.map((p) => {
      this.centerline.at(p.s, tmp);
      return { x: tmp.x + -Math.cos(tmp.h) * p.lat, z: tmp.z + Math.sin(tmp.h) * p.lat, s: this.centerline.wrapS(p.s) };
    });

    // --- collision world ---
    const segs: number[] = [];
    for (const w of data.collision.walls) {
      const n = w.pts.length;
      const last = w.closed ? n : n - 1;
      for (let i = 0; i < last; i++) {
        const a = w.pts[i]!;
        const b = w.pts[(i + 1) % n]!;
        segs.push(a[0], a[1], b[0], b[1]);
      }
    }
    this.segs = Float64Array.from(segs);
    this.segCount = this.segs.length / 4;
    const circ: number[] = [];
    for (const c of data.collision.circles) circ.push(c.x, c.z, c.r);
    this.circles = Float64Array.from(circ);

    for (let i = 0; i < this.segCount; i++) {
      const x1 = this.segs[i * 4]!;
      const z1 = this.segs[i * 4 + 1]!;
      const x2 = this.segs[i * 4 + 2]!;
      const z2 = this.segs[i * 4 + 3]!;
      this.insert(i, Math.min(x1, x2), Math.min(z1, z2), Math.max(x1, x2), Math.max(z1, z2));
    }
    for (let i = 0; i < this.circles.length / 3; i++) {
      const x = this.circles[i * 3]!;
      const z = this.circles[i * 3 + 1]!;
      const r = this.circles[i * 3 + 2]!;
      this.insert(this.segCount + i, x - r, z - r, x + r, z + r);
    }
  }

  private insert(id: number, minX: number, minZ: number, maxX: number, maxZ: number): void {
    const x0 = Math.floor(minX / CELL);
    const x1 = Math.floor(maxX / CELL);
    const z0 = Math.floor(minZ / CELL);
    const z1 = Math.floor(maxZ / CELL);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const key = cellKey(cx, cz);
        const list = this.buckets.get(key);
        if (list) list.push(id);
        else this.buckets.set(key, [id]);
      }
    }
  }

  surfaceAt(s: number): SurfaceType {
    const ss = this.centerline.wrapS(s);
    for (const surf of this.data.surfaces) {
      if (ss >= surf.s0 && ss < surf.s1) return surf.type;
    }
    return 'asphalt';
  }

  /** Pose of grid slot `slot` (0 = pole), behind the finish line, facing along the track. */
  gridPose(slot: number, out: GridPose = { x: 0, z: 0, h: 0, s: 0 }): GridPose {
    const g = this.data.grid;
    const lanes = g.lateralOffsetsM.length;
    const row = Math.floor(slot / lanes);
    const lane = slot % lanes;
    const s = this.data.finish.s - (row + 1) * g.rowSpacingM;
    const c: CenterSample = this.centerline.at(s, makeSample());
    const lat = g.lateralOffsetsM[lane]!;
    out.x = c.x + -Math.cos(c.h) * lat;
    out.z = c.z + Math.sin(c.h) * lat;
    out.h = c.h;
    out.s = s;
    return out;
  }

  /**
   * Deepest penetration of a circle (centre x,z radius r) into walls/obstacles.
   * `out.nx,nz` points from the obstacle towards the circle centre.
   */
  queryCircle(x: number, z: number, r: number, out: Contact): boolean {
    const cx0 = Math.floor((x - r) / CELL);
    const cx1 = Math.floor((x + r) / CELL);
    const cz0 = Math.floor((z - r) / CELL);
    const cz1 = Math.floor((z + r) / CELL);
    // a free-roam city has its own walls (buildings, quays); the stub loop's rings must never block it
    if (this.ground) return this.ground.queryCircle(x, z, r, out);
    let best = 0;
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cz = cz0; cz <= cz1; cz++) {
        const list = this.buckets.get(cellKey(cx, cz));
        if (!list) continue;
        for (let k = 0; k < list.length; k++) {
          const id = list[k]!;
          let qx: number;
          let qz: number;
          let rad = r;
          if (id < this.segCount) {
            const ax = this.segs[id * 4]!;
            const az = this.segs[id * 4 + 1]!;
            const ex = this.segs[id * 4 + 2]! - ax;
            const ez = this.segs[id * 4 + 3]! - az;
            const len2 = ex * ex + ez * ez;
            let t = len2 > 1e-12 ? ((x - ax) * ex + (z - az) * ez) / len2 : 0;
            t = t < 0 ? 0 : t > 1 ? 1 : t;
            qx = ax + ex * t;
            qz = az + ez * t;
          } else {
            const ci = id - this.segCount;
            qx = this.circles[ci * 3]!;
            qz = this.circles[ci * 3 + 1]!;
            rad += this.circles[ci * 3 + 2]!;
          }
          const dx = x - qx;
          const dz = z - qz;
          const d2 = dx * dx + dz * dz;
          if (d2 < rad * rad) {
            const d = Math.sqrt(d2);
            const depth = rad - d;
            if (depth > best) {
              best = depth;
              if (d > 1e-6) {
                out.nx = dx / d;
                out.nz = dz / d;
              } else {
                out.nx = 0;
                out.nz = 1;
              }
              out.depth = depth;
            }
          }
        }
      }
    }
    return best > 0;
  }

  /** Signed shortest distance along the track from `from` to `to` (closed tracks wrap). */
  deltaS(from: number, to: number): number {
    if (!this.closed) return to - from;
    return mod(to - from + this.length / 2, this.length) - this.length / 2;
  }
}
