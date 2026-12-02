/**
 * Validates a tuk-tuk .glb against docs/ASSET_SPEC.md and prints exactly what is wrong.
 * Run: npm run assets:check [-- path/to/tuktuk.glb]
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const candidates = [process.argv[2], join(root, 'assets/incoming/blender/tuktuk.glb'), join(root, 'assets/generated/tuktuk/tuktuk.glb')].filter(
  (p): p is string => typeof p === 'string',
);
const file = candidates.find((p) => existsSync(p));
if (!file) {
  console.error('No tuktuk.glb found. Pass a path or drop one in assets/incoming/blender/.');
  process.exit(2);
}

interface Gltf {
  asset?: { version?: string };
  extensionsUsed?: string[];
  extensionsRequired?: string[];
  scene?: number;
  scenes?: Array<{ nodes?: number[] }>;
  nodes: Array<{ name?: string; children?: number[]; mesh?: number; translation?: number[]; scale?: number[]; rotation?: number[] }>;
  meshes?: Array<{ name?: string; primitives: Array<{ indices?: number; attributes: Record<string, number>; material?: number }> }>;
  accessors?: Array<{ count: number; min?: number[]; max?: number[] }>;
  materials?: Array<{ name?: string }>;
  images?: Array<{ bufferView?: number; mimeType?: string }>;
  bufferViews?: Array<{ buffer: number; byteOffset?: number; byteLength: number }>;
  animations?: unknown[];
  cameras?: unknown[];
  extensions?: Record<string, unknown>;
}

const buf = readFileSync(file);
if (buf.readUInt32LE(0) !== 0x46546c67) {
  console.error('Not a binary glTF (.glb) file.');
  process.exit(2);
}
const jsonLen = buf.readUInt32LE(12);
const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8')) as Gltf;
const binStart = 20 + jsonLen + 8;

const errors: string[] = [];
const warnings: string[] = [];
const names = gltf.nodes.map((n) => n.name ?? '');

for (const req of ['tuktuk', 'body', 'steer_pivot', 'wheel_front', 'wheel_rear_L', 'wheel_rear_R']) {
  if (!names.includes(req)) errors.push(`missing node "${req}"`);
}
const parentOf = new Map<number, number>();
gltf.nodes.forEach((n, i) => n.children?.forEach((c) => parentOf.set(c, i)));
const idxOf = (name: string): number => names.indexOf(name);
if (idxOf('wheel_front') >= 0 && parentOf.get(idxOf('wheel_front')) !== idxOf('steer_pivot')) {
  errors.push('wheel_front must be a child of steer_pivot');
}
for (const n of ['body', 'steer_pivot', 'wheel_rear_L', 'wheel_rear_R']) {
  if (idxOf(n) >= 0 && parentOf.get(idxOf(n)) !== idxOf('tuktuk')) warnings.push(`${n} should be a direct child of tuktuk`);
}

// triangles
let tris = 0;
for (const m of gltf.meshes ?? []) {
  for (const p of m.primitives) {
    if (p.indices !== undefined) tris += (gltf.accessors?.[p.indices]?.count ?? 0) / 3;
  }
}
if (tris > 15000) errors.push(`${Math.round(tris)} triangles exceeds the 15,000 limit`);
else if (tris > 10000) warnings.push(`${Math.round(tris)} triangles is above the 10,000 target`);

// extensions / contents
if (!gltf.extensionsUsed?.includes('KHR_draco_mesh_compression')) errors.push('Draco compression is not enabled');
if ((gltf.animations?.length ?? 0) > 0) errors.push('animations must not be exported');
if ((gltf.cameras?.length ?? 0) > 0) errors.push('cameras must not be exported');
if (gltf.extensions && 'KHR_lights_punctual' in gltf.extensions) errors.push('lights must not be exported');

// materials
const matNames = (gltf.materials ?? []).map((m) => m.name ?? '');
if (matNames.length > 7) errors.push(`${matNames.length} materials (limit 7)`);
for (const m of matNames) if (!/^mat_[a-z_]+$/.test(m)) warnings.push(`material "${m}" does not follow the mat_* naming`);

// single atlas, power of two
const images = gltf.images ?? [];
if (images.length !== 1) errors.push(`${images.length} images; the spec requires exactly one atlas`);
for (const img of images) {
  if (img.bufferView === undefined) continue;
  const bv = gltf.bufferViews?.[img.bufferView];
  if (!bv) continue;
  const start = binStart + (bv.byteOffset ?? 0);
  const data = buf.subarray(start, start + bv.byteLength);
  if (data.readUInt32BE(0) === 0x89504e47) {
    const w = data.readUInt32BE(16);
    const h = data.readUInt32BE(20);
    const pow2 = (n: number): boolean => n > 0 && (n & (n - 1)) === 0;
    if (!pow2(w) || !pow2(h)) errors.push(`atlas is ${w}x${h}, not power-of-two`);
    if (w > 2048 || h > 2048) errors.push(`atlas ${w}x${h} exceeds 2048`);
    console.log(`atlas: ${w}x${h} PNG`);
  }
}

// world-space size (translation-only hierarchies; the spec forbids rotated/scaled mesh nodes)
const bounds = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
function walk(i: number, ox: number, oy: number, oz: number): void {
  const n = gltf.nodes[i]!;
  const t = n.translation ?? [0, 0, 0];
  const x = ox + t[0]!;
  const y = oy + t[1]!;
  const z = oz + t[2]!;
  if (n.mesh !== undefined) {
    for (const p of gltf.meshes![n.mesh]!.primitives) {
      const acc = gltf.accessors?.[p.attributes['POSITION'] ?? -1];
      if (!acc?.min || !acc.max) continue;
      for (let k = 0; k < 3; k++) {
        const off = [x, y, z][k]!;
        bounds.min[k] = Math.min(bounds.min[k]!, acc.min[k]! + off);
        bounds.max[k] = Math.max(bounds.max[k]!, acc.max[k]! + off);
      }
    }
  }
  n.children?.forEach((c) => walk(c, x, y, z));
}
const rootIdx = idxOf('tuktuk');
if (rootIdx >= 0) walk(rootIdx, 0, 0, 0);
const size = bounds.max.map((m, k) => m - bounds.min[k]!);
const [sx, sy, sz] = size as [number, number, number];
console.log(`size (x width, y height, z length): ${sx.toFixed(2)} x ${sy.toFixed(2)} x ${sz.toFixed(2)} m`);
if (Number.isFinite(sx)) {
  if (sz < sx || sz < sy) errors.push('length must run along Z (front = +Z) and be the longest dimension; check orientation / +Y Up export');
  if (sz < 2.4 || sz > 3.3) warnings.push(`length ${sz.toFixed(2)} m is outside the 2.8 m ±15% guideline`);
  if (sx < 1.2 || sx > 1.7) warnings.push(`width ${sx.toFixed(2)} m is outside the 1.4 m guideline`);
  if (sy < 1.5 || sy > 2.05) warnings.push(`height ${sy.toFixed(2)} m is outside the 1.75 m guideline`);
  if (bounds.min[1]! < -0.05) warnings.push('geometry sits below the ground plane (origin should be at ground level)');
}

console.log(`file: ${file.replace(root + '/', '')} (${(buf.length / 1024).toFixed(0)} KB)`);
console.log(`triangles: ${Math.round(tris)} · nodes: ${names.length} · materials: ${matNames.join(', ')}`);
for (const w of warnings) console.warn(`WARN  ${w}`);
for (const e of errors) console.error(`FAIL  ${e}`);
if (errors.length) process.exit(1);
console.log('OK    tuktuk.glb matches docs/ASSET_SPEC.md');
