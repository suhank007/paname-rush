import { gunzipSync, gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { PACK_LABEL, packChunks, type ManifestChunk } from './pack-chunks';

const SIZE = 160;
/** A chunk at grid cell (ix, iz): the manifest gives its x and z as the cell's centre in metres (cell -10 is at x = -1520). */
const chunk = (ix: number, iz: number): ManifestChunk => ({ x: (ix + 0.5) * SIZE, z: (iz + 0.5) * SIZE, file: `chunks/c_${ix}_${iz}.bin`, bytes: 1000 });
const body = (c: ManifestChunk): Buffer => Buffer.from(`chunk ${c.file} `.repeat(20));

describe('packChunks', () => {
  const chunks = [chunk(0, 0), chunk(1, 0), chunk(2, 0), chunk(3, 1), chunk(-1, -1), chunk(-4, -4), chunk(7, 7)];
  const files = new Map(chunks.map((c) => [c.file, body(c)]));
  const read = (f: string): Buffer => files.get(f)!;

  it('puts the chunks of one square of the map in one pack, and keeps every chunk', () => {
    const { packs, chunks: out } = packChunks(chunks, SIZE, 4, read);
    expect(out).toHaveLength(chunks.length);
    // (0,0) (1,0) (2,0) (3,1) share the square 0..3; (-1,-1) and (-4,-4) share -4..-1; (7,7) is alone in 4..7
    expect(packs.map((p) => p.file)).toEqual(['packs/t_-1_-1.bin', 'packs/t_0_0.bin', 'packs/t_1_1.bin']);
    expect(new Set(out.map((c) => c.file)).size).toBe(3);
  });

  it('gives each chunk a pack, an offset and a length that read back exactly what the chunk file held', () => {
    const { packs, chunks: out } = packChunks(chunks, SIZE, 4, read);
    for (const c of out) {
      const pack = packs.find((p) => p.file === c.file)!;
      const slice = pack.data.subarray(c.off!, c.off! + c.len!);
      const original = chunks[out.indexOf(c)]!;
      expect(gunzipSync(slice).equals(body(original))).toBe(true);
    }
  });

  it('keeps the order of the manifest, and the chunk position and size', () => {
    const { chunks: out } = packChunks(chunks, SIZE, 4, read);
    expect(out.map((c) => [c.x, c.z, c.bytes])).toEqual(chunks.map((c) => [c.x, c.z, c.bytes]));
  });

  it('leaves a chunk that is already gzipped as it is, and gzips one that is not', () => {
    const plain = chunk(0, 0);
    const zipped = chunk(1, 0);
    const zippedBytes = gzipSync(Buffer.from('already gzipped'));
    const { packs, chunks: out } = packChunks([plain, zipped], SIZE, 4, (f) => (f === zipped.file ? zippedBytes : Buffer.from('plain bytes')));
    const pack = packs[0]!;
    expect(pack.data.subarray(out[1]!.off!, out[1]!.off! + out[1]!.len!).equals(zippedBytes)).toBe(true);
    expect(gunzipSync(pack.data.subarray(out[0]!.off!, out[0]!.off! + out[0]!.len!)).toString()).toBe('plain bytes');
  });

  it('makes no two chunks overlap in a pack, and no pack is left over', () => {
    const { packs, chunks: out } = packChunks(chunks, SIZE, 2, read);
    for (const p of packs) {
      const mine = out.filter((c) => c.file === p.file).sort((a, b) => a.off! - b.off!);
      let end = PACK_LABEL.length; // the chunks start right after the label
      for (const c of mine) {
        expect(c.off).toBe(end);
        end += c.len!;
      }
      expect(end).toBe(p.data.length);
    }
  });

  it('starts every pack with a label, so no pack looks like one gzip (or Brotli) stream to a host that sniffs the first bytes', () => {
    const { packs } = packChunks(chunks, SIZE, 2, read);
    for (const p of packs) {
      expect(p.data.subarray(0, PACK_LABEL.length).equals(PACK_LABEL)).toBe(true);
      expect([p.data[0], p.data[1]]).not.toEqual([0x1f, 0x8b]);
      expect([p.data[0], p.data[1]]).not.toEqual([0xce, 0xb2]);
    }
    // a chunk can start with the gzip signature, as they all do: it is the pack that must not
    expect(gzipSync(Buffer.from('x'))[0]).toBe(0x1f);
  });

  it('refuses a chunk that is already in a pack, and a tile size that is not a whole number', () => {
    expect(() => packChunks([{ ...chunk(0, 0), off: 0, len: 5 }], SIZE, 4, read)).toThrow('already in a pack');
    expect(() => packChunks(chunks, SIZE, 0, read)).toThrow('whole number');
    expect(() => packChunks(chunks, SIZE, 2.5, read)).toThrow('whole number');
  });
});
