import { hashSeed, Rng } from '@paname/shared';
import type { RouteIndex } from './corridor';
import { round, type Projection } from './geo';
import type { OsmElement } from './overpass';

export type PropTuple = [number, number, number, number];

export interface PropSet {
  tree: PropTuple[];
  lamp: PropTuple[];
  morris: PropTuple[];
  metro: PropTuple[];
  fountain: PropTuple[];
}

const CAPS: Record<keyof PropSet, number> = { tree: 900, lamp: 450, morris: 80, metro: 60, fountain: 60 };

/** Street furniture from OSM nodes, kept only where it sits outside the race barriers and near the route. */
export function extractProps(furniture: OsmElement[], proj: Projection, route: RouteIndex, wallOffset: number): PropSet {
  const buckets: Record<keyof PropSet, Array<{ d: number; t: PropTuple }>> = { tree: [], lamp: [], morris: [], metro: [], fountain: [] };
  const sorted = [...furniture].filter((e) => e.type === 'node' && e.lat !== undefined && e.lon !== undefined).sort((a, b) => a.id - b.id);
  for (const n of sorted) {
    const tags = n.tags ?? {};
    let kind: keyof PropSet | null = null;
    if (tags['natural'] === 'tree') kind = 'tree';
    else if (tags['highway'] === 'street_lamp') kind = 'lamp';
    else if (tags['advertising'] === 'column') kind = 'morris';
    else if (tags['railway'] === 'subway_entrance') kind = 'metro';
    else if (tags['amenity'] === 'fountain' || tags['amenity'] === 'drinking_water') kind = 'fountain';
    if (!kind) continue;
    const [x, z] = proj.toLocal(n.lat!, n.lon!);
    const near = route.nearest(x, z, 300);
    if (!near) continue;
    if (near.d < route.half[near.i]! + wallOffset + 0.6) continue; // inside the race corridor
    const rng = new Rng(hashSeed(`p${n.id}`));
    buckets[kind].push({ d: near.d, t: [round(x, 1), round(z, 1), round(kind === 'tree' ? rng.range(0.85, 1.3) : 1, 2), round(rng.range(0, Math.PI * 2), 2)] });
  }
  const out: PropSet = { tree: [], lamp: [], morris: [], metro: [], fountain: [] };
  for (const k of Object.keys(out) as Array<keyof PropSet>) {
    out[k] = buckets[k]
      .sort((a, b) => a.d - b.d || a.t[0] - b.t[0] || a.t[1] - b.t[1])
      .slice(0, CAPS[k])
      .map((e) => e.t);
  }
  return out;
}
