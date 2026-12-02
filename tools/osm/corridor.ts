import type { Pt } from './geo';

/** Spatial hash of the route: nearest-sample distance queries and "which corridor quads touch this box" queries. */
export class RouteIndex {
  private readonly cell = 40;
  private readonly grid = new Map<string, number[]>();
  private readonly quadGrid = new Map<string, number[]>();
  readonly quads: Pt[][] = [];

  constructor(
    readonly pts: Pt[],
    readonly half: number[],
  ) {
    pts.forEach((p, i) => {
      const k = this.key(p[0], p[1]);
      const l = this.grid.get(k);
      if (l) l.push(i);
      else this.grid.set(k, [i]);
    });
  }

  private key(x: number, z: number): string {
    return `${Math.floor(x / this.cell)}_${Math.floor(z / this.cell)}`;
  }

  /** Nearest route sample within `maxD` metres, or null. */
  nearest(x: number, z: number, maxD = 400): { d: number; i: number } | null {
    const r = Math.ceil(maxD / this.cell);
    const cx = Math.floor(x / this.cell);
    const cz = Math.floor(z / this.cell);
    let best: { d: number; i: number } | null = null;
    for (let dx = -r; dx <= r; dx++) {
      for (let dz = -r; dz <= r; dz++) {
        const l = this.grid.get(`${cx + dx}_${cz + dz}`);
        if (!l) continue;
        for (const i of l) {
          const d = Math.hypot(this.pts[i]![0] - x, this.pts[i]![1] - z);
          if (d <= maxD && (!best || d < best.d || (d === best.d && i < best.i))) best = { d, i };
        }
      }
    }
    return best;
  }

  addQuad(q: Pt[]): void {
    const id = this.quads.push(q) - 1;
    let minX = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxZ = -Infinity;
    for (const [x, z] of q) {
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z);
      maxZ = Math.max(maxZ, z);
    }
    for (let cx = Math.floor(minX / this.cell); cx <= Math.floor(maxX / this.cell); cx++) {
      for (let cz = Math.floor(minZ / this.cell); cz <= Math.floor(maxZ / this.cell); cz++) {
        const k = `${cx}_${cz}`;
        const l = this.quadGrid.get(k);
        if (l) l.push(id);
        else this.quadGrid.set(k, [id]);
      }
    }
  }

  quadsNear(minX: number, minZ: number, maxX: number, maxZ: number): Pt[][] {
    const seen = new Set<number>();
    for (let cx = Math.floor(minX / this.cell); cx <= Math.floor(maxX / this.cell); cx++) {
      for (let cz = Math.floor(minZ / this.cell); cz <= Math.floor(maxZ / this.cell); cz++) {
        for (const id of this.quadGrid.get(`${cx}_${cz}`) ?? []) seen.add(id);
      }
    }
    return [...seen].sort((a, b) => a - b).map((i) => this.quads[i]!);
  }
}
