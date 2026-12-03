/**
 * Copies game assets into apps/game/public. Prefers the user's files in assets/incoming/, falls back to generated placeholders.
 * Run: npm run assets:sync
 */
import { gzipSync } from 'node:zlib';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, copyFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildTestTrack } from '@paname/shared';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const pub = join(root, 'apps/game/public');


function ensure(dir: string): void {
  mkdirSync(dir, { recursive: true });
}

function firstExisting(paths: string[]): string | null {
  return paths.find((p) => existsSync(p)) ?? null;
}

// --- the tuk-tuk, its liveries and the toy racers are retired: the cars (below) replace them, so nothing of them ships ---
ensure(join(pub, 'models'));
for (const old of ['models/tuktuk.glb', 'liveries', 'models/vehicles']) rmSync(join(pub, old), { recursive: true, force: true });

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
for (const id of ['morris', 'fountain', 'metro', 'lamp', 'tree', 'kiosk', 'bouquiniste']) {
  const src = firstExisting([join(root, `assets/incoming/blender/prop_${id}.glb`), join(root, `assets/generated/props/prop_${id}.glb`)]);
  if (src) {
    copyFileSync(src, join(pub, `models/props/prop_${id}.glb`));
    propCount++;
  }
}
console.log(`props: ${propCount} of 7${propCount < 7 ? ' (run npm run assets:blender-props for the rest)' : ''}`);

// --- pedestrians (Blender models built by tools/blender/build_peds.py; the game falls back to a code-built figure without them) ---
ensure(join(pub, 'models/peds'));
let pedCount = 0;
for (const id of ['businessman', 'grandma', 'tourist', 'jogger', 'student', 'artist', 'waiter', 'child', 'officer', 'officer_whistle', 'scooter']) {
  const src = firstExisting([join(root, `assets/incoming/blender/ped_${id}.glb`), join(root, `assets/generated/peds/ped_${id}.glb`)]);
  if (src) {
    copyFileSync(src, join(pub, `models/peds/ped_${id}.glb`));
    pedCount++;
  }
}
console.log(`pedestrians: ${pedCount} of 11${pedCount < 11 ? ' (run npm run assets:blender-peds for the rest)' : ''}`);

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
const tracks: Array<{ id: string; arrondissement: number; names: { en: string; fr: string }; lengthM?: number }> = [];
const derived = join(root, 'data/derived');
// Paname World bakes (tools/world/bake-world.ts) are served the same way, under their own ids (world-<name>)
const worlds = join(root, 'data/world');
const sources: string[] = [];
// the release leaves the hidden arrondissement tracks out (WITH_CLASSIC=0): the one stage is Paris, and 65 MB of them would not fit Vercel's 100 MB limit
if (process.env['WITH_CLASSIC'] !== '0' && existsSync(derived)) for (const id of readdirSync(derived).sort()) sources.push(join(derived, id));
// the deploy script builds with WITH_WORLD=0: an unfinished world map is never shipped to the live game
// WORLD_IDS (comma list) restricts which bakes are copied; the release ships paris and its two routes, not the small dev map of the centre
const onlyWorlds = process.env['WORLD_IDS']?.split(',').filter(Boolean);
if (process.env['WITH_WORLD'] !== '0' && existsSync(worlds)) for (const id of readdirSync(worlds).sort()) if (!onlyWorlds || onlyWorlds.includes(id)) sources.push(join(worlds, id));
{
  for (const dir of sources) {
    const id = dir.split('/').pop()!.startsWith('world') || dir.includes('/data/world/') ? `world-${dir.split('/').pop()}` : dir.split('/').pop()!;
    if (!existsSync(join(dir, 'track.json'))) continue;
    const dest = join(pub, 'districts', id);
    ensure(dest);
    copyFileSync(join(dir, 'track.json'), join(dest, 'track.json'));
    if (existsSync(join(dir, 'world.manifest.json'))) {
      copyFileSync(join(dir, 'world.manifest.json'), join(dest, 'world.manifest.json'));
      if (process.env['GZ_WORLD'] === '1') {
        // the release: every chunk gzipped under its own name (the game unzips what starts with 1f 8b); 138 MB becomes about 54 MB
        ensure(join(dest, 'chunks'));
        for (const f of readdirSync(join(dir, 'chunks'))) writeFileSync(join(dest, 'chunks', f), gzipSync(readFileSync(join(dir, 'chunks', f)), { level: 9 }));
      } else cpSync(join(dir, 'chunks'), join(dest, 'chunks'), { recursive: true });
      if (existsSync(join(dir, 'terrain.bin'))) copyFileSync(join(dir, 'terrain.bin'), join(dest, 'terrain.bin'));
      // city maps also carry a scene file (boats on the river, more to come)
      if (existsSync(join(dir, 'scene.json'))) copyFileSync(join(dir, 'scene.json'), join(dest, 'scene.json'));
    }
    const t = JSON.parse(readFileSync(join(dir, 'track.json'), 'utf8')) as { arrondissement: number; name: string; names?: { en: string; fr: string }; lengthM?: number };
    tracks.push({ id, arrondissement: t.arrondissement, names: t.names ?? { en: t.name, fr: t.name }, lengthM: t.lengthM });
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

// --- the cars (car spec, docs/ASSET_SPEC.md section 5): nine garage cars and three patrol cars, plus the mounted officer ---
rmSync(join(pub, 'models/cars'), { recursive: true, force: true });
ensure(join(pub, 'models/cars'));
const carIds: string[] = [];
for (const dir of [join(root, 'assets/generated/cars'), join(root, 'assets/incoming/blender')]) {
  if (!existsSync(dir)) continue;
  for (const f of readdirSync(dir).filter((n) => /^car_[a-z0-9_]+\.glb$/.test(n))) {
    copyFileSync(join(dir, f), join(pub, 'models/cars', f));
    const id = f.slice(4, -4);
    if (!carIds.includes(id)) carIds.push(id);
  }
}
writeFileSync(join(pub, 'models/cars/index.json'), JSON.stringify(carIds.sort()));
console.log(`cars: ${carIds.join(', ') || 'none'}`);
const mounted = firstExisting([join(root, 'assets/incoming/blender/mounted.glb'), join(root, 'assets/generated/police/mounted.glb')]);
rmSync(join(pub, 'models/police'), { recursive: true, force: true });
ensure(join(pub, 'models/police'));
if (mounted) {
  copyFileSync(mounted, join(pub, 'models/police/mounted.glb'));
  console.log('mounted officer: yes');
} else {
  console.log('mounted officer: missing (run npm run assets:blender-mounted)');
}
const bike = firstExisting([join(root, 'assets/incoming/blender/bike.glb'), join(root, 'assets/generated/police/bike.glb')]);
if (bike) {
  copyFileSync(bike, join(pub, 'models/police/bike.glb'));
  console.log('police biker: yes');
} else {
  console.log('police biker: missing (run npm run assets:blender-bikers)');
}
