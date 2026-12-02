/**
 * Validates hero landmark .glb files (assets/incoming/blender and assets/generated/landmarks) against docs/ASSET_SPEC.md §3:
 * root `lm_<id>`, a `collider` child, ≤ 30,000 triangles, exactly one power-of-two atlas ≤ 2048, Draco, no animations/cameras/lights.
 * Run: npm run assets:check-landmarks
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const dirs = [join(root, 'assets/generated/landmarks'), join(root, 'assets/incoming/blender')];
const files = dirs.flatMap((d) => (existsSync(d) ? readdirSync(d).filter((f) => /^lm_[a-z0-9_]+\.glb$/.test(f) && !f.includes('_lod')).map((f) => join(d, f)) : []));
if (files.length === 0) {
  console.log('no landmark models found');
  process.exit(0);
}

interface Gltf {
  extensionsUsed?: string[];
  nodes: Array<{ name?: string; children?: number[]; mesh?: number; translation?: number[] }>;
  meshes?: Array<{ primitives: Array<{ indices?: number; attributes: Record<string, number> }> }>;
  accessors?: Array<{ count: number; min?: number[]; max?: number[] }>;
  materials?: Array<{ name?: string }>;
  images?: Array<{ bufferView?: number }>;
  bufferViews?: Array<{ byteOffset?: number; byteLength: number }>;
  animations?: unknown[];
  cameras?: unknown[];
  extensions?: Record<string, unknown>;
}

let failed = false;
for (const file of files) {
  const id = basename(file, '.glb');
  const buf = readFileSync(file);
  const jsonLen = buf.readUInt32LE(12);
  const g = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8')) as Gltf;
  const binStart = 20 + jsonLen + 8;
  const errors: string[] = [];
  const warnings: string[] = [];
  const names = g.nodes.map((n) => n.name ?? '');
  if (!names.includes(id)) errors.push(`missing root node "${id}"`);
  if (!names.includes('collider')) errors.push('missing "collider" node');
  let tris = 0;
  g.nodes.forEach((n) => {
    if (n.mesh === undefined || n.name === 'collider') return;
    for (const p of g.meshes![n.mesh]!.primitives) if (p.indices !== undefined) tris += (g.accessors?.[p.indices]?.count ?? 0) / 3;
  });
  if (tris > 30000) errors.push(`${Math.round(tris)} triangles exceeds 30,000`);
  if (!g.extensionsUsed?.includes('KHR_draco_mesh_compression')) errors.push('Draco compression is not enabled');
  if ((g.animations?.length ?? 0) > 0) errors.push('animations must not be exported');
  if ((g.cameras?.length ?? 0) > 0) errors.push('cameras must not be exported');
  if (g.extensions && 'KHR_lights_punctual' in g.extensions) errors.push('lights must not be exported');
  const imgs = g.images ?? [];
  if (imgs.length !== 1) errors.push(`${imgs.length} images; exactly one atlas is required`);
  for (const img of imgs) {
    const bv = img.bufferView === undefined ? undefined : g.bufferViews?.[img.bufferView];
    if (!bv) continue;
    const d = buf.subarray(binStart + (bv.byteOffset ?? 0), binStart + (bv.byteOffset ?? 0) + bv.byteLength);
    if (d.readUInt32BE(0) === 0x89504e47) {
      const w = d.readUInt32BE(16);
      const h = d.readUInt32BE(20);
      const p2 = (n: number): boolean => n > 0 && (n & (n - 1)) === 0;
      if (!p2(w) || !p2(h) || w > 2048) errors.push(`atlas ${w}x${h} must be power-of-two and ≤ 2048`);
    }
  }
  for (const m of g.materials ?? []) if (!/^mat_[a-z_]+$/.test(m.name ?? '')) warnings.push(`material "${m.name}" should be named mat_*`);
  // size of the non-collider geometry (translation-only hierarchy)
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  const walk = (i: number, ox: number, oy: number, oz: number): void => {
    const n = g.nodes[i]!;
    const t = n.translation ?? [0, 0, 0];
    const x = ox + t[0]!;
    const y = oy + t[1]!;
    const z = oz + t[2]!;
    if (n.mesh !== undefined && n.name !== 'collider') {
      for (const p of g.meshes![n.mesh]!.primitives) {
        const a = g.accessors?.[p.attributes['POSITION'] ?? -1];
        if (!a?.min || !a.max) continue;
        [x, y, z].forEach((o, k) => {
          min[k] = Math.min(min[k]!, a.min![k]! + o);
          max[k] = Math.max(max[k]!, a.max![k]! + o);
        });
      }
    }
    n.children?.forEach((c) => walk(c, x, y, z));
  };
  const r = names.indexOf(id);
  if (r >= 0) walk(r, 0, 0, 0);
  const size = max.map((m, k) => m - min[k]!).map((v) => v.toFixed(1));
  if (min[1]! < -0.05) warnings.push('geometry sits below the ground plane');
  console.log(`${id}: ${Math.round(tris)} tris, ${size[0]} x ${size[1]} x ${size[2]} m (x, height, depth), ${(buf.length / 1024).toFixed(0)} KB`);
  for (const w of warnings) console.warn(`  WARN  ${w}`);
  for (const e of errors) console.error(`  FAIL  ${e}`);
  if (errors.length) failed = true;
}
if (failed) process.exit(1);
console.log('OK    landmark models match docs/ASSET_SPEC.md');
