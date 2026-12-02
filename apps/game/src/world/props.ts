import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/**
 * Street prop templates modelled in Blender (tools/blender/build_props.py, served from public/models/props/): one small
 * vertex-coloured mesh each. The district world bakes every instance of a template into a single geometry, so a template
 * only needs position, normal and colour, non-indexed. A prop whose file is missing resolves to nothing and the caller
 * falls back to the code-built shape.
 */
export type PropId = 'morris' | 'fountain' | 'metro' | 'lamp' | 'tree' | 'kiosk' | 'bouquiniste';
export type PropKit = Partial<Record<PropId, THREE.BufferGeometry>>;
/** The eight pedestrians (tools/blender/build_peds.py, served from public/models/peds/). */
export type PedId = 'businessman' | 'grandma' | 'tourist' | 'jogger' | 'student' | 'artist' | 'waiter' | 'child';
export type PedKit = Partial<Record<PedId, THREE.BufferGeometry>>;

const PROP_IDS: PropId[] = ['morris', 'fountain', 'metro', 'lamp', 'tree', 'kiosk', 'bouquiniste'];
export const PED_IDS: PedId[] = ['businessman', 'grandma', 'tourist', 'jogger', 'student', 'artist', 'waiter', 'child'];

/** Loads `models/<folder>/<prefix>_<id>.glb` for every id, once per page. A missing file is skipped with a warning. */
function loadAll<K extends string>(folder: string, prefix: string, ids: readonly K[], label: string): Promise<Partial<Record<K, THREE.BufferGeometry>>> {
  return (async () => {
    const loader = new GLTFLoader();
    const out: Partial<Record<K, THREE.BufferGeometry>> = {};
    await Promise.all(
      ids.map(async (id) => {
        try {
          const gltf = await loader.loadAsync(new URL(`models/${folder}/${prefix}_${id}.glb`, document.baseURI).href);
          gltf.scene.updateMatrixWorld(true);
          let mesh: THREE.Mesh | null = null;
          gltf.scene.traverse((o) => {
            if (!mesh && (o as THREE.Mesh).isMesh) mesh = o as THREE.Mesh;
          });
          if (!mesh) throw new Error('no mesh in the file');
          out[id] = template(mesh);
        } catch (err) {
          console.warn(`[${label}] ${prefix}_${id}.glb not available, using the code-built shape:`, err instanceof Error ? err.message : err);
        }
      }),
    );
    return out;
  })();
}

/** The models the composed showcase street uses (world/streetLife.ts): stalls, furniture, browsers, two officer poses and a scooter rider. */
export type StreetKit = Partial<Record<'bouquiniste' | 'kiosk' | 'morris' | 'tourist' | 'artist' | 'grandma' | 'officer' | 'officer_whistle' | 'scooter', THREE.BufferGeometry>>;
const STREET_PED_IDS = ['officer', 'officer_whistle', 'scooter'] as const;

let propKit: Promise<PropKit> | null = null;
let streetKit: Promise<StreetKit> | null = null;
let pedKit: Promise<PedKit> | null = null;

/** Loads every prop once per page. Callers must clone a template before changing or disposing it. */
export function loadPropGeometries(): Promise<PropKit> {
  propKit ??= loadAll('props', 'prop', PROP_IDS, 'props');
  return propKit;
}

/** Loads the pedestrian models once per page (clone before changing or disposing). */
export function loadPedGeometries(): Promise<PedKit> {
  pedKit ??= loadAll('peds', 'ped', PED_IDS, 'peds');
  return pedKit;
}

/** Loads the street models once per page (clone before changing or disposing). Anything that fails to load is simply absent. */
export function loadStreetGeometries(): Promise<StreetKit> {
  streetKit ??= (async () => {
    const [props, peds, extra] = await Promise.all([loadPropGeometries(), loadPedGeometries(), loadAll('peds', 'ped', STREET_PED_IDS, 'street')]);
    return { bouquiniste: props.bouquiniste, kiosk: props.kiosk, morris: props.morris, tourist: peds.tourist, artist: peds.artist, grandma: peds.grandma, officer: extra.officer, officer_whistle: extra.officer_whistle, scooter: extra.scooter };
  })();
  return streetKit;
}

/** Position (with the node transform applied), normal and RGB colour as plain floats, non-indexed. */
function template(mesh: THREE.Mesh): THREE.BufferGeometry {
  const src = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
  src.applyMatrix4(mesh.matrixWorld);
  const pos = src.getAttribute('position');
  const nor = src.getAttribute('normal');
  const col = src.getAttribute('color');
  const n = pos.count;
  const P = new Float32Array(n * 3);
  const N = new Float32Array(n * 3);
  const C = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    P.set([pos.getX(i), pos.getY(i), pos.getZ(i)], i * 3);
    N.set(nor ? [nor.getX(i), nor.getY(i), nor.getZ(i)] : [0, 1, 0], i * 3);
    C.set(col ? [col.getX(i), col.getY(i), col.getZ(i)] : [1, 1, 1], i * 3);
  }
  src.dispose();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  g.setAttribute('color', new THREE.BufferAttribute(C, 3));
  return g;
}
