import * as THREE from 'three';
import { mergeParts, type PartSpec } from './merge';

/**
 * Code-built stand-ins for the hero landmarks (docs/ASSET_SPEC.md §3), each a single mesh (one draw call). They use the
 * footprint, rotation and size the real models will, so dropping in `lm_<id>.glb` changes nothing else.
 * Local axes: X = width, Z = depth, origin at the ground in the middle of the footprint.
 */
export function buildLandmarkPlaceholder(id: string, size: [number, number, number]): THREE.Mesh {
  const [w, d, h] = size;
  const parts: PartSpec[] = [];
  const stone = 0xd9cdb1;
  const dark = 0xb5a98d;
  const white = 0xf1efe8;
  const red = 0xc8322a;
  const box = (color: number, bw: number, bh: number, bd: number, x: number, y: number, z: number): void => {
    parts.push({ geo: new THREE.BoxGeometry(bw, bh, bd), color, at: [x, y + bh / 2, z] });
  };

  if (id === 'arc_de_triomphe') {
    const archW = w * 0.32;
    const archH = h * 0.58;
    const pier = (w - archW) / 2;
    box(stone, pier, h * 0.78, d, -(archW / 2 + pier / 2), 0, 0);
    box(stone, pier, h * 0.78, d, archW / 2 + pier / 2, 0, 0);
    box(stone, archW, h * 0.78 - archH, d, 0, archH, 0);
    box(stone, w, h * 0.22, d, 0, h * 0.78, 0); // attic
    box(dark, w * 1.02, h * 0.03, d * 1.04, 0, h * 0.78, 0); // cornice
  } else if (id === 'sacre_coeur') {
    const base = Math.min(w, d);
    box(white, w * 0.8, h * 0.28, d * 0.8, 0, 0, 0);
    parts.push({ geo: new THREE.CylinderGeometry(base * 0.2, base * 0.22, h * 0.2, 20), color: white, at: [0, h * 0.38, 0] });
    parts.push({ geo: new THREE.SphereGeometry(base * 0.2, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), color: white, at: [0, h * 0.48, 0], scale: [1, 1.7, 1] });
    for (const sx of [-1, 1]) {
      parts.push({ geo: new THREE.SphereGeometry(base * 0.1, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), color: white, at: [sx * w * 0.28, h * 0.28, d * 0.12], scale: [1, 1.6, 1] });
    }
    box(white, base * 0.14, h * 0.5, base * 0.14, 0, 0, -d * 0.32);
  } else if (id === 'moulin_rouge_windmill') {
    box(red, w * 0.7, h * 0.55, d * 0.7, 0, 0, 0);
    parts.push({ geo: new THREE.ConeGeometry(w * 0.5, h * 0.25, 4), color: dark, at: [0, h * 0.675, 0], rot: [0, Math.PI / 4, 0] });
    parts.push({ geo: new THREE.CylinderGeometry(w * 0.05, w * 0.05, d * 0.2, 10), color: dark, at: [0, h * 0.55, d * 0.4], rot: [Math.PI / 2, 0, 0] });
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2 + 0.4;
      parts.push({
        geo: new THREE.BoxGeometry(w * 0.09, h * 0.62, d * 0.02),
        color: red,
        at: [-Math.sin(a) * h * 0.31, h * 0.55 + Math.cos(a) * h * 0.31, d * 0.45],
        rot: [0, 0, a],
      });
    }
  } else if (id === 'obelisque_concorde') {
    box(dark, w * 1.6, h * 0.1, d * 1.6, 0, 0, 0);
    parts.push({ geo: new THREE.CylinderGeometry(w * 0.35, w * 0.5, h * 0.85, 4), color: stone, at: [0, h * 0.525, 0], rot: [0, Math.PI / 4, 0] });
    parts.push({ geo: new THREE.ConeGeometry(w * 0.35, h * 0.06, 4), color: 0xe0b84a, at: [0, h * 0.97, 0], rot: [0, Math.PI / 4, 0] });
  } else {
    box(stone, w, h, d, 0, 0, 0);
  }
  const mesh = new THREE.Mesh(mergeParts(parts), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }));
  mesh.name = `lm_${id}`;
  return mesh;
}
