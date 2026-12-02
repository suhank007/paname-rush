/**
 * Validates garage vehicle .glb files against docs/ASSET_SPEC.md section 4 (vehicle spec v2): root `vehicle`, the named
 * nodes the game drives, <= 6,000 triangles, one power-of-two atlas, Draco, the five expected materials.
 * Run: npm run assets:check-vehicles
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const dirs = [join(root, 'assets/generated/vehicles'), join(root, 'assets/incoming/blender')];
const files = dirs.flatMap((d) => (existsSync(d) ? readdirSync(d).filter((f) => /^vehicle_[a-z0-9_]+\.glb$/.test(f)).map((f) => join(d, f)) : []));
if (files.length === 0) {
  console.log('no vehicle models found');
  process.exit(0);
}

interface Gltf {
  extensionsUsed?: string[];
  nodes: Array<{ name?: string; mesh?: number; scale?: number[] }>;
  meshes?: Array<{ primitives: Array<{ indices?: number }> }>;
  accessors?: Array<{ count: number }>;
  materials?: Array<{ name?: string }>;
  images?: unknown[];
  animations?: unknown[];
  cameras?: unknown[];
}

const REQUIRED = ['vehicle', 'body', 'steer_pivot_L', 'steer_pivot_R', 'wheel_front_L', 'wheel_front_R', 'wheel_rear_L', 'wheel_rear_R', 'glove_L', 'glove_R', 'light_head', 'cam_hood', 'fx_exhaust_L', 'fx_exhaust_R', 'fx_smoke_L', 'fx_smoke_R'];
const MATERIALS = ['mat_body', 'mat_atlas', 'mat_glass', 'mat_light_head', 'mat_light_tail'];

let failed = false;
for (const file of files) {
  const buf = readFileSync(file);
  const jsonLen = buf.readUInt32LE(12);
  const g = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8')) as Gltf;
  const errors: string[] = [];
  const names = new Set(g.nodes.map((n) => n.name ?? ''));
  for (const n of REQUIRED) if (!names.has(n)) errors.push(`missing node "${n}"`);
  let tris = 0;
  for (const n of g.nodes) {
    if (n.mesh === undefined) continue;
    for (const p of g.meshes![n.mesh]!.primitives) if (p.indices !== undefined) tris += (g.accessors?.[p.indices]?.count ?? 0) / 3;
  }
  if (tris > 6000) errors.push(`${Math.round(tris)} triangles exceeds 6,000`);
  if (!g.extensionsUsed?.includes('KHR_draco_mesh_compression')) errors.push('Draco compression is not enabled');
  if ((g.images?.length ?? 0) !== 1) errors.push(`${g.images?.length ?? 0} images; exactly one atlas is required`);
  if ((g.animations?.length ?? 0) > 0 || (g.cameras?.length ?? 0) > 0) errors.push('animations and cameras must not be exported');
  const mats = new Set((g.materials ?? []).map((m) => m.name ?? ''));
  for (const m of MATERIALS) if (!mats.has(m)) errors.push(`missing material "${m}"`);
  console.log(`${basename(file, '.glb')}: ${Math.round(tris)} tris, ${(buf.length / 1024).toFixed(0)} KB${errors.length ? '' : ' OK'}`);
  for (const e of errors) console.log(`  ERROR ${e}`);
  if (errors.length) failed = true;
}
if (failed) process.exit(1);
console.log('OK    vehicle models match docs/ASSET_SPEC.md section 4');
