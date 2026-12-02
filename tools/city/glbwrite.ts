/** A small GLB writer (positions, normals, UVs, vertex colours, indices; embedded images) for the city tiles. */

export interface Prim {
  name: string;
  positions: Float32Array;
  normals: Float32Array;
  uvs?: Float32Array;
  /** Linear RGB 0..1, 3 floats per vertex. */
  colors?: Float32Array;
  indices: Uint32Array;
  /** Index into the images list given to writeGlb, or -1 for a plain colour material. */
  image: number;
  roughness?: number;
  /** Base colour factor (linear). */
  base?: [number, number, number];
  extras?: Record<string, unknown>;
}

export interface GlbImage {
  name: string;
  mime: 'image/jpeg' | 'image/png';
  data: Uint8Array;
}

const pad4 = (n: number): number => (n + 3) & ~3;

export function writeGlb(prims: Prim[], images: GlbImage[], node: { name: string; translation: [number, number, number] }, asset: Record<string, unknown> = {}): Buffer {
  const chunks: Uint8Array[] = [];
  let offset = 0;
  const views: Array<{ buffer: 0; byteOffset: number; byteLength: number; target?: number }> = [];
  const add = (data: Uint8Array, target?: number): number => {
    const start = pad4(offset);
    if (start > offset) chunks.push(new Uint8Array(start - offset));
    chunks.push(data);
    views.push({ buffer: 0, byteOffset: start, byteLength: data.byteLength, ...(target ? { target } : {}) });
    offset = start + data.byteLength;
    return views.length - 1;
  };
  const accessors: unknown[] = [];
  const acc = (view: number, componentType: number, count: number, type: string, extra: Record<string, unknown> = {}): number => {
    accessors.push({ bufferView: view, componentType, count, type, ...extra });
    return accessors.length - 1;
  };
  const f32 = (a: Float32Array): Uint8Array => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  const imageViews = images.map((im) => add(im.data));
  const meshPrims = prims.map((p, mi) => {
    const attrs: Record<string, number> = {};
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < p.positions.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        min[k] = Math.min(min[k]!, p.positions[i + k]!);
        max[k] = Math.max(max[k]!, p.positions[i + k]!);
      }
    }
    attrs['POSITION'] = acc(add(f32(p.positions), 34962), 5126, p.positions.length / 3, 'VEC3', { min, max });
    attrs['NORMAL'] = acc(add(f32(p.normals), 34962), 5126, p.normals.length / 3, 'VEC3');
    if (p.uvs) attrs['TEXCOORD_0'] = acc(add(f32(p.uvs), 34962), 5126, p.uvs.length / 2, 'VEC2');
    if (p.colors) attrs['COLOR_0'] = acc(add(f32(p.colors), 34962), 5126, p.colors.length / 3, 'VEC3');
    const indices = acc(add(f32(new Float32Array(p.indices.buffer, p.indices.byteOffset, p.indices.length)), 34963), 5125, p.indices.length, 'SCALAR');
    return { attributes: attrs, indices, material: mi, mode: 4 };
  });
  const textures = images.map((_, i) => ({ source: i, sampler: 0 }));
  const materials = prims.map((p) => ({
    name: p.name,
    pbrMetallicRoughness: {
      ...(p.image >= 0 ? { baseColorTexture: { index: p.image } } : {}),
      baseColorFactor: [...(p.base ?? [1, 1, 1]), 1],
      metallicFactor: 0,
      roughnessFactor: p.roughness ?? 0.9,
    },
    doubleSided: false,
  }));
  const json = {
    asset: { version: '2.0', generator: 'paname-rush tools/city', ...asset },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: node.name, mesh: 0, translation: node.translation }],
    meshes: [{ name: node.name, primitives: meshPrims.map((mp, i) => ({ ...mp, extras: prims[i]!.extras })) }],
    materials,
    textures,
    images: images.map((im, i) => ({ name: im.name, mimeType: im.mime, bufferView: imageViews[i] })),
    samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }],
    accessors,
    bufferViews: views,
    buffers: [{ byteLength: pad4(offset) }],
  };
  const jsonBytes = Buffer.from(JSON.stringify(json));
  const jsonPad = Buffer.alloc(pad4(jsonBytes.length) - jsonBytes.length, 0x20);
  const bin = Buffer.concat([...chunks.map((c) => Buffer.from(c.buffer, c.byteOffset, c.byteLength)), Buffer.alloc(pad4(offset) - offset)]);
  const total = 12 + 8 + jsonBytes.length + jsonPad.length + 8 + bin.length;
  const header = Buffer.alloc(12);
  header.write('glTF', 0, 'ascii');
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(total, 8);
  const jh = Buffer.alloc(8);
  jh.writeUInt32LE(jsonBytes.length + jsonPad.length, 0);
  jh.write('JSON', 4, 'ascii');
  const bh = Buffer.alloc(8);
  bh.writeUInt32LE(bin.length, 0);
  bh.write('BIN\0', 4, 'binary');
  return Buffer.concat([header, jh, jsonBytes, jsonPad, bh, bin]);
}
