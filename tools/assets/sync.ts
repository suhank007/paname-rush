/**
 * Copies game assets into apps/game/public. Prefers the user's files in assets/incoming/, falls back to generated placeholders.
 * Run: npm run assets:sync
 */
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, copyFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildTestTrack } from '@paname/shared';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const pub = join(root, 'apps/game/public');

const LIVERIES: Array<{ id: string; name: string; color: string }> = [
  { id: 'default_cobalt', name: 'Starter Cobalt', color: '#2E5AAC' },
  { id: 'haussmann_cream', name: 'Haussmann Cream', color: '#E9DFC6' },
  { id: 'metro_green', name: 'Métro Green', color: '#1E6B48' },
  { id: 'eiffel_bronze', name: 'Eiffel Bronze', color: '#7E5232' },
  { id: 'night_neon', name: 'Night Neon', color: '#14122B' },
  { id: 'tricolore', name: 'Tricolore', color: '#F4F4F4' },
  { id: 'seine_blue', name: 'Seine Blue', color: '#3E86C7' },
  { id: 'zinc_roof', name: 'Zinc Roof', color: '#7C8A97' },
  { id: 'pigalle_red', name: 'Pigalle Red', color: '#B3202A' },
];

function ensure(dir: string): void {
  mkdirSync(dir, { recursive: true });
}

function firstExisting(paths: string[]): string | null {
  return paths.find((p) => existsSync(p)) ?? null;
}

// --- model ---
ensure(join(pub, 'models'));
const model = firstExisting([join(root, 'assets/incoming/blender/tuktuk.glb'), join(root, 'assets/generated/tuktuk/tuktuk.glb')]);
if (model) {
  copyFileSync(model, join(pub, 'models/tuktuk.glb'));
  console.log(`model: ${model.replace(root + '/', '')}`);
} else {
  console.warn('model: none found, the game will use the code-built placeholder (run npm run assets:blender)');
}

// --- liveries ---
ensure(join(pub, 'liveries'));
const index: Array<{ id: string; name: string; file: string; color: string }> = [];
for (const l of LIVERIES) {
  const incoming = ['png', 'webp', 'jpg'].map((ext) => join(root, `assets/incoming/higgsfield/liveries/${l.id}.${ext}`));
  const src = firstExisting([...incoming, join(root, `assets/placeholder/liveries/${l.id}.png`)]);
  if (!src) continue;
  const ext = src.slice(src.lastIndexOf('.'));
  copyFileSync(src, join(pub, `liveries/${l.id}${ext}`));
  index.push({ ...l, file: `liveries/${l.id}${ext}` });
}
writeFileSync(join(pub, 'liveries/index.json'), JSON.stringify(index, null, 2));
console.log(`liveries: ${index.length} (${index.filter((i) => !i.file.endsWith('.png')).length} from assets/incoming)`);

// --- facade kit atlas (built from the generated reference sheets by `npm run assets:facade-kit`; the game falls back to a code-drawn atlas without it) ---
const kitDir = join(root, 'assets/generated/facade_kit');
rmSync(join(pub, 'textures'), { recursive: true, force: true }); // nothing stale ships (an old PNG atlas was 2 MB)
if (existsSync(join(kitDir, 'facade_kit.webp')) && existsSync(join(kitDir, 'facade_kit_emissive.webp'))) {
  ensure(join(pub, 'textures'));
  copyFileSync(join(kitDir, 'facade_kit.webp'), join(pub, 'textures/facade_kit.webp'));
  copyFileSync(join(kitDir, 'facade_kit_emissive.webp'), join(pub, 'textures/facade_kit_emissive.webp'));
  console.log('facade kit: assets/generated/facade_kit (WebP)');
} else {
  console.warn('facade kit: none found, the game will use the code-drawn atlas (run npm run assets:facade-kit)');
}

// --- street props (Blender models built by tools/blender/build_props.py; the game falls back to code-built shapes without them) ---
ensure(join(pub, 'models/props'));
let propCount = 0;
for (const id of ['morris', 'fountain', 'metro', 'lamp', 'tree', 'kiosk']) {
  const src = firstExisting([join(root, `assets/incoming/blender/prop_${id}.glb`), join(root, `assets/generated/props/prop_${id}.glb`)]);
  if (src) {
    copyFileSync(src, join(pub, `models/props/prop_${id}.glb`));
    propCount++;
  }
}
console.log(`props: ${propCount} of 6${propCount < 6 ? ' (run npm run assets:blender-props for the rest)' : ''}`);

// --- pedestrians (Blender models built by tools/blender/build_peds.py; the game falls back to a code-built figure without them) ---
ensure(join(pub, 'models/peds'));
let pedCount = 0;
for (const id of ['businessman', 'grandma', 'tourist', 'jogger', 'student', 'artist', 'waiter', 'child']) {
  const src = firstExisting([join(root, `assets/incoming/blender/ped_${id}.glb`), join(root, `assets/generated/peds/ped_${id}.glb`)]);
  if (src) {
    copyFileSync(src, join(pub, `models/peds/ped_${id}.glb`));
    pedCount++;
  }
}
console.log(`pedestrians: ${pedCount} of 8${pedCount < 8 ? ' (run npm run assets:blender-peds for the rest)' : ''}`);

// --- Draco decoder (served locally, no CDN) ---
const dracoSrc = join(root, 'node_modules/three/examples/jsm/libs/draco/gltf');
if (existsSync(dracoSrc)) {
  cpSync(dracoSrc, join(pub, 'draco/gltf'), { recursive: true });
  console.log(`draco: ${readdirSync(dracoSrc).length} decoder files`);
} else {
  console.warn('draco: three decoder directory not found; run npm install');
}

// --- tracks: the hand-built test circuit plus every baked district in data/derived ---
rmSync(join(pub, 'districts'), { recursive: true, force: true });
ensure(join(pub, 'districts/test'));
writeFileSync(join(pub, 'districts/test/track.json'), JSON.stringify(buildTestTrack()));
const tracks: Array<{ id: string; arrondissement: number; names: { en: string; fr: string } }> = [];
const derived = join(root, 'data/derived');
if (existsSync(derived)) {
  for (const id of readdirSync(derived).sort()) {
    const dir = join(derived, id);
    if (!existsSync(join(dir, 'track.json'))) continue;
    const dest = join(pub, 'districts', id);
    ensure(dest);
    copyFileSync(join(dir, 'track.json'), join(dest, 'track.json'));
    if (existsSync(join(dir, 'world.manifest.json'))) {
      copyFileSync(join(dir, 'world.manifest.json'), join(dest, 'world.manifest.json'));
      cpSync(join(dir, 'chunks'), join(dest, 'chunks'), { recursive: true });
      if (existsSync(join(dir, 'terrain.bin'))) copyFileSync(join(dir, 'terrain.bin'), join(dest, 'terrain.bin'));
    }
    const t = JSON.parse(readFileSync(join(dir, 'track.json'), 'utf8')) as { arrondissement: number; name: string; names?: { en: string; fr: string } };
    tracks.push({ id, arrondissement: t.arrondissement, names: t.names ?? { en: t.name, fr: t.name } });
  }
}
tracks.sort((a, b) => a.arrondissement - b.arrondissement || a.id.localeCompare(b.id));
tracks.push({ id: 'test', arrondissement: 0, names: { en: 'Test Circuit', fr: 'Circuit de test' } });
writeFileSync(join(pub, 'districts/index.json'), JSON.stringify(tracks, null, 2));
console.log(`tracks: ${tracks.map((t) => t.id).join(', ')}`);

// --- hero landmark models (the owner's in assets/incoming/blender, else generated ones); the game uses stand-ins for the rest ---
rmSync(join(pub, 'models/landmarks'), { recursive: true, force: true });
ensure(join(pub, 'models/landmarks'));
const landmarkIds: string[] = [];
for (const dir of [join(root, 'assets/generated/landmarks'), join(root, 'assets/incoming/blender')]) {
  if (!existsSync(dir)) continue;
  for (const f of readdirSync(dir).filter((n) => /^lm_[a-z0-9_]+\.glb$/.test(n) && !n.includes('_lod'))) {
    copyFileSync(join(dir, f), join(pub, 'models/landmarks', f)); // later directories (the owner's files) overwrite
    const id = f.slice(3, -4);
    if (!landmarkIds.includes(id)) landmarkIds.push(id);
  }
}
writeFileSync(join(pub, 'models/landmarks/index.json'), JSON.stringify(landmarkIds.sort()));
console.log(`landmark models: ${landmarkIds.join(', ') || 'none (placeholders)'}`);

// --- garage vehicles (vehicle spec v2); the tuk-tuk is separate. The owner's files in assets/incoming/blender override ---
rmSync(join(pub, 'models/vehicles'), { recursive: true, force: true });
ensure(join(pub, 'models/vehicles'));
const vehicleIds: string[] = [];
for (const dir of [join(root, 'assets/generated/vehicles'), join(root, 'assets/incoming/blender')]) {
  if (!existsSync(dir)) continue;
  for (const f of readdirSync(dir).filter((n) => /^vehicle_[a-z0-9_]+\.glb$/.test(n))) {
    copyFileSync(join(dir, f), join(pub, 'models/vehicles', f));
    const id = f.slice(8, -4);
    if (!vehicleIds.includes(id)) vehicleIds.push(id);
  }
}
writeFileSync(join(pub, 'models/vehicles/index.json'), JSON.stringify(vehicleIds.sort()));
console.log(`garage vehicles: ${vehicleIds.join(', ') || 'none'}`);
