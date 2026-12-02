import earcut from 'earcut';
import polygonClipping from 'polygon-clipping';
import { DECK_STRIDE, encodeChunk, type ChunkData, type ChunkMesh, type ChunkMeshKind } from '@paname/shared';
import type { Pt } from './geo';

export const CHUNK = 160;

interface Acc {
  pos: number[];
  uv: number[];
  col: number[];
  idx: number[];
}

interface ChunkAcc {
  cx: number;
  cz: number;
  facade: Acc;
  roof: Acc;
  ground: Acc;
  water: Acc;
  /** Free-roam collision, absolute metres: x1,z1,x2,z2 per wall; x1,z1,x2,z2,width,y1,y2 per bridge deck. */
  walls: number[];
  decks: number[];
}

const newAcc = (): Acc => ({ pos: [], uv: [], col: [], idx: [] });

export type RGB = readonly [number, number, number];

/** Collects triangles per 160 m chunk. Positions are absolute metres; they are made chunk-local on `finish()`. */
export type HeightFn = (x: number, z: number) => number;

export class WorldBuilder {
  private readonly chunks = new Map<string, ChunkAcc>();
  /** Ground height; when set, `quad(..., drape)` and `drapedPolygon` follow it. */
  terrain: HeightFn | null = null;
  /** Added to every vertex height (set per building to its footprint's ground level). */
  yBase = 0;

  private chunkFor(x: number, z: number): ChunkAcc {
    const cx = Math.floor(x / CHUNK);
    const cz = Math.floor(z / CHUNK);
    const k = `${cx}_${cz}`;
    let c = this.chunks.get(k);
    if (!c) {
      c = { cx, cz, facade: newAcc(), roof: newAcc(), ground: newAcc(), water: newAcc(), walls: [], decks: [] };
      this.chunks.set(k, c);
    }
    return c;
  }

  acc(kind: ChunkMeshKind, x: number, z: number): Acc {
    return this.chunkFor(x, z)[kind];
  }

  /** A wall segment a car cannot cross (free-roam collision); it lives in the chunk that holds its middle. */
  wall(x1: number, z1: number, x2: number, z2: number): void {
    this.chunkFor((x1 + x2) / 2, (z1 + z2) / 2).walls.push(x1, z1, x2, z2);
  }

  /** A bridge deck piece (a strip of `width` m along p -> q) with its surface height at each end; cars drive on it over the river. */
  deck(x1: number, z1: number, x2: number, z2: number, width: number, y1: number, y2: number): void {
    this.chunkFor((x1 + x2) / 2, (z1 + z2) / 2).decks.push(x1, z1, x2, z2, width, y1, y2);
  }

  vertex(a: Acc, x: number, y: number, z: number, c: RGB, u = 0, v = 0): number {
    const i = a.pos.length / 3;
    a.pos.push(x, y + this.yBase, z);
    a.col.push(c[0], c[1], c[2]);
    a.uv.push(u, v);
    return i;
  }

  /** Adds a quad (p0..p3 in order around the edge); winding is chosen so the face looks along `hint`. */
  quad(a: Acc, pts: [number, number, number][], uvs: Pt[] | null, c: RGB, hint: [number, number, number], drape = false): void {
    if (drape && this.terrain) pts = pts.map(([x, y, z]) => [x, y + this.terrain!(x, z), z] as [number, number, number]);
    const [p0, p1, , p3] = pts as [[number, number, number], [number, number, number], [number, number, number], [number, number, number]];
    const e1 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
    const e2 = [p3[0] - p0[0], p3[1] - p0[1], p3[2] - p0[2]];
    const n = [e1[1]! * e2[2]! - e1[2]! * e2[1]!, e1[2]! * e2[0]! - e1[0]! * e2[2]!, e1[0]! * e2[1]! - e1[1]! * e2[0]!];
    const flip = n[0]! * hint[0] + n[1]! * hint[1] + n[2]! * hint[2] < 0;
    const ids = pts.map((p, i) => this.vertex(a, p[0], p[1], p[2], c, uvs?.[i]?.[0] ?? 0, uvs?.[i]?.[1] ?? 0)) as [number, number, number, number];
    if (flip) a.idx.push(ids[0], ids[3], ids[2], ids[0], ids[2], ids[1]);
    else a.idx.push(ids[0], ids[1], ids[2], ids[0], ids[2], ids[3]);
  }

  /** Flat polygon (with holes) at height y, facing up. */
  polygon(a: Acc, outer: Pt[], holes: Pt[][], y: number, c: RGB): void {
    const flat: number[] = [];
    const holeIdx: number[] = [];
    for (const p of outer) flat.push(p[0], p[1]);
    for (const h of holes) {
      holeIdx.push(flat.length / 2);
      for (const p of h) flat.push(p[0], p[1]);
    }
    const tris = earcut(flat, holeIdx.length ? holeIdx : undefined, 2);
    const base = a.pos.length / 3;
    for (let i = 0; i < flat.length; i += 2) this.vertex(a, flat[i]!, y, flat[i + 1]!, c);
    for (let t = 0; t < tris.length; t += 3) {
      const i0 = tris[t]!;
      const i1 = tris[t + 1]!;
      const i2 = tris[t + 2]!;
      // face up: the y component of (b-a) x (c-a) must be positive
      const ax = flat[i0 * 2]!;
      const az = flat[i0 * 2 + 1]!;
      const ny = (flat[i1 * 2 + 1]! - az) * (flat[i2 * 2]! - ax) - (flat[i1 * 2]! - ax) * (flat[i2 * 2 + 1]! - az);
      if (ny >= 0) a.idx.push(base + i0, base + i1, base + i2);
      else a.idx.push(base + i0, base + i2, base + i1);
    }
  }

  /**
   * Polygon (with holes) that follows the terrain: the polygon is cut along the terrain lattice (so it gets vertices at
   * least every `cell` metres), and each vertex takes the ground height + `y`. Falls back to a flat polygon without terrain.
   */
  drapedPolygon(a: Acc, outer: Pt[], holes: Pt[][], y: number, c: RGB, cell: number): void {
    const terrain = this.terrain;
    if (!terrain) {
      this.polygon(a, outer, holes, y, c);
      return;
    }
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const [x, z] of outer) {
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z);
      maxZ = Math.max(maxZ, z);
    }
    const subject: polygonClipping.Polygon = [[...outer, outer[0]!].map((p) => [p[0], p[1]] as [number, number]), ...holes.map((h) => [...h, h[0]!].map((p) => [p[0], p[1]] as [number, number]))];
    for (let gx = Math.floor(minX / cell); gx * cell < maxX; gx++) {
      for (let gz = Math.floor(minZ / cell); gz * cell < maxZ; gz++) {
        const x0 = gx * cell;
        const z0 = gz * cell;
        let result: polygonClipping.MultiPolygon;
        try {
          result = polygonClipping.intersection(subject, [[[x0, z0], [x0 + cell, z0], [x0 + cell, z0 + cell], [x0, z0 + cell], [x0, z0]]]);
        } catch {
          continue;
        }
        for (const [o, ...hs] of result) {
          if (!o || o.length < 4) continue;
          const ring: Pt[] = o.slice(0, -1).map((p) => [p[0], p[1]]);
          const hole: Pt[][] = hs.map((h) => h.slice(0, -1).map((p) => [p[0], p[1]] as Pt));
          this.polygonWith(a, ring, hole, (x, z) => terrain(x, z) + y, c);
        }
      }
    }
  }

  private polygonWith(a: Acc, outer: Pt[], holes: Pt[][], heightAt: HeightFn, c: RGB): void {
    const flat: number[] = [];
    const holeIdx: number[] = [];
    for (const p of outer) flat.push(p[0], p[1]);
    for (const h of holes) {
      holeIdx.push(flat.length / 2);
      for (const p of h) flat.push(p[0], p[1]);
    }
    const tris = earcut(flat, holeIdx.length ? holeIdx : undefined, 2);
    const base = a.pos.length / 3;
    for (let i = 0; i < flat.length; i += 2) this.vertex(a, flat[i]!, heightAt(flat[i]!, flat[i + 1]!), flat[i + 1]!, c);
    for (let t = 0; t < tris.length; t += 3) {
      const i0 = tris[t]!;
      const i1 = tris[t + 1]!;
      const i2 = tris[t + 2]!;
      const ax = flat[i0 * 2]!;
      const az = flat[i0 * 2 + 1]!;
      const ny = (flat[i1 * 2 + 1]! - az) * (flat[i2 * 2]! - ax) - (flat[i1 * 2]! - ax) * (flat[i2 * 2 + 1]! - az);
      if (ny >= 0) a.idx.push(base + i0, base + i1, base + i2);
      else a.idx.push(base + i0, base + i2, base + i1);
    }
  }

  /** Chunks ready to write: centre in metres plus encoded geometry. Empty meshes are dropped. */
  finish(): Array<{ cx: number; cz: number; x: number; z: number; data: ChunkData }> {
    const keys = [...this.chunks.keys()].sort();
    const out: Array<{ cx: number; cz: number; x: number; z: number; data: ChunkData }> = [];
    for (const k of keys) {
      const c = this.chunks.get(k)!;
      const x = (c.cx + 0.5) * CHUNK;
      const z = (c.cz + 0.5) * CHUNK;
      const meshes: ChunkMesh[] = [];
      for (const kind of ['facade', 'roof', 'ground', 'water'] as const) {
        const a = c[kind];
        if (a.idx.length === 0) continue;
        const positions = new Float32Array(a.pos.length);
        for (let i = 0; i < a.pos.length; i += 3) {
          positions[i] = a.pos[i]! - x;
          positions[i + 1] = a.pos[i + 1]!;
          positions[i + 2] = a.pos[i + 2]! - z;
        }
        meshes.push({
          kind,
          positions,
          uvs: kind === 'facade' ? Float32Array.from(a.uv) : null,
          colors: Uint8Array.from(a.col),
          indices: Uint32Array.from(a.idx),
        });
      }
      if (c.walls.length || c.decks.length) {
        const walls = new Float32Array(c.walls.length);
        for (let i = 0; i < walls.length; i += 2) {
          walls[i] = c.walls[i]! - x;
          walls[i + 1] = c.walls[i + 1]! - z;
        }
        const decks = new Float32Array(c.decks.length);
        for (let i = 0; i < decks.length; i += DECK_STRIDE) {
          decks[i] = c.decks[i]! - x;
          decks[i + 1] = c.decks[i + 1]! - z;
          decks[i + 2] = c.decks[i + 2]! - x;
          decks[i + 3] = c.decks[i + 3]! - z;
          decks[i + 4] = c.decks[i + 4]!;
          decks[i + 5] = c.decks[i + 5]!;
          decks[i + 6] = c.decks[i + 6]!;
        }
        out.push({ cx: c.cx, cz: c.cz, x, z, data: { meshes, collision: { walls, decks } } });
      } else if (meshes.length) out.push({ cx: c.cx, cz: c.cz, x, z, data: { meshes } });
    }
    return out;
  }
}

export const encodeChunks = (chunks: ReturnType<WorldBuilder['finish']>): Array<{ cx: number; cz: number; x: number; z: number; bytes: Uint8Array }> =>
  chunks.map((c) => ({ cx: c.cx, cz: c.cz, x: c.x, z: c.z, bytes: encodeChunk(c.data) }));
