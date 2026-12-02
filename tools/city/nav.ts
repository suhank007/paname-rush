/**
 * Free-roam data for one model tile (written next to the tile GLB as tile_X_Z.nav.json): road centrelines for traffic,
 * snapping and the minimap, and building footprints for collision. Coordinates are metres relative to the tile origin
 * (the same frame as the GLB node), y is world height (altitude minus BASE_M). Nothing here is needed to look at the model.
 */
import { TILE, proj } from './config';
import { buildingExtent, polygonsOf, type Ground } from './mesh';
import type { Feature } from './wfs';

const r1 = (v: number): number => Math.round(v * 10) / 10;
const r2 = (v: number): number => Math.round(v * 100) / 100;

export interface NavRoad {
  id: string;
  nature: string;
  /** Carriageway width in metres (the data's, else lanes x 3 m, else 6 m). */
  width: number;
  lanes: number | null;
  /** 0 on the ground, 1 bridge, -1 tunnel. */
  level: number;
  /** Flat [x, y, z, x, y, z, ...]. */
  pts: number[];
}

export interface NavFootprint {
  /** World height of the ground at the building, and of the roof. */
  y0: number;
  y1: number;
  /** Outer ring, flat [x, z, ...]. */
  ring: number[];
}

export interface NavTile {
  tile: [number, number];
  size: number;
  roads: NavRoad[];
  buildings: NavFootprint[];
}

export function navTile(tx: number, tz: number, roads: Feature[], buildings: Feature[], ground: Ground): NavTile {
  const x0 = tx * TILE;
  const z0 = tz * TILE;
  const outRoads: NavRoad[] = [];
  for (const f of roads) {
    const lines = f.type === 'MultiLineString' ? (f.coords as number[][][]) : f.type === 'LineString' ? [f.coords as number[][]] : [];
    const lanes = Number(f.props['nombre_de_voies']) || null;
    const width = Number(f.props['largeur_de_chaussee']) || (lanes ? lanes * 3 : 6);
    const level = Number(f.props['position_par_rapport_au_sol']) || 0;
    lines.forEach((line, k) => {
      const pts: number[] = [];
      for (const c of line) {
        const [x, z] = proj.toLocal(c[1]!, c[0]!);
        pts.push(r1(x - x0), r2(ground.at(x, z)), r1(z - z0));
      }
      if (pts.length >= 6) outRoads.push({ id: `${f.id}#${k}`, nature: String(f.props['nature'] ?? ''), width: r1(width), lanes, level, pts });
    });
  }
  const outB: NavFootprint[] = [];
  for (const f of buildings) {
    for (const poly of polygonsOf(f)) {
      const outer = poly[0];
      if (!outer || outer.length < 3) continue;
      const { base, h } = buildingExtent(f, outer, ground);
      outB.push({ y0: r2(base), y1: r2(base + h), ring: outer.flatMap((p) => [r1(p[0] - x0), r1(p[1] - z0)]) });
    }
  }
  return { tile: [tx, tz], size: TILE, roads: outRoads, buildings: outB };
}
