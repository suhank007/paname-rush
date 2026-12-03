import * as THREE from 'three';
import { makeSample, type Systems, type Track, type VehicleState } from '@paname/shared';
import type { Quality } from '../core/config';
import { mergeParts } from '../world/merge';
import type { PedId, PedKit } from '../world/props';
import { Particles } from './particles';

const PED_TINTS = [0xffd0d0, 0xd0e4ff, 0xfff1b8, 0xd7f2c8, 0xf3d0ff, 0xffe0c0, 0xcfd8dc, 0xffb8a8];
/** Character models drawn on each quality level: each is one more draw call, so phones get four with clearly different shapes. */
const PED_HIGH: PedId[] = ['businessman', 'grandma', 'tourist', 'jogger', 'student', 'artist', 'waiter', 'child'];
const PED_LOW: PedId[] = ['businessman', 'grandma', 'jogger', 'child'];
const WHITE = new THREE.Color(0xffffff);
const MAX_BOLTS = 24;
const MAX_LASERS = 24;
const MAX_TRACERS = 64;
const MAX_ROCKETS = 6;
const MAX_STARS = 60;
const MAX_BOOMS = 6;
const MAX_SIRENS = 8;

interface Boom {
  x: number;
  y: number;
  z: number;
  age: number;
}

/**
 * Everything the Phase 5 systems put in the world, each kind in ONE instanced draw call: pedestrians, projectiles, ammo
 * crates, cartoon stars over knocked-out pedestrians and spun-out cars, firework bursts and police sirens.
 * All cartoon: nobody is hurt; a knocked-out pedestrian lies down with stars circling, then gets up.
 */
export class Actors {
  readonly group = new THREE.Group();
  /** One instanced mesh per character model (a single code-built figure when the models are missing). */
  private readonly peds: THREE.InstancedMesh[] = [];
  private pedSlots: number[] = [];
  private readonly pedCap: number;
  private readonly bolts: THREE.InstancedMesh;
  /** The police bikers' laser bolts: long, thin and bright blue-white. */
  private readonly lasers: THREE.InstancedMesh;
  private readonly rockets: THREE.InstancedMesh;
  private readonly copRockets: THREE.InstancedMesh;
  private readonly rivalRockets: THREE.InstancedMesh;
  /** Smoke, fire, sparks, stars and debris of the weapons. */
  readonly fx: Particles;
  private frameNo = 0;
  /** Machine-gun tracers (the player's, warm yellow) and the police's (orange-red): thin streaks along the bullet's flight. */
  private readonly tracers: THREE.InstancedMesh;
  private readonly copTracers: THREE.InstancedMesh;
  private readonly crates: THREE.InstancedMesh;
  private readonly booms: THREE.InstancedMesh;
  private readonly sirens: THREE.InstancedMesh;
  private readonly stars: THREE.Points;
  private readonly starPos: Float32Array;
  private readonly disposables: Array<{ dispose(): void }> = [];
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3(1, 1, 1);
  private readonly c = new THREE.Color();
  private readonly tmp = makeSample();
  private readonly burst: Boom[] = [];
  private track: Track | null = null;
  private pedCount = 0;
  private drawRadius = 140;
  private crateCount = 0;

  constructor(quality: Quality, maxPeds = 90, maxCrates = 8, pedKit: PedKit = {}) {
    const own = <T extends { dispose(): void }>(o: T): T => {
      this.disposables.push(o);
      return o;
    };
    const lo = quality === 'low';

    this.pedCap = maxPeds;
    this.drawRadius = lo ? 100 : 140;
    const mat = own(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }));
    const models = (lo ? PED_LOW : PED_HIGH).map((id) => pedKit[id]).filter((g): g is THREE.BufferGeometry => g !== undefined);
    // the Blender characters (tools/blender/build_peds.py), or, without them, one small code-built person
    const templates = models.length > 0 ? models.map((g) => own(g.clone())) : [own(this.fallbackPerson(lo))];
    for (const geo of templates) {
      const mesh = new THREE.InstancedMesh(geo, mat, maxPeds);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.count = 0;
      for (let i = 0; i < maxPeds; i++) mesh.setColorAt(i, this.c.set(PED_TINTS[i % PED_TINTS.length]!));
      this.group.add(mesh);
      this.peds.push(mesh);
    }
    this.pedSlots = this.peds.map(() => 0);

    const boltGeo = own(new THREE.CapsuleGeometry(0.07, 0.7, 2, 6));
    boltGeo.rotateX(Math.PI / 2);
    this.bolts = new THREE.InstancedMesh(boltGeo, own(new THREE.MeshBasicMaterial({ color: 0x66f0ff })), MAX_BOLTS);
    this.bolts.frustumCulled = false;
    this.bolts.count = 0;
    this.group.add(this.bolts);

    const laserGeo = own(new THREE.BoxGeometry(0.1, 0.1, 2.6));
    this.lasers = new THREE.InstancedMesh(laserGeo, own(new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 2.4, 4.0), toneMapped: false })), MAX_LASERS);
    this.lasers.frustumCulled = false;
    this.lasers.count = 0;
    this.group.add(this.lasers);

    const tracerGeo = own(new THREE.BoxGeometry(0.06, 0.06, 2.2));
    this.tracers = new THREE.InstancedMesh(tracerGeo, own(new THREE.MeshBasicMaterial({ color: 0xffe27a })), MAX_TRACERS);
    this.tracers.frustumCulled = false;
    this.tracers.count = 0;
    this.group.add(this.tracers);
    this.copTracers = new THREE.InstancedMesh(tracerGeo, own(new THREE.MeshBasicMaterial({ color: 0xff5a2e })), MAX_TRACERS);
    this.copTracers.frustumCulled = false;
    this.copTracers.count = 0;
    this.group.add(this.copTracers);

    // cartoon rockets: a fat body, a bright nose, three fins, a star on each side and a glowing tail (orange: the player's; blue: the police's)
    const rocketGeo = (body: number, nose: number, ring: number): THREE.BufferGeometry =>
      own(
        mergeParts([
          { geo: new THREE.CylinderGeometry(0.17, 0.17, 0.78, 10), color: body, at: [0, 0, 0], rot: [Math.PI / 2, 0, 0] },
          { geo: new THREE.ConeGeometry(0.17, 0.34, 10), color: nose, at: [0, 0, 0.56], rot: [Math.PI / 2, 0, 0] },
          { geo: new THREE.CylinderGeometry(0.175, 0.175, 0.1, 10), color: ring, at: [0, 0, 0.16], rot: [Math.PI / 2, 0, 0] },
          { geo: new THREE.CylinderGeometry(0.075, 0.075, 0.02, 5), color: 0xffd23a, at: [0.17, 0, -0.1], rot: [0, 0, Math.PI / 2] },
          { geo: new THREE.CylinderGeometry(0.075, 0.075, 0.02, 5), color: 0xffd23a, at: [-0.17, 0, -0.1], rot: [0, 0, Math.PI / 2] },
          { geo: new THREE.BoxGeometry(0.46, 0.04, 0.2), color: nose, at: [0, 0, -0.34] },
          { geo: new THREE.BoxGeometry(0.04, 0.46, 0.2), color: nose, at: [0, 0, -0.34] },
          { geo: new THREE.SphereGeometry(0.15, 6, 4), color: 0xffa31a, at: [0, 0, -0.5] },
        ]),
      );
    const rocketMat = (): THREE.MeshStandardMaterial => own(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, emissive: 0xff7a1a, emissiveIntensity: 0.55 }));
    this.rockets = new THREE.InstancedMesh(rocketGeo(0xe8742a, 0xfff0c8, 0xffffff), rocketMat(), MAX_ROCKETS);
    this.rockets.frustumCulled = false;
    this.rockets.count = 0;
    this.group.add(this.rockets);
    this.copRockets = new THREE.InstancedMesh(rocketGeo(0x2a52d6, 0x2a52d6, 0xffffff), rocketMat(), MAX_ROCKETS);
    this.copRockets.frustumCulled = false;
    this.copRockets.count = 0;
    this.group.add(this.copRockets);
    this.rivalRockets = new THREE.InstancedMesh(rocketGeo(0x2aa84a, 0xffd23a, 0xffffff), rocketMat(), MAX_ROCKETS);
    this.rivalRockets.frustumCulled = false;
    this.rivalRockets.count = 0;
    this.group.add(this.rivalRockets);
    this.fx = new Particles(lo);
    this.group.add(this.fx.group);

    this.crates = new THREE.InstancedMesh(
      own(new THREE.BoxGeometry(0.9, 0.9, 0.9)),
      own(new THREE.MeshStandardMaterial({ color: 0xffc928, emissive: 0xcc6a00, emissiveIntensity: 0.7, roughness: 0.4 })),
      maxCrates,
    );
    this.crates.frustumCulled = false;
    this.crates.count = 0;
    this.group.add(this.crates);

    // firework burst: an expanding additive sphere
    this.booms = new THREE.InstancedMesh(
      own(new THREE.SphereGeometry(1, 10, 8)),
      own(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.42, blending: THREE.AdditiveBlending, depthWrite: false })),
      MAX_BOOMS,
    );
    this.booms.frustumCulled = false;
    this.booms.count = 0;
    this.booms.renderOrder = 6;
    this.group.add(this.booms);

    this.sirens = new THREE.InstancedMesh(own(new THREE.BoxGeometry(0.32, 0.14, 0.2)), own(new THREE.MeshBasicMaterial({ color: 0xffffff })), MAX_SIRENS);
    this.sirens.frustumCulled = false;
    this.sirens.count = 0;
    this.group.add(this.sirens);

    // stars: a yellow star sprite texture on a Points cloud
    const cv = document.createElement('canvas');
    cv.width = cv.height = 64;
    const g = cv.getContext('2d')!;
    g.fillStyle = '#ffd84a';
    g.strokeStyle = '#a86a00';
    g.lineWidth = 3;
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? 29 : 12;
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      g.lineTo(32 + Math.cos(a) * r, 33 + Math.sin(a) * r);
    }
    g.closePath();
    g.fill();
    g.stroke();
    const tex = own(new THREE.CanvasTexture(cv));
    tex.colorSpace = THREE.SRGBColorSpace;
    this.starPos = new Float32Array(MAX_STARS * 3);
    const sg = own(new THREE.BufferGeometry());
    sg.setAttribute('position', new THREE.BufferAttribute(this.starPos, 3));
    sg.setDrawRange(0, 0);
    this.stars = new THREE.Points(sg, own(new THREE.PointsMaterial({ map: tex, size: 0.55, sizeAttenuation: true, transparent: true, alphaTest: 0.25, depthWrite: false })));
    this.stars.frustumCulled = false;
    this.stars.renderOrder = 7;
    this.group.add(this.stars);
  }

  /** A small person from primitives: shirt (tinted per instance), skin, trousers. Used when the character models are missing. */
  private fallbackPerson(lo: boolean): THREE.BufferGeometry {
    return mergeParts([
      { geo: new THREE.CapsuleGeometry(0.2, 0.42, lo ? 2 : 3, lo ? 6 : 8), color: 0xffffff, at: [0, 1.06, 0] },
      { geo: new THREE.SphereGeometry(0.15, lo ? 6 : 8, lo ? 4 : 6), color: 0xe6b894, at: [0, 1.62, 0] },
      { geo: new THREE.BoxGeometry(0.13, 0.62, 0.16), color: 0x2f3a4f, at: [-0.09, 0.31, 0] },
      { geo: new THREE.BoxGeometry(0.13, 0.62, 0.16), color: 0x2f3a4f, at: [0.09, 0.31, 0] },
      { geo: new THREE.BoxGeometry(0.1, 0.5, 0.1), color: 0xffffff, at: [-0.28, 1.0, 0] },
      { geo: new THREE.BoxGeometry(0.1, 0.5, 0.1), color: 0xffffff, at: [0.28, 1.0, 0] },
    ]);
  }

  /** Which character model a pedestrian wears: a hash of its id, so neighbours on the pavement differ. */
  private modelOf(id: number, variant: number): number {
    return ((Math.imul(id + 1, 0x9e3779b1) >>> 0) + variant) % this.peds.length;
  }

  bind(sys: Systems, track: Track): void {
    this.track = track;
    this.pedCount = Math.min(sys.peds.length, this.pedCap);
    this.crateCount = Math.min(sys.crates.length, this.crates.instanceMatrix.count);
    for (const m of this.peds) m.count = 0;
    this.crates.count = this.crateCount;
    this.burst.length = 0;
    this.fx.clear();
  }

  /** A firework burst at a world position (from a `boom` event). */
  addBoom(x: number, z: number): void {
    const cl = this.track?.centerline;
    let y = 1;
    if (cl) {
      // nearest road height is a good enough ground for a flash this big
      let best = Infinity;
      for (let i = 0; i < cl.count; i += 4) {
        const d = (cl.x[i]! - x) ** 2 + (cl.z[i]! - z) ** 2;
        if (d < best) {
          best = d;
          y = cl.y[i]! + 1;
        }
      }
    }
    if (this.burst.length >= MAX_BOOMS) this.burst.shift();
    this.burst.push({ x, y, z, age: 0 });
    this.fx.explosion(x, y, z, y - 1 + 0.1);
  }

  /** `lift` is the road offset above the centreline (0.14 in districts). */
  update(sys: Systems, timeS: number, dt: number, lift: number, cars: readonly VehicleState[], playerY: number): void {
    this.fx.update(dt);
    const track = this.track;
    if (!track) return;
    const cl = track.centerline;
    const { m, q, e, p, s, c, tmp } = this;
    let star = 0;
    const star3 = (cx: number, cy: number, cz: number, radius: number, speed: number, phase: number): void => {
      for (let k = 0; k < 3 && star < MAX_STARS; k++) {
        const a = timeS * speed + phase + (k * Math.PI * 2) / 3;
        this.starPos.set([cx + Math.cos(a) * radius, cy + Math.sin(timeS * 3 + k) * 0.06, cz + Math.sin(a) * radius], star * 3);
        star++;
      }
    };

    // pedestrians: only those near the player are submitted (packed into the first instance slots), so the triangle
    // count stays flat however many people the track has
    const pl = sys.player;
    const r2 = this.drawRadius * this.drawRadius;
    const slots = this.pedSlots;
    slots.fill(0);
    for (let i = 0; i < this.pedCount; i++) {
      const ped = sys.peds[i]!;
      if ((ped.x - pl.x) ** 2 + (ped.z - pl.z) ** 2 > r2) continue;
      const y = cl.at(ped.s, tmp).y + lift;
      let tilt = 0;
      let lift2 = 0;
      let walk = 0;
      if (ped.state === 'ko') {
        // thrown onto the back, then (last 0.6 s) back on their feet
        const back = Math.min(1, ped.timer > 0.6 ? 1 : ped.timer / 0.6);
        const fall = Math.min(1, (4.2 - ped.timer) / 0.18);
        tilt = -Math.PI / 2 * Math.min(back, fall);
        lift2 = 0.2 * Math.min(back, fall);
        star3(ped.x, y + 1.15, ped.z, 0.32, 5.5, i);
      } else {
        walk = Math.abs(Math.sin(timeS * 6 + i * 1.7)) * 0.05;
      }
      e.set(tilt, ped.h, 0, 'YXZ');
      q.setFromEuler(e);
      p.set(ped.x, y + lift2 + walk, ped.z);
      s.set(1, 1, 1);
      m.compose(p, q, s);
      const k = this.modelOf(ped.id, ped.variant);
      this.peds[k]!.setMatrixAt(slots[k]!, m);
      // a gentle tint (towards white) so the characters keep their own colours but no two crowds look alike
      this.peds[k]!.setColorAt(slots[k]!, c.set(PED_TINTS[ped.variant % PED_TINTS.length]!).lerp(WHITE, 0.55));
      slots[k]!++;
    }
    this.peds.forEach((mesh, k) => {
      mesh.count = slots[k]!;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    });

    // projectiles
    let nb = 0;
    let nl = 0;
    let nr = 0;
    let nt = 0;
    let nc = 0;
    let ncr = 0;
    let nrr = 0;
    this.frameNo++;
    for (const b of sys.projectiles) {
      const y = playerY + (b.kind === 'bullet' || b.kind === 'copBullet' || b.kind === 'laser' ? 0.95 : 1.2);
      e.set(0, Math.atan2(b.vx, b.vz), 0);
      q.setFromEuler(e);
      p.set(b.x, y, b.z);
      m.compose(p, q, s.set(1, 1, 1));
      if (b.kind === 'blaster') {
        if (nb < MAX_BOLTS) this.bolts.setMatrixAt(nb++, m);
      } else if (b.kind === 'laser') {
        if (nl < MAX_LASERS) this.lasers.setMatrixAt(nl++, m);
      } else if (b.kind === 'bullet') {
        if (nt < MAX_TRACERS) this.tracers.setMatrixAt(nt++, m);
      } else if (b.kind === 'copBullet') {
        if (nc < MAX_TRACERS) this.copTracers.setMatrixAt(nc++, m);
      } else if (b.kind === 'copRocket') {
        if (b.rival) {
          if (nrr < MAX_ROCKETS) this.rivalRockets.setMatrixAt(nrr++, m);
        } else if (ncr < MAX_ROCKETS) this.copRockets.setMatrixAt(ncr++, m);
        this.fx.trail(b.x, y, b.z, b.vx, b.vz, b.rival ? 'rival' : 'police', this.frameNo);
      } else if (nr < MAX_ROCKETS) {
        this.rockets.setMatrixAt(nr++, m);
        this.fx.trail(b.x, y, b.z, b.vx, b.vz, 'player', this.frameNo);
      }
    }
    this.bolts.count = nb;
    this.lasers.count = nl;
    this.lasers.instanceMatrix.needsUpdate = true;
    this.rockets.count = nr;
    this.copRockets.count = ncr;
    this.copRockets.instanceMatrix.needsUpdate = true;
    this.rivalRockets.count = nrr;
    this.rivalRockets.instanceMatrix.needsUpdate = true;
    this.tracers.count = nt;
    this.copTracers.count = nc;
    this.bolts.instanceMatrix.needsUpdate = true;
    this.rockets.instanceMatrix.needsUpdate = true;
    this.tracers.instanceMatrix.needsUpdate = true;
    this.copTracers.instanceMatrix.needsUpdate = true;

    // crates
    for (let i = 0; i < this.crateCount; i++) {
      const cr = sys.crates[i]!;
      const y = cl.at(cr.s, tmp).y + lift + 0.9 + Math.sin(timeS * 2.4 + i) * 0.12;
      e.set(0.3, timeS * 1.6 + i, 0.2);
      q.setFromEuler(e);
      p.set(cr.x, y, cr.z);
      m.compose(p, q, s.setScalar(cr.cooldown > 0 ? 0 : 1));
      this.crates.setMatrixAt(i, m);
    }
    this.crates.instanceMatrix.needsUpdate = true;

    // stars over spun-out cars
    for (let i = 0; i < cars.length; i++) {
      const v = cars[i]!;
      if (v.stun > 0.05) star3(v.x, cl.at(v.s, tmp).y + lift + 2.1, v.z, 0.9, 6, i * 2);
    }
    for (const pc of sys.police) if (pc.active && pc.v.stun > 0.05) star3(pc.v.x, cl.at(pc.v.s, tmp).y + lift + 2.1, pc.v.z, 0.9, 6, 9);
    (this.stars.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    this.stars.geometry.setDrawRange(0, star);

    // bursts
    let nbm = 0;
    for (let i = this.burst.length - 1; i >= 0; i--) {
      const b = this.burst[i]!;
      b.age += dt;
      if (b.age > 0.2) {
        this.burst.splice(i, 1);
        continue;
      }
    }
    for (const b of this.burst) {
      const k = b.age / 0.2; // only the white-hot first instant; the flames and smoke are flipbook sprites
      p.set(b.x, b.y, b.z);
      m.compose(p, q.identity(), s.setScalar(0.4 + 1.8 * Math.sqrt(k)));
      this.booms.setMatrixAt(nbm, m);
      this.booms.setColorAt(nbm, c.setRGB(0.8 * (1 - k), 0.5 * (1 - k), 0.16 * (1 - k)));
      nbm++;
    }
    this.booms.count = nbm;
    this.booms.instanceMatrix.needsUpdate = true;
    if (this.booms.instanceColor) this.booms.instanceColor.needsUpdate = true;
  }

  /** Flashing red and blue light bars on the police cars' roofs (matrices come from their rigs). */
  updateSirens(roots: ReadonlyArray<THREE.Object3D>, active: readonly boolean[], timeS: number): void {
    const { m, c } = this;
    let n = 0;
    roots.forEach((root, i) => {
      if (!active[i] || n + 2 > MAX_SIRENS) return;
      for (const side of [-1, 1]) {
        m.makeTranslation(side * 0.22, 1.78, 0.35).premultiply(root.matrixWorld);
        this.sirens.setMatrixAt(n, m);
        const on = Math.floor(timeS * 7 + i + (side > 0 ? 1 : 0)) % 2 === 0;
        this.sirens.setColorAt(n, side > 0 ? (on ? c.setRGB(1, 0.1, 0.1) : c.setRGB(0.25, 0.02, 0.02)) : on ? c.setRGB(0.1, 0.25, 1) : c.setRGB(0.02, 0.05, 0.3));
        n++;
      }
    });
    this.sirens.count = n;
    this.sirens.instanceMatrix.needsUpdate = true;
    if (this.sirens.instanceColor) this.sirens.instanceColor.needsUpdate = true;
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}
