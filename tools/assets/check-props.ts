/**
 * Validates the street prop and pedestrian models against docs/ASSET_SPEC.md sections 6 and 7.
 * Run: npm run assets:check-props   (checks assets/generated/props and assets/incoming/blender)
 */
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkProp, PED_BUDGETS, pedFiles, propFiles } from './props';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
let failed = false;
let n = 0;
for (const dir of [join(root, 'assets/generated/props'), join(root, 'assets/incoming/blender')]) {
  for (const { id, file } of propFiles(dir)) {
    n++;
    const r = checkProp(file, id);
    console.log(`prop_${id}: ${r.tris} tris, ${r.height.toFixed(2)} m tall, ${r.halfWidth.toFixed(2)} m half-width, ${r.kb.toFixed(0)} KB${r.errors.length ? '' : ' OK'}  (${file.replace(root + '/', '')})`);
    for (const e of r.errors) console.log(`  ERROR ${e}`);
    if (r.errors.length) failed = true;
  }
}
for (const dir of [join(root, 'assets/generated/peds'), join(root, 'assets/incoming/blender')]) {
  for (const { id, file } of pedFiles(dir)) {
    n++;
    const r = checkProp(file, id, PED_BUDGETS);
    console.log(`ped_${id}: ${r.tris} tris, ${r.height.toFixed(2)} m tall, ${r.halfWidth.toFixed(2)} m half-width, ${r.kb.toFixed(0)} KB${r.errors.length ? '' : ' OK'}  (${file.replace(root + '/', '')})`);
    for (const e of r.errors) console.log(`  ERROR ${e}`);
    if (r.errors.length) failed = true;
  }
}
if (n === 0) console.log('no prop or pedestrian models found (run npm run assets:blender-props / assets:blender-peds)');
if (failed) process.exit(1);
console.log('OK    street props and pedestrians match docs/ASSET_SPEC.md sections 6 and 7');
