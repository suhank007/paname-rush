/**
 * Bundles a city map's chunk files into packs, for a host that caps the number of files in a build (CrazyGames: 1,500).
 *
 * The map is a grid of 160 m chunks, one file each (about 1,500 for Paris). A pack holds the chunk files of one square of that grid, one
 * after the other, and the manifest then gives each chunk its pack, its offset and its length (see `PackCache` in the game). Each chunk
 * stays gzipped on its own inside the pack, exactly as the release ships it, so the game reads and unzips a chunk the way it always did.
 *
 * Each pack starts with a short label. Without it a pack would start with the gzip signature (1f 8b), and a host that looks at the first
 * bytes of an upload to decide it is gzip (the CrazyGames upload page does, then unzips it in the browser to measure it) would try to read
 * the whole file as ONE gzip stream, which it is not: Chrome stops with "Junk found after end of compressed data" and the upload fails.
 * The manifest's offsets count from the start of the file, label included, so the game reads packs exactly as before.
 */
import { gzipSync } from 'node:zlib';

/** The label at the start of every pack: 8 bytes, not a gzip (1f 8b) or Brotli (ce b2) signature. */
export const PACK_LABEL = Buffer.from('PNPACK01', 'latin1');

export interface ManifestChunk {
  x: number;
  z: number;
  file: string;
  bytes: number;
  off?: number;
  len?: number;
}

export interface Pack {
  /** Path inside the build, e.g. `packs/t_-2_3.bin`, relative to the manifest. */
  file: string;
  data: Buffer;
}

export interface PackResult {
  packs: Pack[];
  /** The manifest's chunks, in their original order, now pointing into the packs. */
  chunks: ManifestChunk[];
}

const isGzip = (b: Buffer): boolean => b.length >= 2 && b[0] === 0x1f && b[1] === 0x8b;

/**
 * @param chunks   the manifest's chunk list
 * @param chunkSize the chunk's side in metres (the manifest's `chunkSize`)
 * @param tile     how many chunks wide and tall one pack is
 * @param read     the bytes of a chunk file, by the `file` the manifest names
 */
export function packChunks(chunks: readonly ManifestChunk[], chunkSize: number, tile: number, read: (file: string) => Buffer): PackResult {
  if (!Number.isInteger(tile) || tile < 1) throw new Error(`tile must be a whole number of chunks, got ${tile}`);
  const cell = (c: ManifestChunk): { ix: number; iz: number } => ({ ix: Math.floor(c.x / chunkSize), iz: Math.floor(c.z / chunkSize) });

  const groups = new Map<string, ManifestChunk[]>();
  for (const c of chunks) {
    if (c.off !== undefined || c.len !== undefined) throw new Error(`${c.file} is already in a pack`);
    const { ix, iz } = cell(c);
    const key = `t_${Math.floor(ix / tile)}_${Math.floor(iz / tile)}`;
    const g = groups.get(key);
    if (g) g.push(c);
    else groups.set(key, [c]);
  }

  const placed = new Map<ManifestChunk, ManifestChunk>();
  const packs: Pack[] = [];
  for (const key of [...groups.keys()].sort()) {
    const members = groups.get(key)!.sort((a, b) => cell(a).iz - cell(b).iz || cell(a).ix - cell(b).ix);
    const file = `packs/${key}.bin`;
    const parts: Buffer[] = [PACK_LABEL];
    let off = PACK_LABEL.length;
    for (const c of members) {
      const raw = read(c.file);
      const gz = isGzip(raw) ? raw : gzipSync(raw, { level: 9 });
      placed.set(c, { ...c, file, off, len: gz.length });
      parts.push(gz);
      off += gz.length;
    }
    packs.push({ file, data: Buffer.concat(parts) });
  }
  return { packs, chunks: chunks.map((c) => placed.get(c)!) };
}
