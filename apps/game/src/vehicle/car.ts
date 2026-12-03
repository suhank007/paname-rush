import * as THREE from 'three';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { carSpec, clamp, lerpAngle, type CarSpec, type VehicleState } from '@paname/shared';
import { findHeadlamps, makeHeadlights } from '../render/headlights';

/**
 * A car in the scene: the loaded `car` model wrapped in three groups (see docs/ASSET_SPEC.md section 5).
 *   root (placed on the ground, yaw/pitch of the road) > lean (body roll / pitch about ground level) > wheelie (pitch about the rear axle) > model
 * Node names are the contract with tools/blender/build_cars.py: body, steer_pivot_L/R > wheel_front_L/R, wheel_rear_L/R, glove_L/R,
 * siren_L/R (patrol cars only), turret (> muzzle_gun), launcher (> muzzle_rocket), light_head, cam_hood, fx_exhaust_L/R, fx_smoke_L/R. Front is +Z, left is +X, the origin is the ground at the
 * middle of the wheelbase.
 */
export interface CarRig {
  id: string;
  spec: CarSpec;
  root: THREE.Group;
  model: THREE.Object3D;
  lean: THREE.Group;
  /** Pitches the whole car about its rear axle (the 1970 Charger's wheelie). */
  wheelie: THREE.Group;
  body: THREE.Object3D;
  steerPivot: THREE.Object3D;
  steerPivot2: THREE.Object3D;
  wheelFront: THREE.Object3D;
  wheelFront2: THREE.Object3D;
  wheelRL: THREE.Object3D;
  wheelRR: THREE.Object3D;
  exhaust: THREE.Object3D[];
  smoke: THREE.Object3D[];
  lightHead: THREE.Object3D | null;
  camHood: THREE.Object3D | null;
  materials: THREE.Material[];
  /** The tintable paint (`mat_body`) and the second colour (`mat_accent`: stripes, the patrol band). */
  paint: THREE.MeshStandardMaterial | null;
  accent: THREE.MeshStandardMaterial | null;
  gloves: { L: THREE.Object3D; R: THREE.Object3D } | null;
  /** The roof machine gun (yaws towards its target) and the rocket pod, with the points the flashes and the rockets start at. */
  weapons: { turret: THREE.Object3D; launcher: THREE.Object3D; muzzleGun: THREE.Object3D; muzzleRocket: THREE.Object3D; gunFlash: THREE.Mesh; rocketFlash: THREE.Mesh } | null;
  /** The two blue halves of a patrol car's roof bar, each with its own material so they can flash in turn. */
  sirens: { a: THREE.Mesh; b: THREE.Mesh; matA: THREE.MeshStandardMaterial; matB: THREE.MeshStandardMaterial } | null;
  /** Z of the rear axle in model space (negative), and the wheel radii. */
  rearAxleZ: number;
  wheelR: number;
  wheelRRear: number;
}

const optional = (root: THREE.Object3D, name: string): THREE.Object3D | null => root.getObjectByName(name) ?? null;
const required = (root: THREE.Object3D, name: string): THREE.Object3D => {
  const o = root.getObjectByName(name);
  if (!o) throw new Error(`car model is missing required node "${name}" (see docs/ASSET_SPEC.md section 5)`);
  return o;
};

let gltfLoader: GLTFLoader | null = null;
function getLoader(): GLTFLoader {
  if (gltfLoader) return gltfLoader;
  const draco = new DRACOLoader();
  draco.setDecoderPath(new URL('draco/gltf/', document.baseURI).href);
  gltfLoader = new GLTFLoader();
  gltfLoader.setDRACOLoader(draco);
  return gltfLoader;
}

const cache = new Map<string, Promise<THREE.Object3D>>();

/** Loads (once) the glTF of a car and returns its `car` node, to be cloned per use. `lo` is the lighter copy (about 3,800 triangles instead of 8,800) made for phones. */
function loadModel(id: string, lo: boolean): Promise<THREE.Object3D> {
  const key = lo ? `${id}_lo` : id;
  let p = cache.get(key);
  if (!p) {
    p = getLoader()
      .loadAsync(new URL(`models/cars/car_${key}.glb`, document.baseURI).href)
      .then((gltf) => {
        const node = gltf.scene.getObjectByName('car');
        if (!node) throw new Error(`car_${id}.glb has no "car" node`);
        node.removeFromParent();
        return node;
      });
    cache.set(key, p);
  }
  return p;
}

/** The ids whose glTF exists on the server (the sync tool writes models/cars/index.json). */
export async function loadCarIndex(): Promise<Set<string>> {
  try {
    const res = await fetch(new URL('models/cars/index.json', document.baseURI).href);
    if (res.ok) return new Set((await res.json()) as string[]);
  } catch {
    /* none */
  }
  return new Set();
}

function muzzleFlash(radius = 0.09, length = 0.5): THREE.Mesh {
  const g = new THREE.ConeGeometry(radius, length, 6);
  g.rotateX(Math.PI / 2); // tip points along +Z (forwards)
  g.translate(0, 0, length / 2);
  const m = new THREE.MeshBasicMaterial({ color: 0xffd36a, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
  const mesh = new THREE.Mesh(g, m);
  mesh.visible = false;
  return mesh;
}

/**
 * The sky as a reflection map for every car (set by the atmosphere whenever the light changes). Cars keep weak references to nothing: the
 * materials that want it are tagged with `userData.carEnv` (their env-map strength) and registered here, so a new map reaches all of them.
 */
let carEnv: THREE.Texture | null = null;
const carMaterials = new Set<WeakRef<THREE.Material>>();

function applyCarEnv(m: THREE.Material): void {
  const k = m.userData['carEnv'] as number | undefined;
  if (k === undefined) return;
  const s = m as THREE.MeshStandardMaterial;
  if (s.envMap !== carEnv) {
    s.envMap = carEnv;
    s.needsUpdate = true;
  }
  s.envMapIntensity = k;
}

export function setCarEnvironment(tex: THREE.Texture | null): void {
  carEnv = tex;
  for (const ref of carMaterials) {
    const m = ref.deref();
    if (m) applyCarEnv(m);
    else carMaterials.delete(ref);
  }
}

/** Gloss for a car's materials: clearcoated paint (mirrors the sky and the sun), bright chrome, glass that shows the street, a faint sheen on trim. */
function glossy(m: THREE.Material, lo: boolean): THREE.Material {
  const std = m as THREE.MeshStandardMaterial;
  if (!std.isMeshStandardMaterial) return m;
  let out: THREE.Material = m;
  let k: number;
  switch (m.name) {
    case 'mat_body':
    case 'mat_accent': {
      if (!lo) {
        // clearcoat is a second specular layer: the lacquer over the paint
        const p = new THREE.MeshPhysicalMaterial();
        THREE.MeshStandardMaterial.prototype.copy.call(p, std);
        p.clearcoat = 1;
        p.clearcoatRoughness = m.name === 'mat_body' ? 0.07 : 0.18;
        out = p;
      }
      const o = out as THREE.MeshStandardMaterial;
      o.metalness = Math.max(o.metalness, m.name === 'mat_body' ? 0.5 : 0.35);
      o.roughness = Math.min(o.roughness, m.name === 'mat_body' ? 0.26 : 0.3);
      k = 1.15;
      break;
    }
    case 'mat_chrome':
      std.roughness = Math.min(std.roughness, 0.12);
      k = 1.5;
      break;
    case 'mat_glass':
      std.roughness = 0.03;
      std.metalness = 0.55;
      k = 1.7;
      break;
    case 'mat_trim':
      k = 0.35;
      break;
    default:
      return m;
  }
  out.userData['carEnv'] = k;
  carMaterials.add(new WeakRef(out));
  applyCarEnv(out);
  return out;
}

/** Makes a car from its model: clones the nodes and the materials (paint, lights and sirens are per car). */
export async function loadCar(id: string, lo = false): Promise<CarRig> {
  const spec = carSpec(id);
  if (!spec) throw new Error(`unknown car "${id}"`);
  const template = await loadModel(id, lo).catch(() => (lo ? loadModel(id, false) : Promise.reject(new Error(`car_${id}.glb missing`))));
  const model = template.clone(true);
  const materials = new Map<THREE.Material, THREE.Material>();
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    const one = (m: THREE.Material): THREE.Material => {
      let c = materials.get(m);
      if (!c) {
        c = glossy(m.clone(), lo);
        materials.set(m, c);
      }
      return c;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(one) : one(mesh.material);
  });
  const mats = [...materials.values()];
  const byName = (n: string): THREE.MeshStandardMaterial | null => (mats.find((m) => m.name === n) as THREE.MeshStandardMaterial | undefined) ?? null;
  // the glass is the only transparent material; keep it out of the shadow pass
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh && !Array.isArray(mesh.material) && mesh.material.name === 'mat_glass') mesh.castShadow = false;
  });
  const wheelRL = required(model, 'wheel_rear_L');
  const rearAxleZ = wheelRL.position.z;
  const wheelR = spec.wheelR;
  const lean = new THREE.Group();
  lean.name = 'lean';
  const wheelie = new THREE.Group();
  wheelie.name = 'wheelie';
  wheelie.position.set(0, wheelR, rearAxleZ);
  model.position.set(0, -wheelR, -rearAxleZ);
  wheelie.add(model);
  lean.add(wheelie);
  const holder = new THREE.Group();
  holder.add(lean);

  const turret = optional(model, 'turret');
  const launcher = optional(model, 'launcher');
  const muzzleGun = optional(model, 'muzzle_gun');
  const muzzleRocket = optional(model, 'muzzle_rocket');
  let weapons: CarRig['weapons'] = null;
  if (turret && launcher && muzzleGun && muzzleRocket) {
    const gunFlash = muzzleFlash(0.09, 0.5);
    muzzleGun.add(gunFlash);
    const rocketFlash = muzzleFlash(0.2, 0.9);
    (rocketFlash.material as THREE.MeshBasicMaterial).color.set(0xff8a2a);
    muzzleRocket.add(rocketFlash);
    weapons = { turret, launcher, muzzleGun, muzzleRocket, gunFlash, rocketFlash };
  }
  const sL = optional(model, 'siren_L') as THREE.Mesh | null;
  const sR = optional(model, 'siren_R') as THREE.Mesh | null;
  const matA = byName('mat_siren_a');
  const matB = byName('mat_siren_b');
  const gl = optional(model, 'glove_L');
  const gr = optional(model, 'glove_R');
  if (gl) gl.visible = false;
  if (gr) gr.visible = false;
  return {
    id,
    spec,
    root: holder,
    model,
    lean,
    wheelie,
    body: required(model, 'body'),
    steerPivot: required(model, 'steer_pivot_L'),
    steerPivot2: required(model, 'steer_pivot_R'),
    wheelFront: required(model, 'wheel_front_L'),
    wheelFront2: required(model, 'wheel_front_R'),
    wheelRL,
    wheelRR: required(model, 'wheel_rear_R'),
    exhaust: ['fx_exhaust_L', 'fx_exhaust_R'].map((n) => optional(model, n)).filter((o): o is THREE.Object3D => o !== null),
    smoke: ['fx_smoke_L', 'fx_smoke_R'].map((n) => optional(model, n)).filter((o): o is THREE.Object3D => o !== null),
    lightHead: optional(model, 'light_head'),
    camHood: optional(model, 'cam_hood'),
    materials: mats,
    paint: byName('mat_body'),
    accent: byName('mat_accent'),
    gloves: gl && gr ? { L: gl, R: gr } : null,
    weapons,
    sirens: sL && sR && matA && matB ? { a: sL, b: sR, matA, matB } : null,
    rearAxleZ,
    wheelR,
    wheelRRear: spec.wheelR,
  };
}

const FORWARD = new THREE.Vector3();

/** The colour paint goes when it burns: a near-black brown, not pure black, so a scorched car still shows its lines. */
const SCORCH = new THREE.Color(0x1b1512);

/**
 * Wears a car's paint by `d` (0 fresh .. 1 wrecked) from the colour it was given in the garage: darker and sooty, duller, the lacquer going cloudy.
 * The garage colour and the gloss are kept in `userData`, so the wear can come and go without drifting.
 */
function wearPaint(m: THREE.MeshStandardMaterial, d: number): void {
  const u = m.userData as { base?: THREE.Color; rough?: number; coat?: number; wear?: number };
  u.base ??= m.color.clone();
  u.rough ??= m.roughness;
  const phys = m as THREE.MeshPhysicalMaterial;
  if (phys.isMeshPhysicalMaterial) u.coat ??= phys.clearcoat;
  u.wear = d;
  m.color.copy(u.base).lerp(SCORCH, 0.62 * d).multiplyScalar(1 - 0.18 * d);
  m.roughness = Math.min(0.9, u.rough + 0.5 * d);
  if (phys.isMeshPhysicalMaterial) phys.clearcoat = (u.coat ?? 1) * (1 - 0.8 * d);
}

/** Tints a car's paint (the garage's colours); the stripes keep their own colour. Any wear the car has taken stays on the new colour. */
export function applyPaint(rig: CarRig, hex: string): void {
  const p = rig.paint;
  if (!p) return;
  const wear = (p.userData as { wear?: number }).wear ?? 0;
  p.color.set(hex);
  (p.userData as { base?: THREE.Color }).base = p.color.clone();
  wearPaint(p, wear);
}

/** Smoothed visual-only state of one car (roll, pitch, wheelie, guns, sirens, gloves) kept between frames. */
export class CarVisual {
  private roll = 0;
  private pitch = 0;
  private strikeKind: 'punch' | 'kick' | null = null;
  private strikeSide = 1;
  private strikeAge = 0;
  private yaw = 0;
  private firing = false;
  private armed = false;
  private rocketKick = 0;
  private gunYaw = 0;
  private wheelieAngle = 0;
  private wheelieT = -1;
  private siren = false;
  private sirenT = 0;
  /** Wear from fire and bullets, 0 fresh .. 1 wrecked (set a few steps at a time; see `setDamage`). */
  private damage = 0;
  private clock = 0;
  /** Headlight beams and pools of light (high quality only: set before the cars are made). */
  static beamsEnabled = false;
  private readonly beams: THREE.Mesh | null = null;

  constructor(readonly rig: CarRig) {
    if (CarVisual.beamsEnabled) {
      const beams = makeHeadlights(findHeadlamps(rig.root));
      if (beams) {
        rig.lean.add(beams);
        this.beams = beams;
      }
    }
  }

  /**
   * How hurt the car looks, 0 fresh .. 1 wrecked: sooty, dull paint, and the headlamps start to flicker when it is bad. Only touches the materials
   * when the level moves by a visible step.
   */
  setDamage(d: number): void {
    const q = Math.round(clamp(d, 0, 1) * 16) / 16;
    if (q === this.damage) return;
    this.damage = q;
    if (this.rig.paint) wearPaint(this.rig.paint, q);
    const acc = this.rig.accent;
    if (acc) {
      const u = acc.userData as { base?: THREE.Color };
      u.base ??= acc.color.clone();
      acc.color.copy(u.base).lerp(SCORCH, 0.5 * q);
    }
  }

  /** World position just ahead of the windscreen on the bonnet, where an engine would smoke; `reach` is how far forward of the hood camera. */
  bonnetWorld(out: THREE.Vector3, reach = 0.9): THREE.Vector3 {
    const r = this.rig;
    (r.camHood ?? r.body).getWorldPosition(out);
    return out.addScaledVector(FORWARD.set(0, 0, 1).applyQuaternion(r.root.quaternion), reach);
  }

  /** Starts the front-wheels-up launch (only meaningful for a car with `spec.wheelie`). */
  startWheelie(): void {
    if (this.rig.spec.wheelie) this.wheelieT = 0;
  }

  get wheelieAmount(): number {
    return this.wheelieAngle;
  }

  /** The roof bar flashes in turn while `on`. */
  setSiren(on: boolean): void {
    this.siren = on;
  }

  /**
   * The roof weapons: `show` makes the turret and the launcher visible (the player and the police carry them; rivals do not), `gunYaw` is the angle
   * the machine gun points away from the car's heading, `fire` flashes the muzzle.
   */
  setWeapons(show: boolean, gunYaw: number, fire: boolean): void {
    this.armed = show;
    this.gunYaw = gunYaw;
    this.firing = fire;
  }

  /** A rocket leaves the pod: flash and recoil. */
  kickRocket(): void {
    this.rocketKick = 0.16;
  }

  /** World position of a muzzle (for the smoke a shot breathes out). */
  muzzleWorld(which: 'gun' | 'rocket', out: THREE.Vector3): THREE.Vector3 | null {
    const w = this.rig.weapons;
    if (!w) return null;
    (which === 'gun' ? w.muzzleGun : w.muzzleRocket).getWorldPosition(out);
    return out;
  }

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
      glove.visible = on;
      glove.position.set(base.x + (on ? sx * (kick ? 1.25 : 0.95) * ease : 0), base.y + (on && kick ? -0.12 * ease : 0), base.z + (on ? 0.35 * ease : 0));
      glove.scale.setScalar(on ? 0.01 + (kick ? 1.5 : 1.15) * Math.min(1, ease * 3) : 0.01);
    }
  }

  /** Starts a punch or kick swing; side +1 = right of travel. */
  strike(kind: 'punch' | 'kick', side: number): void {
    this.strikeKind = kind;
    this.strikeSide = side;
    this.strikeAge = 0;
  }

  /** Places and animates the model from an interpolated sim state. `alpha` blends previous and current step. */
  update(v: VehicleState, alpha: number, dt: number, night: number, groundY = 0, groundPitch = 0, nowS = 0): void {
    const r = this.rig;
    const x = v.px + (v.x - v.px) * alpha;
    const z = v.pz + (v.z - v.pz) * alpha;
    const h = lerpAngle(v.ph, v.h, alpha);
    r.root.position.set(x, groundY, z);
    r.root.rotation.order = 'YXZ'; // yaw first, then pitch about the car's own side axis (nose up on a climb)
    r.root.rotation.set(-groundPitch, h, 0);

    const k = 1 - Math.exp(-10 * dt);
    // a long, heavy car rolls less than the old toy did: scale by the car's agility
    this.roll += (clamp(v.latAccel * 0.0042 + v.slip * 0.07, -0.14, 0.14) - this.roll) * k;
    this.pitch += (clamp(-v.longAccel * 0.0016, -0.05, 0.05) - this.pitch) * k;
    r.lean.rotation.z = this.roll;
    r.lean.rotation.x = this.pitch;

    // wheelie: rises quickly to ~27 degrees, holds, then settles with a small bounce
    if (this.wheelieT >= 0) {
      this.wheelieT += dt;
      const t = this.wheelieT;
      const peak = 0.47;
      let a: number;
      if (t < 0.28) a = peak * (1 - Math.pow(1 - t / 0.28, 2));
      else if (t < 1.25) a = peak - (t - 0.28) * 0.03;
      else if (t < 1.75) a = (peak - 0.03) * Math.pow(1 - (t - 1.25) / 0.5, 2);
      else if (t < 2.0) a = 0.06 * Math.sin(((t - 1.75) / 0.25) * Math.PI);
      else {
        a = 0;
        this.wheelieT = -1;
      }
      this.wheelieAngle = a;
    } else this.wheelieAngle = 0;
    r.wheelie.rotation.x = -this.wheelieAngle;

    if (this.strikeKind) {
      this.strikeAge += dt;
      if (this.strikeAge >= (this.strikeKind === 'kick' ? 0.5 : 0.32)) this.strikeKind = null;
    }
    if (r.gloves) this.updateGloves(r.gloves);

    const steerAngle = -v.steer * 0.5;
    r.steerPivot.rotation.y = steerAngle;
    r.steerPivot2.rotation.y = steerAngle;
    const spin = (v.wheelSpin * 0.3) / r.wheelR; // wheelSpin counts distance over a 0.3 m wheel
    r.wheelFront.rotation.x = spin;
    r.wheelFront2.rotation.x = spin;
    r.wheelRL.rotation.x = spin;
    r.wheelRR.rotation.x = spin;

    // the roof weapons: the turret swings to where it is firing; flashes while it fires; the pod kicks back when a rocket leaves
    if (r.weapons) {
      const w = r.weapons;
      w.turret.visible = this.armed;
      w.launcher.visible = this.armed;
      if (this.armed) {
        const target = clamp(this.gunYaw, -0.9, 0.9);
        this.yaw += (target - this.yaw) * (1 - Math.exp(-16 * dt));
        w.turret.rotation.y = this.yaw;
        w.gunFlash.visible = this.firing && Math.random() < 0.85;
        if (w.gunFlash.visible) w.gunFlash.scale.set(0.8 + Math.random() * 0.6, 0.8 + Math.random() * 0.6, 0.6 + Math.random() * 1.1);
        this.rocketKick = Math.max(0, this.rocketKick - dt);
        w.rocketFlash.visible = this.rocketKick > 0.04;
        w.rocketFlash.scale.setScalar(0.8 + this.rocketKick * 4);
        const back = this.rocketKick > 0 ? this.rocketKick * 1.2 : 0;
        w.launcher.position.z = (w.launcher.userData['z0'] ??= w.launcher.position.z) - back * 0.12;
      }
    }
    if (r.sirens) {
      this.sirenT += dt;
      const on = this.siren;
      const phase = Math.floor((nowS || this.sirenT) * 6) % 2 === 0;
      r.sirens.matA.emissiveIntensity = on ? (phase ? 3 : 0.15) : 0.1;
      r.sirens.matB.emissiveIntensity = on ? (phase ? 0.15 : 3) : 0.1;
    }

    this.clock += dt;
    // a badly hurt car's headlamps stutter
    const stutter = this.damage > 0.55 && Math.sin(this.clock * 41) * Math.sin(this.clock * 13.7) > 0.55 ? 0.15 : 1;
    if (this.beams) this.beams.visible = night > 0.15 && stutter === 1;
    for (const m of r.materials) {
      const e = m as THREE.MeshStandardMaterial;
      if (e.name === 'mat_light_head') e.emissiveIntensity = (0.5 + night * 2.2) * stutter;
      else if (e.name === 'mat_light_tail') e.emissiveIntensity = 0.5 + night * 1.2 + (v.longAccel < -6 ? 2 : 0);
    }
  }
}

/** Seven rival cars for a race: the garage cars the player did not pick, in an order that depends on the seed. */
export function rivalRoster(playerCar: string, seed: number, all: readonly string[]): string[] {
  const others = all.filter((c) => c !== playerCar);
  // a small deterministic shuffle (no dependency on the sim's RNG)
  let s = (seed * 2654435761) >>> 0;
  const next = (): number => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = others.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [others[i], others[j]] = [others[j]!, others[i]!];
  }
  return others.slice(0, 7);
}
