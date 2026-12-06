import { z } from 'zod';
import { TerrainMetaSchema } from './terrain';

/**
 * Compact binary format for baked world geometry (one file per 160 m chunk).
 * Positions are quantised to 1/32 m relative to the chunk centre (range ±1023 m), colours are 8-bit RGB, UVs are
 * 1/256 units. The client never needs the OSM tools: it only reads this format.
 */
export type ChunkMeshKind = 'facade' | 'roof' | 'ground' | 'water';

export interface ChunkMesh {
  kind: ChunkMeshKind;
  /** x,y,z triples in chunk-local metres. */
  positions: Float32Array;
  /** u,v pairs (facade only). */
  uvs: Float32Array | null;
  /** r,g,b triples, 0..255. */
  colors: Uint8Array;
  indices: Uint32Array;
}

/**
 * What a car can hit or drive on in a chunk of a free-roam city (all x/z in chunk-local metres). Building footprints and quay edges are
 * wall segments; a bridge is a deck (a raised strip over the river) with its parapets as walls.
 */
export interface ChunkCollision {
  /** x1, z1, x2, z2 per wall segment. */
  walls: Float32Array;
  /** x1, z1, x2, z2, width, y1, y2 per deck piece (y in metres above the height field's base). */
  decks: Float32Array;
}

export interface ChunkData {
  meshes: ChunkMesh[];
  /** Present on free-roam city chunks (file version 2). */
  collision?: ChunkCollision;
}

export const DECK_STRIDE = 7;

const MAGIC = 0x48434e50; // 'PNCH'
const VERSION = 1;
const VERSION_COLLISION = 2;
export const POS_SCALE = 32;
export const UV_SCALE = 256;
const KINDS: ChunkMeshKind[] = ['facade', 'roof', 'ground', 'water'];

const align4 = (n: number): number => (n + 3) & ~3;
const DECK_WIDTH_SCALE = 16;

export function encodeChunk(chunk: ChunkData): Uint8Array {
  const col = chunk.collision;
  let size = 8;
  if (col) size += 8 + align4((col.walls.length / 4) * 8) + align4((col.decks.length / DECK_STRIDE) * 14);
  for (const m of chunk.meshes) {
    const vc = m.positions.length / 3;
    const wide = vc > 65535;
    size += 16;
    size += align4(vc * 6) + align4(vc * 3);
    if (m.uvs) size += align4(vc * 4);
    size += align4(m.indices.length * (wide ? 4 : 2));
  }
  const buf = new ArrayBuffer(size);
  const dv = new DataView(buf);
  let o = 0;
  dv.setUint32(o, MAGIC, true);
  dv.setUint16(o + 4, col ? VERSION_COLLISION : VERSION, true);
  dv.setUint16(o + 6, chunk.meshes.length, true);
  o += 8;
  for (const m of chunk.meshes) {
    const vc = m.positions.length / 3;
    const wide = vc > 65535;
    dv.setUint8(o, KINDS.indexOf(m.kind));
    dv.setUint8(o + 1, (m.uvs ? 1 : 0) | (wide ? 2 : 0));
    dv.setUint32(o + 4, vc, true);
    dv.setUint32(o + 8, m.indices.length, true);
    o += 16;
    const pos = new Int16Array(buf, o, vc * 3);
    for (let i = 0; i < pos.length; i++) pos[i] = Math.max(-32767, Math.min(32767, Math.round(m.positions[i]! * POS_SCALE)));
    o += align4(vc * 6);
    new Uint8Array(buf, o, vc * 3).set(m.colors);
    o += align4(vc * 3);
    if (m.uvs) {
      const uv = new Uint16Array(buf, o, vc * 2);
      for (let i = 0; i < uv.length; i++) uv[i] = Math.max(0, Math.min(65535, Math.round(m.uvs[i]! * UV_SCALE)));
      o += align4(vc * 4);
    }
    if (wide) new Uint32Array(buf, o, m.indices.length).set(m.indices);
    else new Uint16Array(buf, o, m.indices.length).set(m.indices);
    o += align4(m.indices.length * (wide ? 4 : 2));
  }
  if (col) {
    const nw = col.walls.length / 4;
    const nd = col.decks.length / DECK_STRIDE;
    dv.setUint32(o, nw, true);
    dv.setUint32(o + 4, nd, true);
    o += 8;
    const q = (v: number, scale: number): number => Math.max(-32767, Math.min(32767, Math.round(v * scale)));
    const w = new Int16Array(buf, o, nw * 4);
    for (let i = 0; i < w.length; i++) w[i] = q(col.walls[i]!, POS_SCALE);
    o += align4(nw * 8);
    const d = new Int16Array(buf, o, nd * DECK_STRIDE);
    for (let k = 0; k < nd; k++) {
      for (let j = 0; j < DECK_STRIDE; j++) d[k * DECK_STRIDE + j] = q(col.decks[k * DECK_STRIDE + j]!, j === 4 ? DECK_WIDTH_SCALE : POS_SCALE);
    }
  }
  return new Uint8Array(buf);
}

export function decodeChunk(input: ArrayBuffer | Uint8Array): ChunkData {
  const buf = input instanceof Uint8Array ? input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength) : input;
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== MAGIC) throw new Error('not a Paname chunk file');
  const version = dv.getUint16(4, true);
  if (version !== VERSION && version !== VERSION_COLLISION) throw new Error(`unsupported chunk version ${version}`);
  const count = dv.getUint16(6, true);
  let o = 8;
  const meshes: ChunkMesh[] = [];
  for (let k = 0; k < count; k++) {
    const kind = KINDS[dv.getUint8(o)];
    if (!kind) throw new Error('corrupt chunk: unknown mesh kind');
    const flags = dv.getUint8(o + 1);
    const vc = dv.getUint32(o + 4, true);
    const ic = dv.getUint32(o + 8, true);
    o += 16;
    const posQ = new Int16Array(buf, o, vc * 3);
    const positions = new Float32Array(vc * 3);
    for (let i = 0; i < positions.length; i++) positions[i] = posQ[i]! / POS_SCALE;
    o += align4(vc * 6);
    const colors = new Uint8Array(buf.slice(o, o + vc * 3));
    o += align4(vc * 3);
    let uvs: Float32Array | null = null;
    if (flags & 1) {
      const uvQ = new Uint16Array(buf, o, vc * 2);
      uvs = new Float32Array(vc * 2);
      for (let i = 0; i < uvs.length; i++) uvs[i] = uvQ[i]! / UV_SCALE;
      o += align4(vc * 4);
    }
    const wide = (flags & 2) !== 0;
    const indices = new Uint32Array(ic);
    indices.set(wide ? new Uint32Array(buf, o, ic) : new Uint16Array(buf, o, ic));
    o += align4(ic * (wide ? 4 : 2));
    meshes.push({ kind, positions, uvs, colors, indices });
  }
  if (version !== VERSION_COLLISION) return { meshes };
  const nw = dv.getUint32(o, true);
  const nd = dv.getUint32(o + 4, true);
  o += 8;
  const wq = new Int16Array(buf, o, nw * 4);
  const walls = new Float32Array(nw * 4);
  for (let i = 0; i < walls.length; i++) walls[i] = wq[i]! / POS_SCALE;
  o += align4(nw * 8);
  const dq = new Int16Array(buf, o, nd * DECK_STRIDE);
  const decks = new Float32Array(nd * DECK_STRIDE);
  for (let k = 0; k < nd; k++) for (let j = 0; j < DECK_STRIDE; j++) decks[k * DECK_STRIDE + j] = dq[k * DECK_STRIDE + j]! / (j === 4 ? DECK_WIDTH_SCALE : POS_SCALE);
  return { meshes, collision: { walls, decks } };
}

// ------------------------------------------------------------------------------------------------ manifest

const PropList = z.array(z.tuple([z.number(), z.number(), z.number(), z.number()])); // x, z, scale, rotation

export const WORLD_SCHEMA_ID = 'paname.world/1' as const;

export const WorldManifestSchema = z.object({
  schema: z.literal(WORLD_SCHEMA_ID),
  chunkSize: z.number().positive(),
  chunks: z.array(
    z.object({
      x: z.number(),
      z: z.number(),
      file: z.string(),
      bytes: z.number(),
      /**
       * Only in a build that bundles its chunks (tools/ship/crazygames.ts, for hosts that cap the file count): `file` is then a pack holding
       * several chunks, and this chunk is the `len` bytes that start at `off`. Absent, `file` is the chunk on its own.
       */
      off: z.number().int().nonnegative().optional(),
      len: z.number().int().positive().optional(),
    }),
  ),
  props: z.object({
    tree: PropList.default([]),
    lamp: PropList.default([]),
    morris: PropList.default([]),
    metro: PropList.default([]),
    fountain: PropList.default([]),
  }),
  /** Ground heights (absent = flat district). */
  terrain: TerrainMetaSchema.optional(),
  attribution: z.string(),
});

export type WorldManifest = z.infer<typeof WorldManifestSchema>;
