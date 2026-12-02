/* Developer utility: does the terrain mesh ever rise above the road ribbon the car drives on? Run: npx tsx tools/diag-ground.ts [district id ...]
 * The car and the ribbon are drawn at centreline y + DISTRICT_ROAD_Y. The terrain mesh is the baked height lattice minus TERRAIN_DROP, so where
 * the lattice is more than 0.49 m above the road profile the grey paving covers the road. This reads the BAKED lattice (what the game's terrain
 * mesh starts from); the game then cuts the mesh down beside the road (apps/game/src/world/terrain.ts). Use tools/diag-cover.ts to check the
 * live scene. */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { HeightField, Track, makeSample, parseTrack } from '@paname/shared';

const ROAD_LIFT = 0.14; // DISTRICT_ROAD_Y in apps/game/src/world/trackWorld.ts
const TERRAIN_DROP = 0.35; // apps/game/src/world/terrain.ts

const ids = process.argv.slice(2);
const all = ids.length > 0 ? ids : readdirSync(resolve('data/derived')).filter((d) => existsSync(resolve('data/derived', d, 'track.json'))).sort();
console.log('district'.padEnd(36), 'len m', 'baked terrain above the car: worst (m) at s, metres of lap affected');
for (const id of all) {
  const dir = resolve('data/derived', id);
  const track = new Track(parseTrack(JSON.parse(readFileSync(resolve(dir, 'track.json'), 'utf8'))));
  const manifest = JSON.parse(readFileSync(resolve(dir, 'world.manifest.json'), 'utf8')) as { terrain?: { file: string; x0: number; z0: number; step: number; nx: number; nz: number; baseM: number } };
  if (!manifest.terrain) {
    console.log(id.padEnd(36), track.length.toFixed(0).padStart(5), '  flat district (no terrain)');
    continue;
  }
  const { file, ...meta } = manifest.terrain;
  const bytes = readFileSync(resolve(dir, file));
  const field = HeightField.decode(meta, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const tmp = makeSample();
  let worst = Infinity;
  let worstS = 0;
  let metres = 0;
  for (let s = 0; s < track.length; s += 2) {
    track.centerline.at(s, tmp);
    const carY = tmp.y + ROAD_LIFT;
    const nx = Math.cos(tmp.h);
    const nz = -Math.sin(tmp.h);
    let covered = false;
    // the car can be anywhere across the road: test the centre and both edges
    for (const off of [0, tmp.halfL * 0.9, -tmp.halfR * 0.9]) {
      const margin = carY - (field.at(tmp.x + nx * off, tmp.z + nz * off) - TERRAIN_DROP);
      if (margin < worst) {
        worst = margin;
        worstS = s;
      }
      if (margin < 0) covered = true;
    }
    if (covered) metres += 2;
  }
  console.log(id.padEnd(36), track.length.toFixed(0).padStart(5), worst < 0 ? `  ${(-worst).toFixed(2)} m above the car at s=${worstS}, ~${metres} m of lap` : '  ok (terrain mesh stays below the car)');
}
