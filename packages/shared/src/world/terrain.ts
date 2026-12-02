import { z } from 'zod';

/**
 * A regular grid of ground heights (metres above the district's base elevation), sampled with bilinear interpolation.
 * Pure data + maths (no DOM, no three) so the bake tools, the client and a future server all agree on the height of
 * every point. x = east, z = south, like everything else.
 */
export const TerrainMetaSchema = z.object({
  file: z.string(),
  /** World x/z (metres) of the first grid node. */
  x0: z.number(),
  z0: z.number(),
  /** Node spacing in metres. */
  step: z.number().positive(),
  nx: z.number().int().min(2),
  nz: z.number().int().min(2),
  /** Elevation (metres above sea level) that y = 0 stands for. */
  baseM: z.number(),
});
export type TerrainMeta = z.infer<typeof TerrainMetaSchema>;

/** Heights are stored as Int16 in 1/16 m: +-2048 m at 6 cm resolution. */
const Q = 16;

export class HeightField {
  constructor(
    readonly meta: Omit<TerrainMeta, 'file'>,
    readonly heights: Float32Array,
  ) {
    if (heights.length !== meta.nx * meta.nz) throw new Error('HeightField: heights length does not match nx * nz');
  }

  /** A field that is zero everywhere (flat districts and tests). */
  static flat(x0: number, z0: number, step: number, nx: number, nz: number): HeightField {
    return new HeightField({ x0, z0, step, nx, nz, baseM: 0 }, new Float32Array(nx * nz));
  }

  /** Height at a world point, clamped to the grid edge outside it. */
  at(x: number, z: number): number {
    const { x0, z0, step, nx, nz } = this.meta;
    let fx = (x - x0) / step;
    let fz = (z - z0) / step;
    fx = fx < 0 ? 0 : fx > nx - 1 ? nx - 1 : fx;
    fz = fz < 0 ? 0 : fz > nz - 1 ? nz - 1 : fz;
    const ix = Math.min(Math.floor(fx), nx - 2);
    const iz = Math.min(Math.floor(fz), nz - 2);
    const tx = fx - ix;
    const tz = fz - iz;
    const h = this.heights;
    const i = iz * nx + ix;
    const a = h[i]! + (h[i + 1]! - h[i]!) * tx;
    const b = h[i + nx]! + (h[i + nx + 1]! - h[i + nx]!) * tx;
    return a + (b - a) * tz;
  }

  node(ix: number, iz: number): number {
    return this.heights[iz * this.meta.nx + ix]!;
  }

  encode(): Uint8Array {
    const q = new Int16Array(this.heights.length);
    for (let i = 0; i < q.length; i++) q[i] = Math.max(-32768, Math.min(32767, Math.round(this.heights[i]! * Q)));
    return new Uint8Array(q.buffer);
  }

  static decode(meta: Omit<TerrainMeta, 'file'>, bytes: ArrayBuffer): HeightField {
    const q = new Int16Array(bytes);
    const h = new Float32Array(q.length);
    for (let i = 0; i < q.length; i++) h[i] = q[i]! / Q;
    return new HeightField(meta, h);
  }

  /** The value a node takes after an encode/decode round trip (the bake uses this so tools and client agree exactly). */
  static quantise(v: number): number {
    return Math.max(-32768, Math.min(32767, Math.round(v * Q))) / Q;
  }
}
