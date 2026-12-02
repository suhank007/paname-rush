import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Boats on the Seine for the miniature city: sightseeing boats (bateaux-mouches) and cargo barges (peniches). Purely scenery: each drifts
 * slowly up and down its stretch of river and bobs a little, so the water has life. Two instanced meshes, so two draw calls however many
 * boats there are. The positions come from the world bake (scene.json), measured to sit in open water.
 */
export interface BoatSpot {
  x: number;
  z: number;
  /** Height of the water surface plus a hair. */
  y: number;
  /** Heading along the river, radians about +Y (the model's bow is +Z). */
  yaw: number;
  kind: 'mouche' | 'barge';
  speed: number;
  /** How far it drifts each way from its spot, metres. */
  range: number;
}

export interface Boats {
  group: THREE.Group;
  /** `t` in seconds, any monotone clock. */
  update(t: number): void;
  dispose(): void;
}

type RGB = [number, number, number];

/** A box with vertex colours, merged with the others into one geometry per boat type. */
function part(w: number, h: number, d: number, x: number, y: number, z: number, c: RGB): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  const n = g.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  const lin = c.map((v) => Math.pow(v / 255, 2.2));
  for (let i = 0; i < n; i++) col.set(lin, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

const WHITE: RGB = [238, 238, 232];
const GLASS: RGB = [42, 74, 104];

function moucheGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    part(5.2, 1.1, 21, 0, 0.55, -2, [34, 52, 84]), // hull
    part(3.6, 1.1, 5.5, 0, 0.55, 11.3, [34, 52, 84]), // bow
    part(5.3, 0.35, 21.2, 0, 1.28, -2, WHITE), // white band
    part(4.8, 1.5, 19, 0, 2.2, -1.5, WHITE), // saloon
    part(4.84, 0.7, 17.4, 0, 2.3, -1.5, GLASS), // windows
    part(4.2, 0.2, 18, 0, 3.05, -1.5, [200, 204, 210]), // roof
    part(1.1, 1.1, 1.1, 0, 3.7, -9, [190, 70, 60]), // funnel
  ])!;
}

function bargeGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    part(5.2, 1.5, 36, 0, 0.75, 0, [30, 32, 38]), // hull
    part(5.25, 0.25, 36.1, 0, 1.55, 0, [150, 50, 46]), // red rail
    part(4.4, 1.0, 12, 0, 2.2, 6, [138, 106, 74]), // cargo
    part(4.4, 1.0, 9, 0, 2.2, -8.5, [92, 104, 116]),
    part(4.2, 0.9, 6, 0, 3.15, 5, [170, 140, 60]),
    part(3.2, 2.1, 4.5, 0, 2.7, -15, WHITE), // wheelhouse
    part(3.24, 0.7, 3.6, 0, 3.0, -15, GLASS),
    part(0.5, 1.4, 0.5, 1.0, 4.3, -16.5, [60, 60, 66]), // chimney
  ])!;
}

export function buildBoats(spots: readonly BoatSpot[]): Boats | null {
  if (spots.length === 0) return null;
  const group = new THREE.Group();
  group.name = 'boats';
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 });
  const disposables: Array<{ dispose(): void }> = [mat];
  const kinds = (['mouche', 'barge'] as const).map((kind) => {
    const mine = spots.filter((s) => s.kind === kind);
    if (mine.length === 0) return null;
    const geo = kind === 'mouche' ? moucheGeometry() : bargeGeometry();
    disposables.push(geo);
    const mesh = new THREE.InstancedMesh(geo, mat, mine.length);
    mesh.frustumCulled = false;
    group.add(mesh);
    return { mesh, mine };
  });
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const p = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  return {
    group,
    update(t: number): void {
      for (const k of kinds) {
        if (!k) continue;
        k.mine.forEach((s, i) => {
          const phase = i * 1.7;
          const along = Math.sin((t * s.speed) / s.range + phase);
          const forward = Math.cos((t * s.speed) / s.range + phase) >= 0;
          const off = along * s.range;
          const bob = Math.sin(t * 1.3 + phase) * 0.05;
          e.set(Math.sin(t * 0.9 + phase) * 0.012, s.yaw + (forward ? 0 : Math.PI), Math.sin(t * 1.1 + phase) * 0.014);
          q.setFromEuler(e);
          m4.compose(p.set(s.x + Math.sin(s.yaw) * off, s.y + bob, s.z + Math.cos(s.yaw) * off), q, one);
          k.mesh.setMatrixAt(i, m4);
        });
        k.mesh.instanceMatrix.needsUpdate = true;
      }
    },
    dispose(): void {
      for (const d of disposables) d.dispose();
    },
  };
}
