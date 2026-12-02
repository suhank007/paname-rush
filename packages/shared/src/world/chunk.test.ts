import { describe, expect, it } from 'vitest';
import { decodeChunk, encodeChunk, WorldManifestSchema, type ChunkData } from './chunk';

const sample = (vertexCount: number): ChunkData => {
  const positions = new Float32Array(vertexCount * 3);
  const colors = new Uint8Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  for (let i = 0; i < vertexCount; i++) {
    positions.set([(i % 97) * 0.37 - 20, (i % 13) * 1.5, (i % 53) * -0.41 + 10], i * 3);
    colors.set([i % 256, (i * 3) % 256, 255 - (i % 256)], i * 3);
    uvs.set([(i % 40) * 0.5, (i % 7) * 0.25], i * 2);
  }
  const indices = new Uint32Array(Math.floor(vertexCount / 3) * 3).map((_, i) => i % vertexCount);
  return {
    meshes: [
      { kind: 'facade', positions, uvs, colors, indices },
      { kind: 'ground', positions: positions.slice(0, 12), uvs: null, colors: colors.slice(0, 12), indices: new Uint32Array([0, 1, 2, 0, 2, 3]) },
    ],
  };
};

describe('chunk codec: water', () => {
  it('keeps the water kind through a round trip', () => {
    const positions = new Float32Array([0, 0.1, 0, 10, 0.1, 0, 10, 0.1, 10]);
    const src: ChunkData = { meshes: [{ kind: 'water', positions, uvs: null, colors: new Uint8Array(9), indices: new Uint32Array([0, 2, 1]) }] };
    const back = decodeChunk(encodeChunk(src));
    expect(back.meshes[0]!.kind).toBe('water');
    expect(back.meshes[0]!.indices).toEqual(src.meshes[0]!.indices);
  });
});

describe('chunk codec', () => {
  it('round-trips within the quantisation error', () => {
    const src = sample(1000);
    const back = decodeChunk(encodeChunk(src));
    expect(back.meshes).toHaveLength(2);
    const a = src.meshes[0]!;
    const b = back.meshes[0]!;
    expect(b.kind).toBe('facade');
    expect(b.indices).toEqual(a.indices);
    expect(b.colors).toEqual(a.colors);
    for (let i = 0; i < a.positions.length; i++) expect(Math.abs(b.positions[i]! - a.positions[i]!)).toBeLessThanOrEqual(1 / 64 + 1e-6);
    for (let i = 0; i < a.uvs!.length; i++) expect(Math.abs(b.uvs![i]! - a.uvs![i]!)).toBeLessThanOrEqual(1 / 512 + 1e-6);
    expect(back.meshes[1]!.uvs).toBeNull();
  });

  it('uses 32-bit indices only when a mesh has more than 65535 vertices', () => {
    const big = sample(70000);
    const back = decodeChunk(encodeChunk(big));
    expect(back.meshes[0]!.positions.length).toBe(70000 * 3);
    expect(back.meshes[0]!.indices).toEqual(big.meshes[0]!.indices);
  });

  it('is deterministic and rejects garbage', () => {
    const a = encodeChunk(sample(300));
    const b = encodeChunk(sample(300));
    expect(Array.from(a)).toEqual(Array.from(b));
    expect(() => decodeChunk(new Uint8Array(32))).toThrow();
  });

  it('validates a world manifest', () => {
    const ok = WorldManifestSchema.safeParse({ schema: 'paname.world/1', chunkSize: 160, chunks: [], props: {}, attribution: 'x' });
    expect(ok.success).toBe(true);
    expect(WorldManifestSchema.safeParse({ schema: 'nope' }).success).toBe(false);
  });
});
