/** Budgets and checks for the street prop models (docs/ASSET_SPEC.md section 6), shared by the checker script and the unit test. */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { readAccessor, readGlb } from './glb';

export interface PropBudget {
  /** Triangles. */
  tris: number;
  /** Height range in metres (model Y after export). */
  height: [number, number];
  /** Largest half-width of the footprint, metres. */
  halfWidth: number;
}

/** Hard limits per prop. Props are baked into one always-drawn geometry per district, so these decide the triangle budget. */
export const PROP_BUDGETS: Record<string, PropBudget> = {
  morris: { tris: 320, height: [3.0, 3.8], halfWidth: 0.9 },
  fountain: { tris: 400, height: [2.4, 3.0], halfWidth: 0.9 },
  metro: { tris: 420, height: [2.7, 3.4], halfWidth: 1.8 },
  lamp: { tris: 260, height: [4.0, 5.0], halfWidth: 0.9 },
  tree: { tris: 220, height: [4.5, 8.0], halfWidth: 3.2 },
  kiosk: { tris: 260, height: [2.5, 3.4], halfWidth: 1.2 },
  bouquiniste: { tris: 520, height: [1.4, 2.0], halfWidth: 1.2 },
};

/** Props the game places: the first five from OSM tags in the bake, the kiosk beside Metro entrances by the client (apps/game/src/world/kiosks.ts). */
export const PLACED_PROPS = ['morris', 'fountain', 'metro', 'lamp', 'tree', 'kiosk'] as const;

export interface PropReport {
  id: string;
  tris: number;
  height: number;
  halfWidth: number;
  kb: number;
  errors: string[];
}

export function checkProp(file: string, id: string, budgets: Record<string, PropBudget> = PROP_BUDGETS): PropReport {
  const g = readGlb(file);
  const b = budgets[id];
  const errors: string[] = [];
  if (!b) errors.push(`no budget defined for "${id}"`);
  const meshNodes = (g.json.nodes ?? []).filter((n) => n.mesh !== undefined);
  if (meshNodes.length !== 1) errors.push(`${meshNodes.length} mesh nodes; exactly one merged mesh is required`);
  const prims = g.json.meshes?.[meshNodes[0]?.mesh ?? 0]?.primitives ?? [];
  if (prims.length !== 1) errors.push(`${prims.length} primitives; exactly one is required`);
  const prim = prims[0];
  let tris = 0;
  let height = 0;
  let halfWidth = 0;
  if (prim) {
    if (g.json.extensionsUsed?.includes('KHR_draco_mesh_compression')) errors.push('Draco is not used for props (they are tiny)');
    if (prim.attributes['NORMAL'] === undefined) errors.push('missing NORMAL');
    if (prim.attributes['COLOR_0'] === undefined) errors.push('missing COLOR_0 vertex colours');
    if (prim.indices === undefined) errors.push('not indexed');
    else tris = g.json.accessors![prim.indices]!.count / 3;
    const pos = readAccessor(g, prim.attributes['POSITION']!);
    for (let i = 0; i < pos.data.length; i += 3) {
      height = Math.max(height, pos.data[i + 1]!);
      halfWidth = Math.max(halfWidth, Math.abs(pos.data[i]!), Math.abs(pos.data[i + 2]!));
      if (pos.data[i + 1]! < -0.001) {
        errors.push('geometry below the ground (origin must sit on the ground)');
        break;
      }
    }
    if (prim.attributes['COLOR_0'] !== undefined && prim.indices !== undefined && id === 'tree') {
      // the crown is most of the tree: at least 40 % of its triangles must be pure white so the game can tint every tree
      const col = readAccessor(g, prim.attributes['COLOR_0']);
      const idx = readAccessor(g, prim.indices).data;
      const isWhite = (v: number): boolean => col.data[v * col.size]! > 0.99 && col.data[v * col.size + 1]! > 0.99 && col.data[v * col.size + 2]! > 0.99;
      let white = 0;
      for (let i = 0; i < idx.length; i += 3) if (isWhite(idx[i]!) && isWhite(idx[i + 1]!) && isWhite(idx[i + 2]!)) white++;
      if (white / (idx.length / 3) < 0.4) errors.push('the tree crown must be pure white vertex colour (the game tints it); too few white triangles');
    }
  }
  if ((g.json.images?.length ?? 0) > 0) errors.push('props must not carry textures');
  if ((g.json.animations?.length ?? 0) > 0) errors.push('animations must not be exported');
  if (b) {
    if (tris > b.tris) errors.push(`${Math.round(tris)} triangles exceeds ${b.tris}`);
    if (height < b.height[0] || height > b.height[1]) errors.push(`height ${height.toFixed(2)} m outside ${b.height[0]}-${b.height[1]} m`);
    if (halfWidth > b.halfWidth) errors.push(`half-width ${halfWidth.toFixed(2)} m exceeds ${b.halfWidth} m`);
  }
  return { id, tris: Math.round(tris), height, halfWidth, kb: g.bytes / 1024, errors };
}

export function propFiles(dir: string): Array<{ id: string; file: string }> {
  return Object.keys(PROP_BUDGETS)
    .map((id) => ({ id, file: join(dir, `prop_${id}.glb`) }))
    .filter((p) => existsSync(p.file));
}

/** The eight pedestrians (docs/ASSET_SPEC.md section 7): the same format rules as props, drawn instanced near the player. */
export const PED_BUDGETS: Record<string, PropBudget> = {
  businessman: { tris: 540, height: [1.6, 2.05], halfWidth: 0.6 },
  grandma: { tris: 540, height: [1.5, 1.95], halfWidth: 0.6 },
  tourist: { tris: 560, height: [1.6, 2.05], halfWidth: 0.6 },
  jogger: { tris: 540, height: [1.6, 2.05], halfWidth: 0.7 },
  student: { tris: 540, height: [1.6, 2.05], halfWidth: 0.6 },
  artist: { tris: 560, height: [1.6, 2.1], halfWidth: 0.6 },
  waiter: { tris: 540, height: [1.6, 2.05], halfWidth: 0.7 },
  child: { tris: 540, height: [1.0, 1.35], halfWidth: 0.7 },
  officer: { tris: 540, height: [1.7, 2.1], halfWidth: 0.6 },
  officer_whistle: { tris: 540, height: [1.7, 2.1], halfWidth: 0.7 },
  scooter: { tris: 540, height: [1.6, 2.05], halfWidth: 0.8 },
};

export const PED_IDS = Object.keys(PED_BUDGETS);

export function pedFiles(dir: string): Array<{ id: string; file: string }> {
  return PED_IDS.map((id) => ({ id, file: join(dir, `ped_${id}.glb`) })).filter((p) => existsSync(p.file));
}
