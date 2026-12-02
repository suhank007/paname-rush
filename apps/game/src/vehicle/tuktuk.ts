import * as THREE from 'three';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clamp, lerpAngle, type VehicleState } from '@paname/shared';
import type { Driver } from './driver';

/** Node names are the contract with docs/ASSET_SPEC.md. */
export interface TukTukRig {
  root: THREE.Group;
  /** The `tuktuk` model node (children use the spec's node names). Clone this to make more cars. */
  model: THREE.Object3D;
  driverSeat: THREE.Object3D | null;
  /** Roll/pitch are applied to this group so the car pivots about ground level. */
  lean: THREE.Group;
  body: THREE.Object3D;
  steerPivot: THREE.Object3D;
  /** Second front wheel pivot and wheel (four-wheel toy racers); null on the three-wheel tuk-tuk. */
  steerPivot2: THREE.Object3D | null;
  wheelFront2: THREE.Object3D | null;
  wheelFront: THREE.Object3D;
  wheelRL: THREE.Object3D;
  wheelRR: THREE.Object3D;
  handlebar: THREE.Object3D | null;
  exhaust: THREE.Object3D[];
  smoke: THREE.Object3D[];
  lightHead: THREE.Object3D | null;
  camHood: THREE.Object3D | null;
  materials: THREE.Material[];
  source: 'glb' | 'placeholder';
  /** Boxing gloves of a driverless toy racer (hidden inside the body until a punch); null on the tuk-tuk. */
  gloves: { L: THREE.Object3D; R: THREE.Object3D } | null;
  /** The tintable paint material of a toy racer (`mat_body`); null on the tuk-tuk (its colour is the livery atlas). */
  paint: THREE.MeshStandardMaterial | null;
}

export interface LiveryInfo {
  id: string;
  name: string;
  file: string;
  /** Hex used to tint the code-built placeholder. */
  color: string;
}

const WHEEL_R = 0.3;

function findOptional(root: THREE.Object3D, name: string): THREE.Object3D | null {
  return root.getObjectByName(name) ?? null;
}

function findRequired(root: THREE.Object3D, name: string): THREE.Object3D {
  const o = root.getObjectByName(name);
  if (!o) throw new Error(`tuktuk.glb is missing required node "${name}" (see docs/ASSET_SPEC.md)`);
  return o;
}

function rigFromRoot(root: THREE.Group, source: 'glb' | 'placeholder'): TukTukRig {
  const lean = new THREE.Group();
  lean.name = 'lean';
  lean.add(root);
  const materials = new Set<THREE.Material>();
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      const mesh = o as THREE.Mesh;
      mesh.castShadow = true;
      mesh.receiveShadow = false;
      const m = mesh.material;
      if (Array.isArray(m)) m.forEach((x) => materials.add(x));
      else materials.add(m);
    }
  });
  const holder = new THREE.Group();
  holder.add(lean);
  return {
    root: holder,
    model: root,
    driverSeat: findOptional(root, 'driver_seat'),
    lean,
    body: findRequired(root, 'body'),
    steerPivot: findRequired(root, 'steer_pivot'),
    steerPivot2: null,
    wheelFront2: null,
    wheelFront: findRequired(root, 'wheel_front'),
    wheelRL: findRequired(root, 'wheel_rear_L'),
    wheelRR: findRequired(root, 'wheel_rear_R'),
    handlebar: findOptional(root, 'handlebar'),
    exhaust: ['fx_exhaust_L', 'fx_exhaust_R'].map((n) => findOptional(root, n)).filter((o): o is THREE.Object3D => o !== null),
    smoke: ['fx_smoke_L', 'fx_smoke_R'].map((n) => findOptional(root, n)).filter((o): o is THREE.Object3D => o !== null),
    lightHead: findOptional(root, 'light_head'),
    camHood: findOptional(root, 'cam_hood'),
    materials: [...materials],
    source,
    gloves: null,
    paint: null,
  };
}

/** Rig of a four-wheel toy racer (vehicle spec v2, docs/ASSET_SPEC.md section 4): no driver, tintable paint, hidden gloves. */
function rigFromVehicleRoot(root: THREE.Group): TukTukRig {
  const rig = rigFromRoot2(root);
  return rig;
}

function rigFromRoot2(root: THREE.Group): TukTukRig {
  const lean = new THREE.Group();
  lean.name = 'lean';
  lean.add(root);
  const materials = new Set<THREE.Material>();
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      const mesh = o as THREE.Mesh;
      mesh.castShadow = true;
      const m = mesh.material;
      if (Array.isArray(m)) m.forEach((x) => materials.add(x));
      else materials.add(m);
    }
  });
  const holder = new THREE.Group();
  holder.add(lean);
  const paint = [...materials].find((m) => m.name === 'mat_body') as THREE.MeshStandardMaterial | undefined;
  return {
    root: holder,
    model: root,
    driverSeat: null,
    lean,
    body: findRequired(root, 'body'),
    steerPivot: findRequired(root, 'steer_pivot_L'),
    steerPivot2: findRequired(root, 'steer_pivot_R'),
    wheelFront: findRequired(root, 'wheel_front_L'),
    wheelFront2: findRequired(root, 'wheel_front_R'),
    wheelRL: findRequired(root, 'wheel_rear_L'),
    wheelRR: findRequired(root, 'wheel_rear_R'),
    handlebar: null,
    exhaust: ['fx_exhaust_L', 'fx_exhaust_R'].map((n) => findOptional(root, n)).filter((o): o is THREE.Object3D => o !== null),
    smoke: ['fx_smoke_L', 'fx_smoke_R'].map((n) => findOptional(root, n)).filter((o): o is THREE.Object3D => o !== null),
    lightHead: findOptional(root, 'light_head'),
    camHood: findOptional(root, 'cam_hood'),
    materials: [...materials],
    source: 'glb',
    gloves: { L: findRequired(root, 'glove_L'), R: findRequired(root, 'glove_R') },
    paint: paint ?? null,
  };
}

/** Code-built stand-in with the exact node names and orientation of the real asset (front = +Z, left = +X). */
export function buildPlaceholderTukTuk(): TukTukRig {
  const root = new THREE.Group();
  root.name = 'tuktuk';
  const paint = new THREE.MeshStandardMaterial({ color: 0x2e5aac, roughness: 0.45, metalness: 0.1, name: 'mat_body' });
  const cloth = new THREE.MeshStandardMaterial({ color: 0xf4efe4, roughness: 0.9, name: 'mat_canopy' });
  const trim = new THREE.MeshStandardMaterial({ color: 0x2b2b2f, roughness: 0.5, metalness: 0.6, name: 'mat_trim' });
  const tyre = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.95, name: 'mat_tyre' });
  const glass = new THREE.MeshStandardMaterial({ color: 0xbfe6f2, transparent: true, opacity: 0.35, roughness: 0.1, name: 'mat_glass' });
  const head = new THREE.MeshStandardMaterial({ color: 0xfff3c4, emissive: 0xfff0b0, emissiveIntensity: 0.4, name: 'mat_light_head' });
  const tail = new THREE.MeshStandardMaterial({ color: 0xe02020, emissive: 0xff1a10, emissiveIntensity: 0.4, name: 'mat_light_tail' });

  const box = (m: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, parent: THREE.Object3D): THREE.Mesh => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };
  const cyl = (m: THREE.Material, r: number, h: number, x: number, y: number, z: number, parent: THREE.Object3D, rotZ = 0): THREE.Mesh => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 14), m);
    mesh.position.set(x, y, z);
    mesh.rotation.z = rotZ;
    parent.add(mesh);
    return mesh;
  };

  const body = new THREE.Group();
  body.name = 'body';
  root.add(body);
  box(paint, 1.08, 0.08, 1.9, 0, 0.32, -0.35, body); // floor
  box(paint, 0.06, 0.26, 1.25, 0.51, 0.49, -0.675, body);
  box(paint, 0.06, 0.26, 1.25, -0.51, 0.49, -0.675, body);
  box(paint, 1.08, 0.26, 0.06, 0, 0.49, -1.3, body);
  box(cloth, 0.96, 0.14, 0.62, 0, 0.62, -0.78, body); // bench
  box(cloth, 0.96, 0.4, 0.1, 0, 0.88, -1.16, body);
  box(cloth, 0.36, 0.14, 0.38, 0, 0.6, 0.12, body); // driver seat
  box(paint, 0.9, 0.6, 0.34, 0, 0.62, 0.46, body); // cowl
  box(trim, 0.8, 0.17, 0.92, 0, 0.205, -0.88, body); // battery
  box(cloth, 1.44, 0.09, 1.95, 0, 1.7, -0.425, body); // canopy
  box(glass, 0.92, 0.7, 0.02, 0, 1.26, 0.45, body).rotation.x = -0.29; // top leans back towards -Z
  for (const [x, z, y, h] of [[0.52, 0.45, 1.27, 0.76], [-0.52, 0.45, 1.27, 0.76], [0.52, -1.28, 1.14, 1.04], [-0.52, -1.28, 1.14, 1.04]] as const) {
    cyl(trim, 0.022, h, x, y, z, body);
  }
  cyl(trim, 0.1, 0.08, 0, 0.84, 0.68, body, 0).rotation.x = Math.PI / 2;
  cyl(head, 0.075, 0.02, 0, 0.84, 0.73, body).rotation.x = Math.PI / 2;
  box(tail, 0.12, 0.07, 0.03, 0.46, 0.62, -1.34, body);
  box(tail, 0.12, 0.07, 0.03, -0.46, 0.62, -1.34, body);
  box(paint, 0.22, 0.06, 0.72, 0.625, 0.665, -0.975, body); // rear fenders
  box(paint, 0.22, 0.06, 0.72, -0.625, 0.665, -0.975, body);

  const handlebar = new THREE.Group();
  handlebar.name = 'handlebar';
  handlebar.position.set(0, 0.98, 0.4);
  cyl(trim, 0.018, 0.76, 0, 0, 0, handlebar, Math.PI / 2);
  root.add(handlebar);

  const steer = new THREE.Group();
  steer.name = 'steer_pivot';
  steer.position.set(0, 0.66, 0.975);
  root.add(steer);
  const fork = new THREE.Group();
  fork.name = 'fork';
  cyl(trim, 0.02, 0.36, 0.1, -0.18, 0, fork);
  cyl(trim, 0.02, 0.36, -0.1, -0.18, 0, fork);
  box(paint, 0.24, 0.05, 0.72, 0, 0.0, 0, fork); // front fender
  steer.add(fork);

  const makeWheel = (name: string, x: number, y: number, z: number, width: number, parent: THREE.Object3D): THREE.Group => {
    const w = new THREE.Group();
    w.name = name;
    w.position.set(x, y, z);
    cyl(tyre, WHEEL_R, width, 0, 0, 0, w, Math.PI / 2);
    cyl(trim, 0.185, width + 0.012, 0, 0, 0, w, Math.PI / 2);
    for (let k = 0; k < 3; k++) {
      const spoke = box(paint, width + 0.02, 0.32, 0.04, 0, 0, 0, w);
      spoke.rotation.x = (k * Math.PI) / 3;
    }
    parent.add(w);
    return w;
  };
  makeWheel('wheel_front', 0, -0.36, 0, 0.13, steer);
  makeWheel('wheel_rear_L', 0.625, WHEEL_R, -0.975, 0.14, root);
  makeWheel('wheel_rear_R', -0.625, WHEEL_R, -0.975, 0.14, root);

  const marker = (name: string, x: number, y: number, z: number): void => {
    const o = new THREE.Object3D();
    o.name = name;
    o.position.set(x, y, z);
    root.add(o);
  };
  marker('fx_exhaust_L', 0.3, 0.3, -1.36);
  marker('fx_exhaust_R', -0.3, 0.3, -1.36);
  marker('fx_smoke_L', 0.625, 0.02, -0.975);
  marker('fx_smoke_R', -0.625, 0.02, -0.975);
  marker('light_head', 0, 0.84, 0.74);
  marker('cam_hood', 0, 1.2, 0.2);
  return rigFromRoot(root, 'placeholder');
}

/** Makes another car from an existing rig. Materials are cloned per car so liveries and lights are independent. */
export function cloneTukTuk(rig: TukTukRig): TukTukRig {
  if (rig.gloves) throw new Error('cloneTukTuk: toy racers are loaded, not cloned');
  const model = rig.model.clone(true) as THREE.Group;
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map((m) => m.clone()) : mesh.material.clone();
  });
  return rigFromRoot(model, rig.source);
}

/**
 * Cuts the player's car from ~20 draw calls to ~9 by merging each part's opaque primitives into one mesh. The part keeps the
 * material of its largest primitive (tyre for wheels, paint for the body); glass and the emissive lights stay separate.
 */
export function simplifyRig(rig: TukTukRig): void {
  const OPAQUE = new Set(['mat_body', 'mat_canopy', 'mat_trim', 'mat_tyre']);
  const fork = rig.model.getObjectByName('fork');
  const nodes = [rig.body, rig.wheelFront, rig.wheelRL, rig.wheelRR, rig.handlebar, fork].filter((n): n is THREE.Object3D => !!n);
  for (const node of nodes) {
    const meshes: THREE.Mesh[] = [];
    node.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && !Array.isArray(m.material) && OPAQUE.has(m.material.name)) meshes.push(m);
    });
    if (meshes.length < 2) continue;
    const geos = meshes.map((m) => {
      const g = m.geometry.clone();
      m.updateMatrix();
      g.applyMatrix4(m.matrix);
      return g;
    });
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!merged) continue;
    let main = meshes[0]!;
    for (const m of meshes) if (m.geometry.getAttribute('position').count > main.geometry.getAttribute('position').count) main = m;
    const out = new THREE.Mesh(merged, main.material);
    out.castShadow = true;
    const parent = main.parent ?? node;
    for (const m of meshes) m.removeFromParent();
    parent.add(out);
  }
  const mats = new Set<THREE.Material>();
  rig.model.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) mats.add(m.material as THREE.Material);
  });
  rig.materials.length = 0;
  rig.materials.push(...mats);
}

let gltfLoader: GLTFLoader | null = null;
function getLoader(): GLTFLoader {
  if (gltfLoader) return gltfLoader;
  const draco = new DRACOLoader();
  draco.setDecoderPath(new URL('draco/gltf/', document.baseURI).href);
  gltfLoader = new GLTFLoader();
  gltfLoader.setDRACOLoader(draco);
  return gltfLoader;
}

/** Loads the tuk-tuk glTF, or falls back to the code-built placeholder (with a console warning). */
export async function loadTukTuk(): Promise<TukTukRig> {
  try {
    const gltf = await getLoader().loadAsync(new URL('models/tuktuk.glb', document.baseURI).href);
    const root = gltf.scene.getObjectByName('tuktuk');
    if (!root || !(root instanceof THREE.Group || root instanceof THREE.Object3D)) throw new Error('node "tuktuk" not found');
    const holder = new THREE.Group();
    holder.name = 'tuktuk';
    // detach from the loaded scene and re-parent
    root.removeFromParent();
    holder.add(root);
    return rigFromRoot(holder, 'glb');
  } catch (err) {
    console.warn('[tuktuk] using placeholder:', err instanceof Error ? err.message : err);
    return buildPlaceholderTukTuk();
  }
}

/** Loads a toy racer (`models/vehicles/vehicle_<id>.glb`). Throws when the file or its nodes are missing. */
export async function loadVehicle(id: string): Promise<TukTukRig> {
  const gltf = await getLoader().loadAsync(new URL(`models/vehicles/vehicle_${id}.glb`, document.baseURI).href);
  const root = gltf.scene.getObjectByName('vehicle');
  if (!root) throw new Error(`vehicle_${id}.glb has no "vehicle" node`);
  const holder = new THREE.Group();
  holder.name = 'vehicle';
  root.removeFromParent();
  holder.add(root);
  return rigFromVehicleRoot(holder);
}

/** Tints a toy racer's paint (the body swatch is white in the atlas, so the colour is the paint). */
export function applyPaint(rig: TukTukRig, hex: string): void {
  if (rig.paint) rig.paint.color.set(hex);
}

const textureCache = new Map<string, THREE.Texture>();

export async function loadLiveries(): Promise<LiveryInfo[]> {
  try {
    const res = await fetch(new URL('liveries/index.json', document.baseURI).href);
    if (!res.ok) return [];
    return (await res.json()) as LiveryInfo[];
  } catch {
    return [];
  }
}

/** `maxSize` downsamples the atlas (rivals use 1024 px to save GPU memory). */
export async function applyLivery(rig: TukTukRig, livery: LiveryInfo, maxAniso: number, maxSize = 2048): Promise<void> {
  if (rig.source === 'placeholder') {
    for (const m of rig.materials) {
      if (m.name === 'mat_body' && (m as THREE.MeshStandardMaterial).color) (m as THREE.MeshStandardMaterial).color.set(livery.color);
    }
    return;
  }
  const key = `${livery.id}@${maxSize}`;
  let tex = textureCache.get(key);
  if (!tex) {
    const loaded = await new THREE.TextureLoader().loadAsync(new URL(livery.file, document.baseURI).href);
    const img = loaded.image as HTMLImageElement;
    if (img.width > maxSize) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = maxSize;
      canvas.getContext('2d')!.drawImage(img, 0, 0, maxSize, maxSize);
      loaded.dispose();
      tex = new THREE.CanvasTexture(canvas);
    } else {
      tex = loaded;
    }
    tex.flipY = false; // glTF UV convention
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = Math.min(maxSize >= 2048 ? 8 : 4, maxAniso);
    textureCache.set(key, tex);
  }
  for (const m of rig.materials) {
    const mat = m as THREE.MeshStandardMaterial;
    if (mat.map) {
      mat.map = tex;
      mat.needsUpdate = true;
    }
  }
}

/** Smoothed visual-only state (roll, pitch) kept between frames. */
export class TukTukVisual {
  private roll = 0;
  private pitch = 0;
  private strikeKind: 'punch' | 'kick' | null = null;
  private strikeSide = 1;
  private strikeAge = 0;

  constructor(
    readonly rig: TukTukRig,
    private readonly driver: Driver | null = null,
  ) {
    if (driver) {
      // the driver is authored for the default seat position; follow the model's `driver_seat` marker if it has one
      const seat = rig.driverSeat?.position;
      if (seat) driver.group.position.set(seat.x, seat.y - 0.67, seat.z - 0.12);
      rig.model.add(driver.group);
    }
  }

  /** Driverless toy racers: the glove on the struck side slides out of the body and back (a kick swings a bigger one). */
  private updateGloves(g: { L: THREE.Object3D; R: THREE.Object3D }): void {
    const kick = this.strikeKind === 'kick';
    const dur = kick ? 0.5 : 0.32;
    const t = this.strikeKind ? Math.min(1, this.strikeAge / dur) : 0;
    const ease = this.strikeKind ? Math.sin(Math.PI * t) : 0;
    // right of travel = local -X = glove R
    const active = this.strikeSide > 0 ? g.R : g.L;
    for (const glove of [g.L, g.R]) {
      const base = (glove.userData['base'] ??= glove.position.clone()) as THREE.Vector3;
      const on = glove === active && this.strikeKind !== null;
      const sx = glove === g.R ? -1 : 1;
      glove.position.set(base.x + (on ? sx * (kick ? 1.15 : 0.85) * ease : 0), base.y + (on && kick ? -0.12 * ease : 0), base.z + (on ? 0.25 * ease : 0));
      glove.scale.setScalar(on ? 0.01 + (kick ? 1.5 : 1.15) * Math.min(1, ease * 3) : 0.01);
    }
  }

  /** Starts a punch or kick swing (the driver's arm or legs); side +1 = right of travel. */
  strike(kind: 'punch' | 'kick', side: number): void {
    this.strikeKind = kind;
    this.strikeSide = side;
    this.strikeAge = 0;
  }

  /** Places and animates the model from an interpolated sim state. `alpha` blends previous and current step. */
  update(v: VehicleState, alpha: number, dt: number, night: number, groundY = 0, groundPitch = 0): void {
    const r = this.rig;
    const x = v.px + (v.x - v.px) * alpha;
    const z = v.pz + (v.z - v.pz) * alpha;
    const h = lerpAngle(v.ph, v.h, alpha);
    r.root.position.set(x, groundY, z);
    r.root.rotation.order = 'YXZ'; // yaw first, then pitch about the car's own side axis (nose up on a climb)
    r.root.rotation.set(-groundPitch, h, 0);

    const k = 1 - Math.exp(-10 * dt);
    this.roll += (clamp(v.latAccel * 0.006 + v.slip * 0.1, -0.2, 0.2) - this.roll) * k;
    this.pitch += (clamp(-v.longAccel * 0.0022, -0.07, 0.07) - this.pitch) * k;
    r.lean.rotation.z = this.roll;
    r.lean.rotation.x = this.pitch;
    if (this.strikeKind) {
      this.strikeAge += dt;
      const dur = this.strikeKind === 'kick' ? 0.5 : 0.32;
      if (this.strikeAge >= dur) this.strikeKind = null;
      this.driver?.setStrike(this.strikeKind, this.strikeSide, this.strikeAge / (this.strikeKind === 'kick' ? 0.5 : 0.32));
    } else this.driver?.setStrike(null);
    if (r.gloves) this.updateGloves(r.gloves);
    this.driver?.update(v.steer, this.roll);

    const steerAngle = -v.steer * 0.55;
    r.steerPivot.rotation.y = steerAngle;
    if (r.steerPivot2) r.steerPivot2.rotation.y = steerAngle;
    if (r.wheelFront2) r.wheelFront2.rotation.x = v.wheelSpin;
    if (r.handlebar) r.handlebar.rotation.y = steerAngle * 0.9;
    r.wheelFront.rotation.x = v.wheelSpin;
    r.wheelRL.rotation.x = v.wheelSpin;
    r.wheelRR.rotation.x = v.wheelSpin;

    for (const m of r.materials) {
      const e = m as THREE.MeshStandardMaterial;
      if (e.name === 'mat_light_head') e.emissiveIntensity = 0.5 + night * 2.2;
      else if (e.name === 'mat_light_tail') e.emissiveIntensity = 0.5 + night * 1.2 + (v.longAccel < -6 ? 2 : 0);
    }
  }
}

export { WHEEL_R };
