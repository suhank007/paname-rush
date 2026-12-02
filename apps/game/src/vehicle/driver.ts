import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Rng } from '@paname/shared';

export interface DriverStyle {
  shirt: number;
  skin: number;
  hat: 'beret' | 'cap' | 'beanie' | 'none';
  hatColor: number;
  stripes: boolean;
  moustache: boolean;
  /** Bare-headed drivers: hair colour, and a ponytail. */
  hairColor?: number;
  ponytail?: boolean;
  /** Round sunglasses, a beard, and a scarf (colour). */
  shades?: boolean;
  beard?: boolean;
  scarf?: number;
}

const SKINS = [0xf1c9a5, 0xe0ac86, 0xc68642, 0x8d5524, 0x6b4226];
const SHIRTS = [0xd94f4f, 0x3a7bd5, 0x3fa66b, 0xe8b93b, 0x8e5bd9, 0xe97b2b, 0x2fb5b5, 0xcf5c9a];
const HATS = [0x1d2a4a, 0xa6322b, 0x2f4f3e, 0x2a2a2a, 0x7a5a32];

/** The three drivers drawn on the people sheet (docs/CITY_KIT_PROMPTS.md "E2"): a flat cap and sailor shirt, a ponytail with round sunglasses and a racing jacket, a beard with a beanie and a long scarf. */
export const SIGNATURE_STYLES: readonly DriverStyle[] = [
  { shirt: 0xffffff, skin: 0xe0ac86, hat: 'cap', hatColor: 0x6b6b4a, stripes: true, moustache: false },
  { shirt: 0xc8362b, skin: 0xe8b08a, hat: 'none', hatColor: 0, stripes: false, moustache: false, hairColor: 0x4a2f20, ponytail: true, shades: true },
  { shirt: 0x5c7a45, skin: 0xc68642, hat: 'beanie', hatColor: 0xb4532a, stripes: false, moustache: false, beard: true, scarf: 0xefe6cf },
];

export function randomDriverStyle(rng: Rng): DriverStyle {
  // half the rivals are one of the three designed characters (in a random skin tone and jacket), the rest are mixed-and-matched
  if (rng.next() < 0.5) {
    const base = rng.pick(SIGNATURE_STYLES);
    return { ...base, skin: rng.pick(SKINS), shirt: base.stripes ? base.shirt : rng.pick(SHIRTS) };
  }
  const r = rng.next();
  return {
    shirt: rng.pick(SHIRTS),
    skin: rng.pick(SKINS),
    hat: r < 0.4 ? 'beret' : r < 0.7 ? 'cap' : 'none',
    hatColor: rng.pick(HATS),
    stripes: rng.next() < 0.3,
    moustache: rng.next() < 0.4,
  };
}

/** The player: red beret and a Breton-striped shirt. */
export const PLAYER_STYLE: DriverStyle = { shirt: 0xffffff, skin: 0xe0ac86, hat: 'beret', hatColor: 0xb3202a, stripes: true, moustache: false };

function stripeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 32;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f4f1e8';
  g.fillRect(0, 0, 32, 32);
  g.fillStyle = '#1f3a6e';
  for (let y = 0; y < 32; y += 8) g.fillRect(0, y, 32, 4);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1, 2);
  return t;
}

// geometry constants in tuk-tuk space (front = +Z)
const SHOULDER_X = 0.2;
const SHOULDER_Y = 1.12;
const SHOULDER_Z = 0.1;
const BAR_POS = new THREE.Vector3(0, 0.98, 0.4);
const GRIP_X = 0.33;
const HEAD_POS = new THREE.Vector3(0, 1.36, 0.1);

interface Piece {
  geo: THREE.BufferGeometry;
  color: THREE.Color;
  matrix: THREE.Matrix4;
}

const piece = (geo: THREE.BufferGeometry, color: number, pos: [number, number, number], rot: [number, number, number] = [0, 0, 0], scale: [number, number, number] = [1, 1, 1]): Piece => ({
  geo,
  color: new THREE.Color(color),
  matrix: new THREE.Matrix4().compose(new THREE.Vector3(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(...scale)),
});

/** Merges pieces into one vertex-coloured geometry (no UVs), applying each piece's matrix. */
function mergePieces(pieces: Piece[]): THREE.BufferGeometry {
  const geos = pieces.map((p) => {
    const g = p.geo.clone();
    g.deleteAttribute('uv');
    g.applyMatrix4(p.matrix);
    const n = g.getAttribute('position').count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      col[i * 3] = p.color.r;
      col[i * 3 + 1] = p.color.g;
      col[i * 3 + 2] = p.color.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return g;
  });
  const merged = mergeGeometries(geos, false);
  for (const g of geos) g.dispose();
  if (!merged) throw new Error('driver geometry merge failed');
  return merged;
}

function legPieces(): Piece[] {
  const trousers = 0x2b3550;
  const out: Piece[] = [];
  for (const sx of [-1, 1]) {
    out.push(piece(new THREE.BoxGeometry(0.15, 0.14, 0.34), trousers, [sx * 0.1, 0.74, 0.27]));
    out.push(piece(new THREE.BoxGeometry(0.13, 0.36, 0.13), trousers, [sx * 0.1, 0.55, 0.43]));
    out.push(piece(new THREE.BoxGeometry(0.14, 0.07, 0.24), 0x1a1a1a, [sx * 0.1, 0.4, 0.48]));
  }
  return out;
}

/** Head pieces in head-local space (origin at the centre of the skull). */
function headPieces(style: DriverStyle): Piece[] {
  const out: Piece[] = [piece(new THREE.SphereGeometry(0.14, 14, 12), style.skin, [0, 0, 0])];
  if (style.shades) {
    // round sunglasses: two dark discs and a bridge
    for (const sx of [-1, 1]) out.push(piece(new THREE.CylinderGeometry(0.043, 0.043, 0.02, 12), 0x111111, [sx * 0.058, 0.02, 0.13], [Math.PI / 2, 0, 0]));
    out.push(piece(new THREE.BoxGeometry(0.06, 0.012, 0.012), 0x111111, [0, 0.025, 0.135]));
  } else {
    for (const sx of [-1, 1]) out.push(piece(new THREE.SphereGeometry(0.02, 6, 6), 0x111111, [sx * 0.05, 0.02, 0.13]));
  }
  out.push(piece(new THREE.ConeGeometry(0.025, 0.05, 6), style.skin, [0, -0.01, 0.145], [Math.PI / 2, 0, 0]));
  if (style.moustache) out.push(piece(new THREE.BoxGeometry(0.1, 0.022, 0.03), 0x2a1b10, [0, -0.055, 0.13]));
  if (style.beard) out.push(piece(new THREE.SphereGeometry(0.115, 10, 8), 0x3a2618, [0, -0.07, 0.035], [0, 0, 0], [1, 0.8, 1]));
  if (style.scarf !== undefined) {
    out.push(piece(new THREE.CylinderGeometry(0.135, 0.145, 0.075, 12), style.scarf, [0, -0.17, 0]));
    out.push(piece(new THREE.BoxGeometry(0.07, 0.3, 0.03), style.scarf, [0.07, -0.3, -0.12], [0.1, 0, -0.08])); // the long end
  }
  if (style.hat === 'beret') {
    out.push(piece(new THREE.CylinderGeometry(0.17, 0.15, 0.06, 16), style.hatColor, [0.02, 0.135, 0], [0, 0, -0.12]));
    out.push(piece(new THREE.CylinderGeometry(0.01, 0.01, 0.03, 6), style.hatColor, [0.02, 0.18, 0]));
  } else if (style.hat === 'cap') {
    out.push(piece(new THREE.SphereGeometry(0.145, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), style.hatColor, [0, 0.03, 0]));
    out.push(piece(new THREE.BoxGeometry(0.17, 0.015, 0.1), style.hatColor, [0, 0.05, 0.145]));
  } else if (style.hat === 'beanie') {
    out.push(piece(new THREE.SphereGeometry(0.15, 12, 9, 0, Math.PI * 2, 0, Math.PI / 2), style.hatColor, [0, 0.03, -0.005])); // knitted crown
    out.push(piece(new THREE.CylinderGeometry(0.153, 0.153, 0.05, 12), style.hatColor, [0, 0.045, -0.005])); // rolled brim
    out.push(piece(new THREE.SphereGeometry(0.035, 8, 6), 0xefe6cf, [0, 0.18, -0.005])); // pom-pom
  } else {
    out.push(piece(new THREE.SphereGeometry(0.145, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), style.hairColor ?? 0x3a2a1a, [0, 0.02, -0.01]));
    if (style.ponytail) out.push(piece(new THREE.CylinderGeometry(0.035, 0.05, 0.26, 7), style.hairColor ?? 0x3a2a1a, [0, -0.04, -0.2], [-0.55, 0, 0]));
  }
  return out;
}

const TORSO = { pos: [0, 0.96, 0.08] as [number, number, number], rot: [0.12, 0, 0] as [number, number, number], scale: [1.15, 1, 0.78] as [number, number, number] };

/**
 * A static, single-mesh driver (vertex colours, no UVs) for the instanced rival fleet: the whole seated figure in
 * tuk-tuk space with arms resting on the handlebar. One draw call per variant for any number of cars.
 */
export function bakeStaticDriver(style: DriverStyle): THREE.BufferGeometry {
  const pieces: Piece[] = [];
  pieces.push(piece(new THREE.CapsuleGeometry(0.17, 0.24, 4, 10), style.stripes ? 0xdadfe8 : style.shirt, TORSO.pos, TORSO.rot, TORSO.scale));
  pieces.push(...legPieces());
  for (const p of headPieces(style)) {
    const m = new THREE.Matrix4().makeTranslation(HEAD_POS.x, HEAD_POS.y, HEAD_POS.z).multiply(p.matrix);
    pieces.push({ ...p, matrix: m });
  }
  for (const side of [1, -1]) {
    const shoulder = new THREE.Vector3(side * SHOULDER_X, SHOULDER_Y, SHOULDER_Z);
    const hand = new THREE.Vector3(BAR_POS.x + side * GRIP_X, BAR_POS.y, BAR_POS.z);
    const dir = new THREE.Vector3().subVectors(hand, shoulder);
    const len = dir.length();
    const mid = shoulder.clone().addScaledVector(dir, 0.5);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    const e = new THREE.Euler().setFromQuaternion(q);
    pieces.push(piece(new THREE.CylinderGeometry(0.04, 0.035, 1, 8), style.stripes ? 0xdadfe8 : style.shirt, [mid.x, mid.y, mid.z], [e.x, e.y, e.z], [1, len, 1]));
  }
  const geo = mergePieces(pieces);
  for (const p of pieces) p.geo.dispose();
  return geo;
}

/**
 * The player's animated seated driver: 5 draw calls (torso, legs, head, two arms). Built in code: no external asset.
 * `update` turns the head and moves the arms with the handlebar.
 */
export class Driver {
  readonly group = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly torso: THREE.Mesh;
  private readonly legPivot = new THREE.Group();
  private readonly arms: THREE.Mesh[] = [];
  /** Melee pose in progress: kind, side (+1 = right of travel) and progress 0..1. */
  private strikeKind: 'punch' | 'kick' | null = null;
  private strikeSide = 1;
  private strikeT = 0;
  private readonly shoulder = [new THREE.Vector3(SHOULDER_X, SHOULDER_Y, SHOULDER_Z), new THREE.Vector3(-SHOULDER_X, SHOULDER_Y, SHOULDER_Z)];
  private readonly hand = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly disposables: Array<{ dispose(): void }> = [];

  constructor(style: DriverStyle) {
    this.group.name = 'driver';
    const own = <T extends { dispose(): void }>(o: T): T => {
      this.disposables.push(o);
      return o;
    };
    const vertexMat = own(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }));
    const shirtMap = style.stripes ? own(stripeTexture()) : null;
    const shirtMat = own(new THREE.MeshStandardMaterial({ color: style.stripes ? 0xffffff : style.shirt, map: shirtMap, roughness: 0.85 }));

    // torso leaning slightly forward (own mesh so the Breton stripes can use a texture)
    this.torso = new THREE.Mesh(own(new THREE.CapsuleGeometry(0.17, 0.24, 4, 10)), shirtMat);
    this.torso.position.set(...TORSO.pos);
    this.torso.rotation.set(...TORSO.rot);
    this.torso.scale.set(...TORSO.scale);
    this.torso.castShadow = true;
    this.group.add(this.torso);

    const legs = new THREE.Mesh(own(mergePieces(legPieces())), vertexMat);
    legs.castShadow = true;
    // legs hang from a hip pivot so a kick swings them from the hip
    this.legPivot.position.set(0, 0.72, 0.05);
    legs.position.set(0, -0.72, -0.05);
    this.legPivot.add(legs);
    this.group.add(this.legPivot);

    this.head.position.copy(HEAD_POS);
    const headMesh = new THREE.Mesh(own(mergePieces(headPieces(style))), vertexMat);
    headMesh.castShadow = true;
    this.head.add(headMesh);
    this.group.add(this.head);

    const armGeo = own(new THREE.CylinderGeometry(0.04, 0.035, 1, 8));
    for (let i = 0; i < 2; i++) {
      const arm = new THREE.Mesh(armGeo, shirtMat);
      arm.castShadow = true;
      this.arms.push(arm);
      this.group.add(arm);
    }
    this.update(0, 0);
  }

  /** Starts / updates a melee pose; `t` runs 0..1 over the swing, null ends it. */
  setStrike(kind: 'punch' | 'kick' | null, side = 1, t = 0): void {
    this.strikeKind = kind;
    this.strikeSide = side >= 0 ? 1 : -1;
    this.strikeT = t;
  }

  /** `steer` in -1..1 (+ right), `roll` in radians. */
  update(steer: number, roll: number): void {
    this.head.rotation.y = -steer * 0.4;
    this.head.rotation.z = -roll * 0.5;
    this.torso.rotation.z = roll * 0.4;
    if (this.strikeKind === 'kick') {
      const ease = Math.sin(Math.PI * Math.min(1, this.strikeT));
      this.legPivot.rotation.set(-1.0 * ease, 0, -this.strikeSide * 0.9 * ease);
    } else this.legPivot.rotation.set(0, 0, 0);
    const barAngle = -steer * 0.55 * 0.9;
    const cos = Math.cos(barAngle);
    const sin = Math.sin(barAngle);
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? 1 : -1;
      this.hand.set(BAR_POS.x + side * GRIP_X * cos, BAR_POS.y, BAR_POS.z - side * GRIP_X * sin);
      const s = this.shoulder[i]!;
      this.dir.subVectors(this.hand, s);
      // the punching arm (right of travel = local -X = arm 1) reaches out sideways and forward
      const punchArm = this.strikeKind === 'punch' && i === (this.strikeSide > 0 ? 1 : 0);
      if (punchArm) {
        const ease = Math.sin(Math.PI * Math.min(1, this.strikeT));
        this.hand.set(s.x - this.strikeSide * 0.8 * ease, s.y - 0.05, s.z + 0.25 * ease + 0.15);
        this.dir.subVectors(this.hand, s);
      }
      const arm = this.arms[i]!;
      arm.position.copy(s).addScaledVector(this.dir, 0.5);
      arm.scale.set(1, this.dir.length(), 1);
      arm.quaternion.setFromUnitVectors(this.up, this.dir.normalize());
    }
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}
