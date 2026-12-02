/** Minimal GLB reader for the asset checks: JSON chunk, binary chunk and plain (non-Draco, non-sparse) accessors. */
import { readFileSync } from 'node:fs';

export interface GltfJson {
  extensionsUsed?: string[];
  nodes?: Array<{ name?: string; mesh?: number }>;
  meshes?: Array<{ name?: string; primitives: Array<{ attributes: Record<string, number>; indices?: number; material?: number }> }>;
  accessors?: Array<{ bufferView?: number; byteOffset?: number; componentType: number; normalized?: boolean; count: number; type: string; min?: number[]; max?: number[] }>;
  bufferViews?: Array<{ byteOffset?: number; byteLength: number; byteStride?: number }>;
  materials?: Array<{ name?: string }>;
  images?: unknown[];
  animations?: unknown[];
}

export interface Glb {
  json: GltfJson;
  bin: Buffer;
  bytes: number;
}

export function readGlb(path: string): Glb {
  const buf = readFileSync(path);
  if (buf.toString('ascii', 0, 4) !== 'glTF') throw new Error(`${path}: not a GLB file`);
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8')) as GltfJson;
  const binStart = 20 + jsonLen;
  const bin = binStart + 8 <= buf.length ? buf.subarray(binStart + 8, binStart + 8 + buf.readUInt32LE(binStart)) : Buffer.alloc(0);
  return { json, bin, bytes: buf.length };
}

const COMPONENTS: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

/** Decodes an accessor to floats (normalised integers are mapped to 0..1 / -1..1). */
export function readAccessor(g: Glb, index: number): { data: Float64Array; size: number } {
  const acc = g.json.accessors?.[index];
  if (!acc || acc.bufferView === undefined) throw new Error(`accessor ${index} has no buffer view`);
  const view = g.json.bufferViews![acc.bufferView]!;
  const size = COMPONENTS[acc.type];
  if (!size) throw new Error(`unsupported accessor type ${acc.type}`);
  const bytes = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }[acc.componentType];
  if (!bytes) throw new Error(`unsupported component type ${acc.componentType}`);
  const stride = view.byteStride ?? size * bytes;
  const base = (view.byteOffset ?? 0) + (acc.byteOffset ?? 0);
  const out = new Float64Array(acc.count * size);
  for (let i = 0; i < acc.count; i++) {
    for (let k = 0; k < size; k++) {
      const o = base + i * stride + k * bytes;
      let v: number;
      switch (acc.componentType) {
        case 5126: v = g.bin.readFloatLE(o); break;
        case 5125: v = g.bin.readUInt32LE(o); break;
        case 5123: v = g.bin.readUInt16LE(o) / (acc.normalized ? 65535 : 1); break;
        case 5122: v = Math.max(-1, g.bin.readInt16LE(o) / (acc.normalized ? 32767 : 1)); break;
        case 5121: v = g.bin.readUInt8(o) / (acc.normalized ? 255 : 1); break;
        default: v = Math.max(-1, g.bin.readInt8(o) / (acc.normalized ? 127 : 1));
      }
      out[i * size + k] = v;
    }
  }
  return { data: out, size };
}
