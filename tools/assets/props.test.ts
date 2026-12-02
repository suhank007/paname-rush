import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkProp, PED_BUDGETS, PED_IDS, pedFiles, PLACED_PROPS, propFiles } from './props';

const dir = resolve(__dirname, '../../assets/generated/props');

describe('street prop models', () => {
  const have = existsSync(resolve(dir, 'prop_morris.glb'));

  it.skipIf(!have)('exist for every prop the bake places, and each is within its triangle, size and format budget', () => {
    const found = new Map(propFiles(dir).map((p) => [p.id, p.file]));
    for (const id of PLACED_PROPS) expect(found.has(id), `prop_${id}.glb is missing`).toBe(true);
    for (const [id, file] of found) {
      const r = checkProp(file, id);
      expect(r.errors, `${id}: ${r.errors.join('; ')}`).toEqual([]);
    }
  });

  const pedDir = resolve(__dirname, '../../assets/generated/peds');
  const havePeds = existsSync(resolve(pedDir, 'ped_businessman.glb'));

  it.skipIf(!havePeds)('has all eight pedestrians, each within its triangle, size and format budget', () => {
    const found = new Map(pedFiles(pedDir).map((p) => [p.id, p.file]));
    for (const id of PED_IDS) expect(found.has(id), `ped_${id}.glb is missing`).toBe(true);
    for (const [id, file] of found) {
      const r = checkProp(file, id, PED_BUDGETS);
      expect(r.errors, `${id}: ${r.errors.join('; ')}`).toEqual([]);
    }
  });
});
