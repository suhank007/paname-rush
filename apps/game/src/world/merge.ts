import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export interface PartSpec {
  geo: THREE.BufferGeometry;
  color: number;
  at: [number, number, number];
  rot?: [number, number, number];
  scale?: [number, number, number];
}

/**
 * Merges small primitives into one vertex-coloured geometry (one draw call). Primitives mix indexed (cylinders) and
 * non-indexed (icosahedra) geometry, so everything is converted to non-indexed first.
 */
export function mergeParts(parts: PartSpec[]): THREE.BufferGeometry {
  const geos = parts.map((p) => {
    const g = p.geo.index ? p.geo.toNonIndexed() : p.geo.clone();
    if (p.scale) g.scale(...p.scale);
    if (p.rot) g.rotateX(p.rot[0]).rotateY(p.rot[1]).rotateZ(p.rot[2]);
    g.translate(...p.at);
    g.deleteAttribute('uv');
    const n = g.getAttribute('position').count;
    const c = new THREE.Color(p.color);
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return g;
  });
  const merged = mergeGeometries(geos, false);
  geos.forEach((g) => g.dispose());
  if (!merged) throw new Error('geometry merge failed');
  return merged;
}
