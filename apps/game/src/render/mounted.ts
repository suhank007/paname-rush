import * as THREE from 'three';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { MountedCop } from '@paname/shared';

const MAX_UNITS = 3;

interface Unit {
  root: THREE.Group;
  legs: { FL: THREE.Object3D; FR: THREE.Object3D; BL: THREE.Object3D; BR: THREE.Object3D };
  tail: THREE.Object3D;
  arm: THREE.Object3D;
  head: THREE.Object3D;
  stars: THREE.Mesh[];
  /** Seconds since this unit was stunned (0 while riding). */
  koAge: number;
}

/**
 * The mounted police (tools/blender/build_mounted.py): a rider on a bay horse, up to three at a time. The game's simulation moves them along the
 * edge of the road; here they gallop (legs swing, the body bobs, the tail swishes), the rider raises the gun arm while shooting, and a stunned
 * officer sits with stars circling their helmet while the horse rears: a cartoon, nobody is hurt.
 */
export class Mounted {
  readonly group = new THREE.Group();
  private readonly units: Unit[] = [];

  private constructor(template: THREE.Object3D) {
    const starGeo = new THREE.OctahedronGeometry(0.1);
    const starMat = new THREE.MeshBasicMaterial({ color: 0xffd84a });
    for (let i = 0; i < MAX_UNITS; i++) {
      const root = template.clone(true);
      const find = (n: string): THREE.Object3D => root.getObjectByName(n)!;
      root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) m.castShadow = true;
      });
      const stars = [0, 1, 2].map(() => {
        const s = new THREE.Mesh(starGeo, starMat);
        s.visible = false;
        root.add(s);
        return s;
      });
      root.visible = false;
      this.group.add(root);
      this.units.push({
        root: root as THREE.Group,
        legs: { FL: find('leg_FL'), FR: find('leg_FR'), BL: find('leg_BL'), BR: find('leg_BR') },
        tail: find('tail'),
        arm: find('arm_R'),
        head: find('head_bob'),
        stars,
        koAge: 0,
      });
    }
  }

  /** Loads the model; null when it is missing (the game then simply has no mounted officers). */
  static async load(): Promise<Mounted | null> {
    try {
      const draco = new DRACOLoader();
      draco.setDecoderPath(new URL('draco/gltf/', document.baseURI).href);
      const loader = new GLTFLoader();
      loader.setDRACOLoader(draco);
      const gltf = await loader.loadAsync(new URL('models/police/mounted.glb', document.baseURI).href);
      const node = gltf.scene.getObjectByName('mounted');
      if (!node) throw new Error('node "mounted" not found');
      node.removeFromParent();
      return new Mounted(node);
    } catch (err) {
      console.warn('[mounted] none:', err instanceof Error ? err.message : err);
      return null;
    }
  }

  /** Poses every unit from the simulation's list. `groundAt` gives the road height under a point. */
  update(list: readonly MountedCop[], nowS: number, dt: number, groundAt: (x: number, z: number, ps: number) => number): void {
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i]!;
      const mc = list[i];
      if (!mc || !mc.active) {
        u.root.visible = false;
        continue;
      }
      u.root.visible = true;
      const g = mc.gait;
      const ko = mc.state === 'ko';
      const moving = Math.min(1, mc.speed / 10);
      u.koAge = ko ? u.koAge + dt : 0;
      // a four-beat gallop: the legs swing in pairs, the body bobs twice a stride
      const amp = 0.85 * moving;
      let fl = Math.sin(g) * amp;
      let fr = Math.sin(g + 0.7) * amp;
      let bl = Math.sin(g + Math.PI * 0.95) * amp;
      let br = Math.sin(g + Math.PI * 0.95 + 0.7) * amp;
      let pitch = Math.sin(g * 2) * 0.03 * moving;
      let bob = Math.abs(Math.sin(g)) * 0.07 * moving;
      if (ko) {
        // the horse rears and paws, the rider sits dazed
        const rear = Math.min(1, u.koAge / 0.5);
        pitch = -0.38 * rear + Math.sin(nowS * 7) * 0.04;
        fl = -1.0 + Math.sin(nowS * 9) * 0.25;
        fr = -1.0 + Math.sin(nowS * 9 + 1.3) * 0.25;
        bl = 0.1;
        br = 0.1;
        bob = 0;
      }
      u.legs.FL.rotation.x = fl;
      u.legs.FR.rotation.x = fr;
      u.legs.BL.rotation.x = bl;
      u.legs.BR.rotation.x = br;
      u.tail.rotation.x = 0.35 + Math.sin(g * 1.3) * 0.2 * moving;
      u.tail.rotation.z = Math.sin(nowS * 3 + i) * 0.1;
      u.head.rotation.x = Math.sin(g) * 0.07 * moving - (ko ? 0.2 : 0);
      // the gun arm comes up while the officer shoots
      const aiming = mc.state === 'ride' && (mc.burst > 0 || mc.shootCd > 0.6) ? -1.45 : -0.25;
      u.arm.rotation.x += (aiming - u.arm.rotation.x) * Math.min(1, dt * 14);
      u.root.position.set(mc.x, groundAt(mc.x, mc.z, mc.ps) + bob, mc.z);
      u.root.rotation.set(0, 0, 0);
      u.root.rotation.y = mc.h;
      u.root.rotateX(-pitch); // pitch about the horse's own side axis (a rear when stunned)
      for (let k = 0; k < u.stars.length; k++) {
        const s = u.stars[k]!;
        s.visible = ko;
        if (ko) {
          const a = nowS * 5 + (k * Math.PI * 2) / 3;
          s.position.set(Math.cos(a) * 0.3, 2.95 + Math.sin(a * 2) * 0.04, Math.sin(a) * 0.3);
          s.rotation.y = a * 2;
        }
      }
    }
  }

  dispose(): void {
    this.group.removeFromParent();
  }
}
