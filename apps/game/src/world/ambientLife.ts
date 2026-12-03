import * as THREE from 'three';
import { makeSample, Rng, hashSeed, type Centerline, type HeightField } from '@paname/shared';
import { Cloud } from '../render/particles';
import { flipSheets } from '../render/flipbook';
import { mergeParts, type PartSpec } from './merge';

/**
 * The small life of a Paris street, all of it scenery (it never touches the race simulation, so races stay deterministic):
 *  - fallen leaves, scattered in one soft patch under the trees that stand along the race line (a single textured quad each, one draw call);
 *  - manhole covers set into the road, and from some of them a slow column of steam that drifts across the lane;
 *  - flocks of pigeons that peck on the pavement under the trees, and burst into the air as a car comes near.
 * Placement is planned once per district (`planAmbient`, a pure function so it can be tested); the rest is a handful of draw calls.
 */

type TreeSpot = readonly [number, number, number, number];

export interface Manhole {
  x: number;
  z: number;
  /** Height of the road surface here (the centreline's, before the road lift). */
  y: number;
  yaw: number;
  steams: boolean;
}

export interface Flock {
  x: number;
  z: number;
  birds: number;
  /** Pavement height under the flock (filled in when the scene is built). */
  y?: number;
}

export interface AmbientPlan {
  /** Trees (x, z, scale, rotation) that get a patch of fallen leaves. */
  leafTrees: TreeSpot[];
  manholes: Manhole[];
  flocks: Flock[];
}

export interface PlanOptions {
  centerline: Centerline;
  trees: ReadonlyArray<TreeSpot>;
  seed: number;
  low: boolean;
}

/** Trees beyond this distance from the race line are never seen up close, so they get no leaves and no pigeons. */
const NEAR_ROUTE = 26;
const FLOCK_ROUTE = 20;

/** Squared distance from (x, z) to the nearest of a set of points. */
function nearestSq(x: number, z: number, pts: Float32Array): number {
  let best = Infinity;
  for (let i = 0; i < pts.length; i += 2) {
    const dx = pts[i]! - x;
    const dz = pts[i + 1]! - z;
    const d = dx * dx + dz * dz;
    if (d < best) best = d;
  }
  return best;
}

export function planAmbient(o: PlanOptions): AmbientPlan {
  const cl = o.centerline;
  const rng = new Rng(o.seed);
  const tmp = makeSample();

  // the race line every 8 m: how near a tree is to the road
  const n = Math.max(2, Math.floor(cl.length / 8));
  const line = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    cl.at((i / n) * cl.length, tmp);
    line[i * 2] = tmp.x;
    line[i * 2 + 1] = tmp.z;
  }
  const near = o.trees.filter((t) => nearestSq(t[0], t[1], line) < NEAR_ROUTE * NEAR_ROUTE);
  // pigeons only gather where a passing car will actually put them up: under the trees closest to the road
  const closest = near.filter((t) => nearestSq(t[0], t[1], line) < FLOCK_ROUTE * FLOCK_ROUTE);

  const leafCap = o.low ? 110 : 260;
  const leafTrees = near.length <= leafCap ? near.slice() : shuffled(near, rng).slice(0, leafCap);

  // manholes: roughly every 110 m along the lap, a little off the middle of the lane; every other one steams
  const manholes: Manhole[] = [];
  const count = Math.max(4, Math.min(o.low ? 18 : 34, Math.round(cl.length / 110)));
  for (let i = 0; i < count; i++) {
    const s = ((i + rng.range(0.15, 0.85)) / count) * cl.length;
    cl.at(s, tmp);
    const side = rng.next() < 0.5 ? -1 : 1; // -1 = left of travel
    const half = side < 0 ? tmp.halfL : tmp.halfR;
    const lat = side * half * rng.range(0.3, 0.62);
    // right of travel = (-cos h, sin h); a positive lateral offset is to the right
    const x = tmp.x - Math.cos(tmp.h) * lat;
    const z = tmp.z + Math.sin(tmp.h) * lat;
    manholes.push({ x, z, y: tmp.y, yaw: rng.range(0, Math.PI), steams: i % 2 === 0 });
  }

  // pigeon flocks under trees that are near the road and at least 45 m apart
  const flocks: Flock[] = [];
  const wanted = o.low ? 3 : 7;
  for (const t of shuffled(closest.length >= 3 ? closest : near, rng)) {
    if (flocks.length >= wanted) break;
    if (flocks.some((f) => Math.hypot(f.x - t[0], f.z - t[1]) < 45)) continue;
    const a = rng.range(0, Math.PI * 2);
    const r = rng.range(1.7, 3.0) * Math.max(0.8, t[2]);
    flocks.push({ x: t[0] + Math.cos(a) * r, z: t[1] + Math.sin(a) * r, birds: rng.int(4, 7) });
  }
  return { leafTrees, manholes, flocks };
}

function shuffled<T>(list: readonly T[], rng: Rng): T[] {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = rng.int(0, i + 1);
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

// ------------------------------------------------------------------------------------------------------------------------------ textures

function canvas(w: number, h: number): { c: HTMLCanvasElement; g: CanvasRenderingContext2D } {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { c, g: c.getContext('2d')! };
}

/** A scatter of dry plane-tree leaves on nothing: opaque leaves, transparent between. */
function leafTexture(): THREE.CanvasTexture {
  const rng = new Rng(77);
  const { c, g } = canvas(512, 512);
  const palette = ['#b9772c', '#c99a3a', '#8f5d2a', '#a3492b', '#7c8132', '#d2ae55', '#6e4a28'];
  for (let i = 0; i < 230; i++) {
    // thinner towards the edge of the patch, so it fades into the pavement
    const a = rng.range(0, Math.PI * 2);
    const r = Math.sqrt(rng.next()) * 236;
    const x = 256 + Math.cos(a) * r;
    const y = 256 + Math.sin(a) * r;
    if (rng.next() < (r / 236) ** 2 * 0.75) continue;
    const len = rng.range(7, 12);
    const wid = len * rng.range(0.42, 0.6);
    g.save();
    g.translate(x, y);
    g.rotate(rng.range(0, Math.PI * 2));
    g.fillStyle = palette[rng.int(0, palette.length)]!;
    g.beginPath();
    g.moveTo(-len, 0);
    g.quadraticCurveTo(-len * 0.1, -wid * 1.5, len, 0);
    g.quadraticCurveTo(-len * 0.1, wid * 1.5, -len, 0);
    g.fill();
    g.strokeStyle = 'rgba(40,24,10,0.5)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(-len, 0);
    g.lineTo(len * 0.8, 0);
    g.stroke();
    g.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** A cast-iron cover: a dark disc with a raised rim, a ring and a grid of studs, scuffed bright where the tyres polish it. */
function manholeTexture(): THREE.CanvasTexture {
  const rng = new Rng(5);
  const { c, g } = canvas(128, 128);
  g.beginPath();
  g.arc(64, 64, 60, 0, Math.PI * 2);
  g.fillStyle = '#2b2b2c';
  g.fill();
  g.lineWidth = 5;
  g.strokeStyle = '#18181a';
  g.stroke();
  g.lineWidth = 2.5;
  g.strokeStyle = '#4a4a4c';
  g.beginPath();
  g.arc(64, 64, 49, 0, Math.PI * 2);
  g.stroke();
  g.fillStyle = '#434345';
  for (let y = -3; y <= 3; y++) {
    for (let x = -3; x <= 3; x++) {
      const px = 64 + x * 12;
      const py = 64 + y * 12;
      if (Math.hypot(px - 64, py - 64) > 44) continue;
      g.beginPath();
      g.arc(px, py, 2.6, 0, Math.PI * 2);
      g.fill();
    }
  }
  g.strokeStyle = 'rgba(120,120,124,0.35)';
  g.lineWidth = 1.5;
  for (let i = 0; i < 18; i++) {
    const a = rng.range(0, Math.PI * 2);
    const r = rng.range(8, 50);
    g.beginPath();
    g.arc(64, 64, r, a, a + rng.range(0.2, 0.7));
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// ------------------------------------------------------------------------------------------------------------------------------ geometry

/** One flat quad of `size` metres centred on (x, z), lying just above the ground, its corners following the terrain. */
function addDecal(pos: number[], uv: number[], col: number[], idx: number[], x: number, z: number, size: number, yaw: number, lift: number, ground: (x: number, z: number) => number, shade: number): void {
  const base = pos.length / 3;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const h = size / 2;
  for (const [u, v] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
    const px = x + (u * h * c - v * h * s);
    const pz = z + (u * h * s + v * h * c);
    pos.push(px, ground(px, pz) + lift, pz);
    uv.push((u + 1) / 2, 1 - (v + 1) / 2);
    col.push(shade, shade, shade);
  }
  idx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
}

function decalGeometry(pos: number[], uv: number[], col: number[], idx: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const nor = new Float32Array(pos.length);
  for (let i = 1; i < nor.length; i += 3) nor[i] = 1;
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

/** A pigeon about 36 cm long, nose along +Z: folded wings for the ground, a pair of raised wings for the air. */
function pigeonGeometry(airborne: boolean): THREE.BufferGeometry {
  const GREY = 0xa4a8b0;
  const parts: PartSpec[] = [
    { geo: new THREE.IcosahedronGeometry(0.11, 1), color: GREY, at: [0, 0.16, 0] as [number, number, number], scale: [0.9, 0.82, 1.65] as [number, number, number] },
    { geo: new THREE.IcosahedronGeometry(0.075, 1), color: 0x5f8a86, at: [0, 0.21, 0.1] as [number, number, number], scale: [0.9, 1, 0.9] as [number, number, number] },
    { geo: new THREE.IcosahedronGeometry(0.05, 1), color: 0x8a8f9a, at: [0, 0.28, 0.17] as [number, number, number] },
    { geo: new THREE.ConeGeometry(0.014, 0.05, 5), color: 0xdcb878, at: [0, 0.275, 0.225] as [number, number, number], rot: [Math.PI / 2, 0, 0] as [number, number, number] },
    { geo: new THREE.BoxGeometry(0.08, 0.014, 0.14), color: 0x5a5e66, at: [0, 0.15, -0.22] as [number, number, number], rot: [0.25, 0, 0] as [number, number, number] },
  ];
  // pink legs
  for (const side of [-1, 1]) parts.push({ geo: new THREE.CylinderGeometry(0.008, 0.008, 0.1, 4), color: 0xc9707a, at: [side * 0.035, 0.05, 0.01] as [number, number, number] });
  if (airborne) {
    for (const side of [-1, 1]) {
      parts.push({ geo: new THREE.BoxGeometry(0.28, 0.012, 0.2), color: 0x868a94, at: [side * 0.17, 0.22, -0.02] as [number, number, number], rot: [0, 0, side * 0.35] as [number, number, number] });
    }
  } else {
    // wings folded along the flanks, with the white rump of a city pigeon showing between them
    for (const side of [-1, 1]) {
      parts.push({ geo: new THREE.BoxGeometry(0.03, 0.1, 0.22), color: 0x858995, at: [side * 0.092, 0.17, -0.04] as [number, number, number], rot: [0, 0, side * -0.12] as [number, number, number] });
    }
    parts.push({ geo: new THREE.IcosahedronGeometry(0.035, 0), color: 0xe9eaec, at: [0, 0.2, -0.13] as [number, number, number] });
  }
  return mergeParts(parts);
}

// ------------------------------------------------------------------------------------------------------------------------------ the pigeons

/** A pigeon on the pavement, in the air, or off somewhere else. */
const GROUND = 0;
const FLEE = 1;
const GONE = 2;

interface Bird {
  hx: number;
  hz: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  mode: number;
  t: number;
  vx: number;
  vz: number;
  vy: number;
  /** Seconds until it comes back down at home after flying off. */
  rest: number;
  phase: number;
  wander: number;
}

export interface AmbientPlayer {
  x: number;
  z: number;
  /** Speed in m/s. */
  speed: number;
}

export interface AmbientLife {
  group: THREE.Group;
  /** Where everything was put (a debug and test read-out). */
  plan: AmbientPlan;
  update(dt: number, player: AmbientPlayer, night: number, wet: number): void;
  /** Debug read-out: what exists and what is flying. */
  stats(): { leaves: number; manholes: number; vents: number; birds: number; flying: number; steam: number };
  dispose(): void;
}

export interface AmbientOptions {
  districtId: string;
  centerline: Centerline;
  terrain: HeightField | null;
  trees: ReadonlyArray<TreeSpot>;
  low: boolean;
  /** Height of the road above the ground-plane (`DISTRICT_ROAD_Y`). */
  roadLift: number;
}

const GROUND_LIFT = 0.1; // where the street furniture stands (see districtWorld `bake`)

export function buildAmbientLife(o: AmbientOptions): AmbientLife | null {
  const plan = planAmbient({ centerline: o.centerline, trees: o.trees, seed: hashSeed(`${o.districtId}:ambient`), low: o.low });
  if (plan.leafTrees.length === 0 && plan.manholes.length === 0 && plan.flocks.length === 0) return null;
  const rng = new Rng(hashSeed(`${o.districtId}:ambient:look`));
  const group = new THREE.Group();
  group.name = 'ambientLife';
  const disposables: Array<{ dispose(): void }> = [];
  const keep = <T extends { dispose(): void }>(d: T): T => {
    disposables.push(d);
    return d;
  };
  const ground = (x: number, z: number): number => GROUND_LIFT + (o.terrain ? o.terrain.at(x, z) : 0);
  for (const f of plan.flocks) f.y = ground(f.x, f.z);

  // ---- leaves
  let leafMat: THREE.MeshLambertMaterial | null = null;
  if (plan.leafTrees.length > 0) {
    const pos: number[] = [];
    const uv: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];
    for (const [x, z, sc] of plan.leafTrees) {
      addDecal(pos, uv, col, idx, x + rng.range(-0.6, 0.6), z + rng.range(-0.6, 0.6), rng.range(5.4, 7.6) * Math.max(0.85, sc), rng.range(0, Math.PI * 2), 0.045, ground, rng.range(0.62, 0.92));
    }
    leafMat = keep(new THREE.MeshLambertMaterial({ map: keep(leafTexture()), vertexColors: true, transparent: true, alphaTest: 0.3, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    const leaves = new THREE.Mesh(keep(decalGeometry(pos, uv, col, idx)), leafMat);
    leaves.name = 'fallenLeaves';
    leaves.renderOrder = 1;
    group.add(leaves);
  }

  // ---- manhole covers
  if (plan.manholes.length > 0) {
    const pos: number[] = [];
    const uv: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];
    for (const m of plan.manholes) addDecal(pos, uv, col, idx, m.x, m.z, 1.15, m.yaw, 0.022, () => m.y + o.roadLift, 1);
    const mat = keep(new THREE.MeshStandardMaterial({ map: keep(manholeTexture()), vertexColors: true, transparent: true, alphaTest: 0.4, roughness: 0.55, metalness: 0.35, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    const covers = new THREE.Mesh(keep(decalGeometry(pos, uv, col, idx)), mat);
    covers.name = 'manholeCovers';
    covers.renderOrder = 2;
    group.add(covers);
  }

  // ---- steam
  const vents = plan.manholes.filter((m) => m.steams);
  const steam = vents.length > 0 ? new Cloud(o.low ? 90 : 170, flipSheets(o.low).smoke, false, true, 0.3) : null;
  if (steam) group.add(steam.points);
  const ventClock = vents.map(() => rng.range(0, 1));
  const emitRng = new Rng(hashSeed(`${o.districtId}:steam`));

  // ---- pigeons
  const birds: Bird[] = [];
  for (const f of plan.flocks) {
    for (let i = 0; i < f.birds; i++) {
      const a = rng.range(0, Math.PI * 2);
      const r = Math.sqrt(rng.next()) * 1.1;
      const hx = f.x + Math.cos(a) * r;
      const hz = f.z + Math.sin(a) * r;
      birds.push({ hx, hz, x: hx, y: ground(hx, hz), z: hz, yaw: rng.range(0, Math.PI * 2), mode: GROUND, t: 0, vx: 0, vz: 0, vy: 0, rest: 0, phase: rng.range(0, 7), wander: rng.range(0, 3) });
    }
  }
  let onGround: THREE.InstancedMesh | null = null;
  let inAir: THREE.InstancedMesh | null = null;
  if (birds.length > 0) {
    const mat = keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }));
    onGround = new THREE.InstancedMesh(keep(pigeonGeometry(false)), mat, birds.length);
    inAir = new THREE.InstancedMesh(keep(pigeonGeometry(true)), mat, birds.length);
    for (const m of [onGround, inAir]) {
      m.frustumCulled = false;
      m.count = 0;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      group.add(m);
    }
    onGround.name = 'pigeons';
    inAir.name = 'pigeonsFlying';
  }

  const fly = new Rng(hashSeed(`${o.districtId}:flight`));
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const qPitch = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const AXIS_Y = new THREE.Vector3(0, 1, 0);
  const AXIS_X = new THREE.Vector3(1, 0, 0);
  const SIZE = 1.7; // a little larger than life, so a flock reads from the chase camera
  let clock = 0;
  let flyingNow = 0;
  let visibleBirds = 0;

  const stepBirds = (dt: number, pl: AmbientPlayer, night: number, wet: number): void => {
    if (!onGround || !inAir) return;
    // pigeons stay in out of the rain and roost at night: a share of the flock is simply not there
    const present = Math.ceil(birds.length * (1 - 0.8 * night) * (1 - 0.75 * wet));
    const scare = 8 + Math.min(1, pl.speed / 28) * 14;
    let g = 0;
    let a = 0;
    flyingNow = 0;
    visibleBirds = 0;
    for (let i = 0; i < birds.length; i++) {
      const b = birds[i]!;
      if (i >= present) continue;
      const dx = b.x - pl.x;
      const dz = b.z - pl.z;
      const d = Math.hypot(dx, dz);
      if (b.mode === GROUND) {
        if ((d < scare && pl.speed > 1.2) || d < 3.2) {
          // burst away from the car, with a spread, and climb steeply
          const away = Math.atan2(dx, dz) + (fly.next() - 0.5) * 1.5;
          const sp = 5 + fly.next() * 3.5;
          b.mode = FLEE;
          b.t = 0;
          b.vx = Math.sin(away) * sp;
          b.vz = Math.cos(away) * sp;
          b.vy = 3.2 + fly.next() * 2.2;
          b.yaw = away;
          b.rest = 14 + fly.next() * 10;
        } else {
          // idle: peck, take a few steps, turn
          b.wander -= dt;
          if (b.wander <= 0) b.wander = 0.8 + fly.next() * 2.4;
          if (b.wander < 0.7) {
            const hd = Math.hypot(b.hx - b.x, b.hz - b.z);
            if (hd > 1.3) b.yaw = Math.atan2(b.hx - b.x, b.hz - b.z);
            b.x += Math.sin(b.yaw) * dt * 0.32;
            b.z += Math.cos(b.yaw) * dt * 0.32;
            if (fly.next() < dt * 0.8) b.yaw += (fly.next() - 0.5) * 1.4;
          }
          b.y = ground(b.x, b.z);
        }
      }
      if (b.mode === FLEE) {
        b.t += dt;
        b.x += b.vx * dt;
        b.z += b.vz * dt;
        b.y += b.vy * dt;
        b.vy = Math.max(0.4, b.vy - dt * 0.9);
        if (b.t > 3.4) b.mode = GONE;
      } else if (b.mode === GONE) {
        b.rest -= dt;
        // it comes back once it has had time to settle, and only when the car is not about
        if (b.rest <= 0 && Math.hypot(b.hx - pl.x, b.hz - pl.z) > 48) {
          b.mode = GROUND;
          b.x = b.hx;
          b.z = b.hz;
          b.y = ground(b.hx, b.hz);
          b.wander = 1;
        }
        continue;
      }
      visibleBirds++;
      p.set(b.x, b.y, b.z);
      q.setFromAxisAngle(AXIS_Y, b.yaw);
      if (b.mode === GROUND) {
        // the peck: the body tips forward for an instant, about every 1.6 s per bird
        const k = Math.max(0, Math.sin(clock * 3.9 + b.phase)) ** 6;
        qPitch.setFromAxisAngle(AXIS_X, k * 0.38);
        q.multiply(qPitch);
        s.setScalar(SIZE);
        m4.compose(p, q, s);
        onGround.setMatrixAt(g++, m4);
      } else {
        // wings beating: the span opens and closes, and the body tilts into the climb
        flyingNow++;
        qPitch.setFromAxisAngle(AXIS_X, -0.5);
        q.multiply(qPitch);
        s.set(SIZE * (0.62 + 0.38 * Math.abs(Math.sin(clock * 21 + b.phase))), SIZE, SIZE);
        m4.compose(p, q, s);
        inAir.setMatrixAt(a++, m4);
      }
    }
    onGround.count = g;
    inAir.count = a;
    onGround.instanceMatrix.needsUpdate = true;
    inAir.instanceMatrix.needsUpdate = true;
    onGround.visible = g > 0;
    inAir.visible = a > 0;
  };

  const stepSteam = (dt: number, pl: AmbientPlayer, night: number, wet: number): void => {
    if (!steam) return;
    const tone = 0.95 - 0.38 * night;
    for (let i = 0; i < vents.length; i++) {
      const v = vents[i]!;
      if ((v.x - pl.x) ** 2 + (v.z - pl.z) ** 2 > 110 * 110) continue;
      // a vent breathes: strong for a few seconds, then thin
      ventClock[i] = ventClock[i]! + dt * 0.18;
      const breath = 0.55 + 0.45 * Math.sin(ventClock[i]! * Math.PI * 2 + i * 1.7);
      const rate = (6.5 + wet * 2.5) * (0.35 + 0.65 * breath);
      let n = rate * dt;
      while (n > 0) {
        if (n < 1 && emitRng.next() > n) break;
        n--;
        steam.emit({
          x: v.x + emitRng.range(-0.22, 0.22),
          y: v.y + o.roadLift + 0.1,
          z: v.z + emitRng.range(-0.22, 0.22),
          vx: 0.28 + emitRng.range(-0.15, 0.15),
          vy: emitRng.range(1.2, 2.0),
          vz: 0.1 + emitRng.range(-0.15, 0.15),
          size: emitRng.range(1.4, 2.1),
          life: emitRng.range(2.4, 3.4),
          r: tone,
          g: tone,
          b: tone * 1.03,
          alpha: (0.34 + 0.12 * breath) * (1 + wet * 0.3),
          grow: 2.4,
          drag: 0.35,
          rot: emitRng.range(0, 6.28),
          spin: emitRng.range(-0.3, 0.3),
        });
      }
    }
    steam.update(dt);
  };

  return {
    group,
    plan,
    update(dt, player, night, wet): void {
      const d = Math.min(dt, 0.1);
      clock += d;
      leafMat?.color.setScalar(1 - 0.28 * wet); // wet leaves are darker
      stepBirds(d, player, night, wet);
      stepSteam(d, player, night, wet);
    },
    stats(): { leaves: number; manholes: number; vents: number; birds: number; flying: number; steam: number } {
      return { leaves: plan.leafTrees.length, manholes: plan.manholes.length, vents: vents.length, birds: visibleBirds, flying: flyingNow, steam: steam?.alive ?? 0 };
    },
    dispose(): void {
      steam?.points.geometry.dispose();
      (steam?.points.material as THREE.Material | undefined)?.dispose();
      onGround?.dispose();
      inAir?.dispose();
      for (const d of disposables) d.dispose();
    },
  };
}
