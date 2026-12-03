import * as THREE from 'three';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { BikerCop } from '@paname/shared';

const MAX_UNITS = 3;
const BEAM_SEGS = 12;

interface Lamp {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  kind: 'blue' | 'red' | 'head' | 'taser';
}

interface Unit {
  root: THREE.Group;
  lean: THREE.Object3D;
  fork: THREE.Object3D;
  wheelF: THREE.Object3D;
  wheelR: THREE.Object3D;
  tip: THREE.Object3D;
  lamps: Lamp[];
  stars: THREE.Mesh[];
}

const BLUE_ON = new THREE.Color(0.35, 1.0, 3.4);
const BLUE_OFF = new THREE.Color(0.02, 0.06, 0.2);
const RED_ON = new THREE.Color(3.4, 0.2, 0.18);
const RED_OFF = new THREE.Color(0.2, 0.02, 0.02);
const HEAD = new THREE.Color(2.6, 2.4, 1.8);
const TASER_ON = new THREE.Color(0.6, 2.8, 3.6);

/**
 * The police motorcycle officers (tools/blender/build_bikers.py, after the owner's "Paris-Moto-Street" render): up to three at a time. The game's
 * simulation (BikerCop) rides them along the road; here the wheels spin, the fork steers, the bike leans into turns, the beacon lights flash blue
 * and red, a taser beam crackles from the nose to the car it is zapping, and a bike that has been hit slides over with stars circling the rider.
 * A cartoon: nobody is hurt.
 */
export class Bikers {
  readonly group = new THREE.Group();
  private readonly units: Unit[] = [];
  private readonly beams: THREE.InstancedMesh;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  private readonly d = new THREE.Vector3();
  private readonly perp = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly z = new THREE.Vector3(0, 0, 1);
  private readonly s = new THREE.Vector3();
  private readonly pts: THREE.Vector3[] = Array.from({ length: BEAM_SEGS + 1 }, () => new THREE.Vector3());

  private constructor(template: THREE.Object3D) {
    const starGeo = new THREE.OctahedronGeometry(0.11);
    const starMat = new THREE.MeshBasicMaterial({ color: 0xffd84a });
    for (let i = 0; i < MAX_UNITS; i++) {
      const root = template.clone(true);
      const find = (n: string): THREE.Object3D => root.getObjectByName(n)!;
      const lamps: Lamp[] = [];
      root.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        if (o.name.startsWith('lamp_')) {
          const n = o.name;
          const kind: Lamp['kind'] = n === 'lamp_FL' || n === 'lamp_RL' ? 'blue' : n === 'lamp_FR' || n === 'lamp_RR' ? 'red' : n === 'lamp_taser' ? 'taser' : 'head';
          const mat = new THREE.MeshBasicMaterial({ color: kind === 'head' ? HEAD : kind === 'taser' ? TASER_ON : BLUE_OFF, toneMapped: false });
          mesh.material = mat;
          lamps.push({ mesh, mat, kind });
        } else {
          mesh.castShadow = true;
        }
      });
      const stars = [0, 1, 2].map(() => {
        const s = new THREE.Mesh(starGeo, starMat);
        s.visible = false;
        root.add(s);
        return s;
      });
      root.visible = false;
      this.group.add(root);
      this.units.push({ root: root as THREE.Group, lean: find('lean'), fork: find('fork'), wheelF: find('wheel_F'), wheelR: find('wheel_R'), tip: find('taser_tip'), lamps, stars });
    }
    // the taser beams: a chain of thin bright boxes per unit, re-laid every frame into a jagged line
    const geo = new THREE.BoxGeometry(0.085, 0.085, 1);
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.7, 2.9, 4.2), toneMapped: false, depthWrite: false, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending });
    this.beams = new THREE.InstancedMesh(geo, mat, MAX_UNITS * BEAM_SEGS);
    this.beams.frustumCulled = false;
    this.beams.count = 0;
    this.beams.renderOrder = 8;
    this.group.add(this.beams);
  }

  /** Loads the model; null when it is missing (the game then simply has no police bikers on screen). */
  static async load(): Promise<Bikers | null> {
    try {
      const draco = new DRACOLoader();
      draco.setDecoderPath(new URL('draco/gltf/', document.baseURI).href);
      const loader = new GLTFLoader();
      loader.setDRACOLoader(draco);
      const gltf = await loader.loadAsync(new URL('models/police/bike.glb', document.baseURI).href);
      const node = gltf.scene.getObjectByName('bike');
      if (!node) throw new Error('node "bike" not found');
      node.removeFromParent();
      return new Bikers(node);
    } catch (err) {
      console.warn('[bikers] none:', err instanceof Error ? err.message : err);
      return null;
    }
  }

  /**
   * Poses every unit from the simulation's list. `groundAt` gives the road height under a point; `target` is the car being zapped (the player's), used for
   * the end of the beam. Returns how many beams are live, so the game can add the crackle and the sparks.
   */
  update(list: readonly BikerCop[], nowS: number, dt: number, groundAt: (x: number, z: number, ps: number) => number, target: { x: number; y: number; z: number }): number {
    let beams = 0;
    let seg = 0;
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i]!;
      const bk = list[i];
      if (!bk || !bk.active) {
        u.root.visible = false;
        continue;
      }
      u.root.visible = true;
      const ko = bk.state === 'ko';
      const y = groundAt(bk.x, bk.z, bk.ps);
      u.root.position.set(bk.x, y, bk.z);
      u.root.rotation.set(0, bk.h, 0);
      // a hit bike goes over onto its right side and slides; a riding one leans into the turn
      u.lean.rotation.z = bk.roll * (1 - bk.fall) + bk.fall * 1.38;
      u.lean.position.y = bk.fall * 0.05;
      u.fork.rotation.y = ko ? Math.sin(nowS * 9 + i) * 0.35 * bk.fall : -bk.roll * 0.5;
      u.wheelF.rotation.x = bk.wheel;
      u.wheelR.rotation.x = bk.wheel;
      const flip = Math.floor(nowS * 7 + i) % 2 === 0;
      for (const l of u.lamps) {
        if (l.kind === 'blue') l.mat.color.copy(flip ? BLUE_ON : BLUE_OFF);
        else if (l.kind === 'red') l.mat.color.copy(flip ? RED_OFF : RED_ON);
        else if (l.kind === 'taser') l.mat.color.copy(bk.zap > 0 ? TASER_ON : BLUE_OFF);
      }
      for (let k = 0; k < u.stars.length; k++) {
        const s = u.stars[k]!;
        s.visible = ko;
        if (ko) {
          const ang = nowS * 5 + (k * Math.PI * 2) / 3;
          s.position.set(Math.cos(ang) * 0.34 - 0.3, 2.35 + Math.sin(ang * 2) * 0.05, Math.sin(ang) * 0.34);
          s.rotation.y = ang * 2;
        }
      }
      if (bk.zap > 0 && seg + BEAM_SEGS <= this.beams.instanceMatrix.count) {
        u.root.updateMatrixWorld(true);
        u.tip.getWorldPosition(this.a);
        this.b.set(target.x, target.y + 0.55, target.z);
        seg = this.lay(seg, nowS + i * 3.1, bk.zap);
        beams++;
      }
    }
    this.beams.count = seg;
    this.beams.instanceMatrix.needsUpdate = true;
    void dt;
    return beams;
  }

  /** Lays one jagged beam from `a` to `b` into the instance buffer, starting at slot `from`; returns the next free slot. */
  private lay(from: number, t: number, zap: number): number {
    const { a, b, d, perp, up, q, m, s, pts } = this;
    d.subVectors(b, a);
    const len = d.length();
    if (len < 0.2) return from;
    d.divideScalar(len);
    perp.crossVectors(d, up).normalize();
    // the crackle: the kinks jump about ten times a second; the whole arc thins out as the zap runs down
    const step = Math.floor(t * 18);
    const amp = 0.45 * Math.min(1, zap * 2.2 + 0.25);
    for (let k = 0; k <= BEAM_SEGS; k++) {
      const f = k / BEAM_SEGS;
      const edge = Math.sin(Math.PI * f);
      const r1 = Math.sin(step * 12.9898 + k * 78.233) * 43758.5453;
      const r2 = Math.sin(step * 4.1414 + k * 12.9898) * 24634.6345;
      const j1 = (r1 - Math.floor(r1)) * 2 - 1;
      const j2 = (r2 - Math.floor(r2)) * 2 - 1;
      pts[k]!.copy(a).addScaledVector(d, len * f).addScaledVector(perp, j1 * amp * edge).addScaledVector(up, j2 * amp * 0.7 * edge);
    }
    let n = from;
    for (let k = 0; k < BEAM_SEGS; k++) {
      const p0 = pts[k]!;
      const p1 = pts[k + 1]!;
      d.subVectors(p1, p0);
      const l = d.length();
      if (l < 1e-4) continue;
      d.divideScalar(l);
      q.setFromUnitVectors(this.z, d);
      s.set(1, 1, l * 1.06);
      m.compose(this.pointMid(p0, p1), q, s);
      this.beams.setMatrixAt(n++, m);
    }
    return n;
  }

  private readonly mid = new THREE.Vector3();
  private pointMid(p0: THREE.Vector3, p1: THREE.Vector3): THREE.Vector3 {
    return this.mid.addVectors(p0, p1).multiplyScalar(0.5);
  }

  /** For tests and the QA tools: world positions (x, y, z, heading) of the riders on screen. */
  spots(list: readonly BikerCop[], groundAt: (x: number, z: number, ps: number) => number): Array<[number, number, number, number]> {
    return list.filter((b) => b.active).map((b): [number, number, number, number] => [b.x, groundAt(b.x, b.z, b.ps), b.z, b.h]);
  }

  dispose(): void {
    this.group.removeFromParent();
  }
}
