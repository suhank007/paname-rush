import type { SurfaceType } from '../track/schema';
import type { Contact } from '../track/track';
import { DECK_STRIDE, type ChunkCollision } from './chunk';
import type { HeightField } from './terrain';

/**
 * The ground of a free-roam city: heights from the height field (plus bridge decks), and the walls a car can hit (building footprints, quay
 * edges, bridge parapets). Chunks of collision come and go as the streamer loads and drops them; the car only ever sees what is loaded
 * around it. Pure maths on plain arrays (no DOM, no three), so the deterministic sim and the unit tests use it directly.
 */

/** Upper bound on walls or decks per chunk (ids pack chunk slot and index). */
const WALL_RANGE = 1 << 20;
const CELL = 12;
const cellKey = (cx: number, cz: number): number => (cx + 32768) * 65536 + (cz + 32768);
/** Distance either side of a point at which the height is sampled to find the slope along a heading. */
const GRADE_SPAN = 1.4;
/** One chunk's walls and decks, in world coordinates, kept so they can be taken out of the grid again. */
interface Loaded {
  walls: Float64Array;
  decks: Float64Array;
}

export class FreeGround {
  private readonly loaded = new Map<string, Loaded>();
  /** Cell -> wall ids (chunk slot * WALL_RANGE + index). */
  private readonly wallCells = new Map<number, number[]>();
  private readonly deckCells = new Map<number, number[]>();
  private readonly slots: Array<Loaded | null> = [];
  private readonly slotOf = new Map<string, number>();
  private readonly free: number[] = [];

  /** Chunk cells that currently have their collision loaded, by the cell the chunk centre falls in. */
  private readonly covered = new Map<string, string>();
  private readonly cells = new Set<string>();

  /** `chunkSize` is the side of a chunk in metres (the streamer's grid), so `covers` can tell which points have their walls and bridges loaded. */
  constructor(
    readonly field: HeightField,
    private readonly chunkSize = 160,
  ) {}

  /** True when the chunk around (x, z) is loaded. A car far from the player (a rival, a police car) may be outside it: then there are no walls or decks there. */
  covers(x: number, z: number): boolean {
    return this.cells.has(`${Math.floor(x / this.chunkSize)}_${Math.floor(z / this.chunkSize)}`);
  }

  has(key: string): boolean {
    return this.loaded.has(key);
  }

  get chunkCount(): number {
    return this.loaded.size;
  }

  /** Number of wall segments currently in the grid. */
  get wallCount(): number {
    let n = 0;
    for (const l of this.loaded.values()) n += l.walls.length / 4;
    return n;
  }

  /** Adds one chunk's collision. `cx`,`cz` are the chunk centre (the origin of its local coordinates). */
  addChunk(key: string, cx: number, cz: number, col: ChunkCollision): void {
    if (this.loaded.has(key)) this.removeChunk(key);
    const walls = new Float64Array(col.walls.length);
    for (let i = 0; i < walls.length; i += 2) {
      walls[i] = col.walls[i]! + cx;
      walls[i + 1] = col.walls[i + 1]! + cz;
    }
    const nd = col.decks.length / DECK_STRIDE;
    const decks = new Float64Array(nd * DECK_STRIDE);
    for (let k = 0; k < nd; k++) {
      const o = k * DECK_STRIDE;
      decks[o] = col.decks[o]! + cx;
      decks[o + 1] = col.decks[o + 1]! + cz;
      decks[o + 2] = col.decks[o + 2]! + cx;
      decks[o + 3] = col.decks[o + 3]! + cz;
      decks[o + 4] = col.decks[o + 4]!;
      decks[o + 5] = col.decks[o + 5]!;
      decks[o + 6] = col.decks[o + 6]!;
    }
    const cell = `${Math.floor(cx / this.chunkSize)}_${Math.floor(cz / this.chunkSize)}`;
    this.covered.set(key, cell);
    this.cells.add(cell);
    const entry: Loaded = { walls, decks };
    const slot = this.free.pop() ?? this.slots.length;
    this.slots[slot] = entry;
    this.slotOf.set(key, slot);
    this.loaded.set(key, entry);
    for (let i = 0; i < walls.length; i += 4) {
      this.insert(this.wallCells, slot * WALL_RANGE + i / 4, Math.min(walls[i]!, walls[i + 2]!), Math.min(walls[i + 1]!, walls[i + 3]!), Math.max(walls[i]!, walls[i + 2]!), Math.max(walls[i + 1]!, walls[i + 3]!));
    }
    for (let k = 0; k < nd; k++) {
      const o = k * DECK_STRIDE;
      const pad = decks[o + 4]! / 2;
      this.insert(this.deckCells, slot * WALL_RANGE + k, Math.min(decks[o]!, decks[o + 2]!) - pad, Math.min(decks[o + 1]!, decks[o + 3]!) - pad, Math.max(decks[o]!, decks[o + 2]!) + pad, Math.max(decks[o + 1]!, decks[o + 3]!) + pad);
    }
  }

  removeChunk(key: string): void {
    const entry = this.loaded.get(key);
    const slot = this.slotOf.get(key);
    if (!entry || slot === undefined) return;
    const { walls, decks } = entry;
    for (let i = 0; i < walls.length; i += 4) {
      this.remove(this.wallCells, slot * WALL_RANGE + i / 4, Math.min(walls[i]!, walls[i + 2]!), Math.min(walls[i + 1]!, walls[i + 3]!), Math.max(walls[i]!, walls[i + 2]!), Math.max(walls[i + 1]!, walls[i + 3]!));
    }
    for (let k = 0; k < decks.length / DECK_STRIDE; k++) {
      const o = k * DECK_STRIDE;
      const pad = decks[o + 4]! / 2;
      this.remove(this.deckCells, slot * WALL_RANGE + k, Math.min(decks[o]!, decks[o + 2]!) - pad, Math.min(decks[o + 1]!, decks[o + 3]!) - pad, Math.max(decks[o]!, decks[o + 2]!) + pad, Math.max(decks[o + 1]!, decks[o + 3]!) + pad);
    }
    const cell = this.covered.get(key);
    this.covered.delete(key);
    if (cell) this.cells.delete(cell);
    this.slots[slot] = null;
    this.free.push(slot);
    this.slotOf.delete(key);
    this.loaded.delete(key);
  }

  private insert(map: Map<number, number[]>, id: number, minX: number, minZ: number, maxX: number, maxZ: number): void {
    const x1 = Math.floor(maxX / CELL);
    const z1 = Math.floor(maxZ / CELL);
    for (let cx = Math.floor(minX / CELL); cx <= x1; cx++) {
      for (let cz = Math.floor(minZ / CELL); cz <= z1; cz++) {
        const k = cellKey(cx, cz);
        const list = map.get(k);
        if (list) list.push(id);
        else map.set(k, [id]);
      }
    }
  }

  private remove(map: Map<number, number[]>, id: number, minX: number, minZ: number, maxX: number, maxZ: number): void {
    const x1 = Math.floor(maxX / CELL);
    const z1 = Math.floor(maxZ / CELL);
    for (let cx = Math.floor(minX / CELL); cx <= x1; cx++) {
      for (let cz = Math.floor(minZ / CELL); cz <= z1; cz++) {
        const k = cellKey(cx, cz);
        const list = map.get(k);
        if (!list) continue;
        const at = list.indexOf(id);
        if (at >= 0) {
          list[at] = list[list.length - 1]!;
          list.pop();
        }
        if (list.length === 0) map.delete(k);
      }
    }
  }

  /**
   * Deepest penetration of a circle into the loaded walls; `out.nx,nz` points from the wall towards the circle centre (the same contract as
   * `Track.queryCircle`, so the vehicle code does not care where a wall came from).
   */
  queryCircle(x: number, z: number, r: number, out: Contact): boolean {
    const cx0 = Math.floor((x - r) / CELL);
    const cx1 = Math.floor((x + r) / CELL);
    const cz0 = Math.floor((z - r) / CELL);
    const cz1 = Math.floor((z + r) / CELL);
    let best = 0;
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cz = cz0; cz <= cz1; cz++) {
        const list = this.wallCells.get(cellKey(cx, cz));
        if (!list) continue;
        for (let k = 0; k < list.length; k++) {
          const id = list[k]!;
          const entry = this.slots[Math.floor(id / WALL_RANGE)];
          if (!entry) continue;
          const i = (id % WALL_RANGE) * 4;
          const ax = entry.walls[i]!;
          const az = entry.walls[i + 1]!;
          const ex = entry.walls[i + 2]! - ax;
          const ez = entry.walls[i + 3]! - az;
          const len2 = ex * ex + ez * ez;
          let t = len2 > 1e-12 ? ((x - ax) * ex + (z - az) * ez) / len2 : 0;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const dx = x - (ax + ex * t);
          const dz = z - (az + ez * t);
          const d2 = dx * dx + dz * dz;
          if (d2 >= r * r) continue;
          const d = Math.sqrt(d2);
          const depth = r - d;
          if (depth > best) {
            best = depth;
            if (d > 1e-6) {
              out.nx = dx / d;
              out.nz = dz / d;
            } else {
              // the centre is exactly on the wall: push out sideways from the wall's direction
              const len = Math.sqrt(len2) || 1;
              out.nx = -ez / len;
              out.nz = ex / len;
            }
            out.depth = depth;
          }
        }
      }
    }
    return best > 0;
  }

  /** Height of a bridge deck over the point, or -Infinity when none covers it. */
  private deckAt(x: number, z: number): number {
    const list = this.deckCells.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!list) return -Infinity;
    let best = -Infinity;
    for (let k = 0; k < list.length; k++) {
      const id = list[k]!;
      const entry = this.slots[Math.floor(id / WALL_RANGE)];
      if (!entry) continue;
      const o = (id % WALL_RANGE) * DECK_STRIDE;
      const ax = entry.decks[o]!;
      const az = entry.decks[o + 1]!;
      const ex = entry.decks[o + 2]! - ax;
      const ez = entry.decks[o + 3]! - az;
      const len2 = ex * ex + ez * ez;
      if (len2 < 1e-9) continue;
      const t = ((x - ax) * ex + (z - az) * ez) / len2;
      if (t < 0 || t > 1) continue;
      const lat = Math.abs((x - ax) * ez - (z - az) * ex) / Math.sqrt(len2);
      if (lat > entry.decks[o + 4]! / 2) continue;
      const y = entry.decks[o + 5]! + (entry.decks[o + 6]! - entry.decks[o + 5]!) * t;
      if (y > best) best = y;
    }
    return best;
  }

  /** Surface height (metres above the height field's base) at a point: the ground, or a bridge deck when one is higher. */
  heightAt(x: number, z: number): number {
    const g = this.field.at(x, z);
    const d = this.deckAt(x, z);
    return d > g ? d : g;
  }

  /** Slope (rise over run) along heading `h` (the car's forward is (sin h, cos h)): positive uphill. */
  gradeAt(x: number, z: number, h: number): number {
    const sx = Math.sin(h) * GRADE_SPAN;
    const sz = Math.cos(h) * GRADE_SPAN;
    return (this.heightAt(x + sx, z + sz) - this.heightAt(x - sx, z - sz)) / (2 * GRADE_SPAN);
  }

  /** The paving under a point (one kind everywhere for now). */
  surfaceAt(_x: number, _z: number): SurfaceType {
    return 'asphalt';
  }
}
