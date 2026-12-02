import * as THREE from 'three';
import type { HeightField } from '@paname/shared';

/** The ground mesh sits this far below the height field so every baked ground layer (road, park, water) stays above it. */
export const TERRAIN_DROP = 0.35;
/** The terrain continues flat to this distance past the baked grid, so no cliff or void shows at the horizon. */
const EXTENT = 2600;
/** Metres per repeat of the paving texture. */
const TILE = 8;

/** One grid mesh over the height field plus a flat apron around it. */
export function buildTerrainGeometry(f: HeightField): THREE.BufferGeometry {
  const { x0, z0, step, nx, nz } = f.meta;
  const px = nx + 2;
  const pz = nz + 2;
  const pos = new Float32Array(px * pz * 3);
  const uv = new Float32Array(px * pz * 2);
  const clamp = (v: number, hi: number): number => Math.max(0, Math.min(hi, v));
  for (let jz = 0; jz < pz; jz++) {
    for (let jx = 0; jx < px; jx++) {
      const ix = clamp(jx - 1, nx - 1);
      const iz = clamp(jz - 1, nz - 1);
      const x = jx === 0 ? x0 - EXTENT : jx === px - 1 ? x0 + (nx - 1) * step + EXTENT : x0 + ix * step;
      const z = jz === 0 ? z0 - EXTENT : jz === pz - 1 ? z0 + (nz - 1) * step + EXTENT : z0 + iz * step;
      const k = jz * px + jx;
      pos[k * 3] = x;
      pos[k * 3 + 1] = f.node(ix, iz) - TERRAIN_DROP;
      pos[k * 3 + 2] = z;
      uv[k * 2] = x / TILE;
      uv[k * 2 + 1] = z / TILE;
    }
  }
  const idx: number[] = [];
  for (let jz = 0; jz + 1 < pz; jz++) {
    for (let jx = 0; jx + 1 < px; jx++) {
      const a = jz * px + jx; // (x, z)
      const b = a + px; // (x, z + 1)
      const c = a + 1; // (x + 1, z)
      const d = b + 1;
      idx.push(a, b, c, c, b, d); // both triangles face up (+y)
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
