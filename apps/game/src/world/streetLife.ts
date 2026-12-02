import * as THREE from 'three';
import { clamp, makeSample, wrapPi, type Centerline, type HeightField } from '@paname/shared';
import type { StreetKit } from './props';

/**
 * One composed stretch of street: the Seine quai on the Louvre route (the first route a new player gets), dressed with bouquinistes
 * (riverside booksellers), a newsstand, a Morris column, browsers at the stalls, two police officers and a rider on an electric
 * scooter. Everything here is scenery: it never touches the race simulation, so races stay deterministic and the autopilot tests
 * are unaffected. The only thing it reads is where the player's car is and how fast it goes.
 *
 * Positions are given as arc length `s` along the race line and a lateral offset from it (positive = the left of travel, which is
 * the river side here). The parapet offsets come from the baked water: `npx tsx tools/_water_side.ts` style measurements of where the
 * river starts, every 40 m.
 */
export interface ShowcaseSpec {
  districtId: string;
  /** Lateral side of the river: +1 = left of travel. */
  riverSide: 1 | -1;
  /** [arc length, distance from the race line to the parapet] along the quai; the lap wraps. */
  parapet: ReadonlyArray<readonly [number, number]>;
  /** Clusters of bookstalls: [first s, number of stalls]. */
  stalls: ReadonlyArray<readonly [number, number]>;
  /** Arc length of each officer, newsstand and Morris column (all on the pavement beside the road). */
  officers: readonly number[];
  kiosks: readonly number[];
  morris: readonly number[];
  /** The scooter rider's path: from `from` to `to` (to > length runs on through the start line), at `speed` m/s; at each end the rider turns and rides back. */
  scooter: { from: number; to: number; speed: number; phase: number };
}

export const SHOWCASES: Record<string, ShowcaseSpec> = {
  '01-louvre-palais-royal': {
    districtId: '01-louvre-palais-royal',
    riverSide: 1,
    parapet: [
      [0, 28], [40, 26], [80, 29], [120, 29], [160, 26], [200, 26],
      [1700, 28], [1740, 28], [1780, 27], [1820, 21], [1860, 22], [1900, 22], [1940, 24], [1980, 27], [2020, 28], [2060, 28], [2100, 28], [2140, 29], [2180, 31],
    ],
    stalls: [[1938, 7], [2070, 7], [14, 7], [118, 7]],
    officers: [1905, 128],
    kiosks: [1862, 96],
    morris: [1990],
    scooter: { from: 1700, to: 2192 + 230, speed: 6.5, phase: 440 },
  },
};

export interface Spot {
  x: number;
  z: number;
  /** three.js rotation about +Y: the model's front (+Z in glTF) points this way. */
  yaw: number;
  s: number;
}

const BOX_PITCH = 2.35; // one stall is 2 m wide, a little gap between
const PAVEMENT_GAP = 3.8; // beyond the road edge: pavement furniture stands this far from the barrier line
const BARRIER = 1.2;

/** Distance from the race line to the parapet at arc length `s` (interpolated; the table is cyclic). */
export function parapetAt(spec: ShowcaseSpec, s: number, length: number): number {
  const t = spec.parapet;
  const sw = ((s % length) + length) % length;
  let a = t[t.length - 1]!;
  let b = t[0]!;
  for (let i = 0; i < t.length; i++) {
    if (t[i]![0] <= sw) a = t[i]!;
    else {
      b = t[i]!;
      break;
    }
    b = t[(i + 1) % t.length]!;
  }
  const sa = a[0];
  const sb = b[0] > sa ? b[0] : b[0] + length;
  const sx = sw >= sa ? sw : sw + length;
  const f = sb > sa ? clamp((sx - sa) / (sb - sa), 0, 1) : 0;
  return a[1] + (b[1] - a[1]) * f;
}

/** A point `lateral` metres from the race line at arc length `s` (positive = the side the river is on), plus the heading there. */
export function spotAt(spec: ShowcaseSpec, cl: Centerline, s: number, lateral: number, facing: 'road' | 'along'): Spot {
  const tmp = makeSample();
  cl.at(s, tmp);
  const side = spec.riverSide;
  // left of travel = (cos h, -sin h)
  const lx = Math.cos(tmp.h) * side;
  const lz = -Math.sin(tmp.h) * side;
  const x = tmp.x + lx * lateral;
  const z = tmp.z + lz * lateral;
  // facing the road means looking back along -L; along means the direction of travel
  const yaw = facing === 'road' ? Math.atan2(-lx, -lz) : tmp.h;
  return { x, z, yaw, s: tmp.s };
}

export interface StreetPlan {
  stalls: Spot[];
  officers: Spot[];
  kiosks: Spot[];
  morris: Spot[];
  /** Two or three people browsing at each cluster, a little in front of the stalls. */
  browsers: Spot[];
}

/** Where every fixed piece of the street goes. Pure and deterministic. */
export function planStreet(spec: ShowcaseSpec, cl: Centerline): StreetPlan {
  const tmp = makeSample();
  const edge = (s: number): number => {
    cl.at(s, tmp);
    return Math.max(tmp.halfL, tmp.halfR) + BARRIER;
  };
  const plan: StreetPlan = { stalls: [], officers: [], kiosks: [], morris: [], browsers: [] };
  for (const [s0, n] of spec.stalls) {
    for (let i = 0; i < n; i++) {
      const s = s0 + i * BOX_PITCH;
      // the box stands against the parapet: its back (0.4 m behind the middle) touches the wall
      plan.stalls.push(spotAt(spec, cl, s, parapetAt(spec, s, cl.length) - 0.95, 'road'));
    }
    for (const k of [1, 3, 5]) {
      if (k >= n) continue;
      const s = s0 + k * BOX_PITCH + 0.5;
      plan.browsers.push(spotAt(spec, cl, s, parapetAt(spec, s, cl.length) - 2.5, 'road'));
    }
  }
  for (const s of spec.officers) plan.officers.push(spotAt(spec, cl, s, edge(s) + PAVEMENT_GAP, 'road'));
  for (const s of spec.kiosks) plan.kiosks.push(spotAt(spec, cl, s, edge(s) + PAVEMENT_GAP + 1.4, 'road'));
  for (const s of spec.morris) plan.morris.push(spotAt(spec, cl, s, edge(s) + PAVEMENT_GAP, 'road'));
  return plan;
}

interface ScooterPath {
  pts: Spot[];
  /** Distance along the line itself (not along the road) at each point. */
  cum: number[];
  total: number;
}
const scooterPaths = new WeakMap<Centerline, ScooterPath>();

/**
 * The rider's line: 12 m from the race line on the pavement, sampled every metre of the road. Measured along the line itself, so the
 * rider keeps the same speed round a bend (the outside of a bend is longer than the road's own centre).
 */
function scooterPath(spec: ShowcaseSpec, cl: Centerline): ScooterPath {
  const cached = scooterPaths.get(cl);
  if (cached) return cached;
  const tmp = makeSample();
  const pts: Spot[] = [];
  for (let s = spec.scooter.from; s <= spec.scooter.to; s += 1) {
    // the road's edge, averaged over 30 m, so a width change in the data never makes the rider hop sideways
    let edge = 0;
    let n = 0;
    for (let d = -15; d <= 15; d += 3) {
      cl.at(s + d, tmp);
      edge += Math.max(tmp.halfL, tmp.halfR);
      n++;
    }
    pts.push(spotAt(spec, cl, s, edge / n + BARRIER + PAVEMENT_GAP * 0.55, 'along'));
  }
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1]! + Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.z - pts[i - 1]!.z));
  const path = { pts, cum, total: cum[cum.length - 1]! };
  scooterPaths.set(cl, path);
  return path;
}

/**
 * The scooter rider `t` seconds after the race starts: along a fixed line on the pavement at a steady speed, to one end, a turn, and
 * back again. Predictable, and never a jump: the position is continuous the whole way round.
 */
export function scooterAt(spec: ShowcaseSpec, cl: Centerline, t: number): Spot {
  const path = scooterPath(spec, cl);
  const period = path.total * 2;
  const u = (((t * spec.scooter.speed + spec.scooter.phase) % period) + period) % period;
  const forward = u <= path.total;
  const d = forward ? u : period - u;
  let lo = 0;
  let hi = path.cum.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (path.cum[mid]! <= d) lo = mid;
    else hi = mid;
  }
  const a = path.pts[lo]!;
  const b = path.pts[hi]!;
  const f = clamp((d - path.cum[lo]!) / Math.max(1e-6, path.cum[hi]! - path.cum[lo]!), 0, 1);
  // face along the line (so the rider leans into a bend); riding back, the other way
  const yaw = Math.atan2(b.x - a.x, b.z - a.z) + (forward ? 0 : Math.PI);
  return { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, yaw, s: a.s + (b.s - a.s) * f };
}

// ------------------------------------------------------------------------------------------------------------ reactions

/** The car must be this close and at least this fast (m/s) for the street to notice it. */
export const NOTICE_RANGE = 17;
export const NOTICE_SPEED = 20;

export interface Player {
  x: number;
  z: number;
  /** Forward speed, m/s. */
  speed: number;
}

export interface OfficerState {
  pose: 'idle' | 'whistle';
  yaw: number;
  /** Seconds left in the whistling pose. */
  hold: number;
  /** Seconds before the officer reacts again. */
  cooldown: number;
}

export const OFFICER_HOLD = 2.4;
export const OFFICER_COOLDOWN = 7;
const TURN_RATE = 6; // rad/s

/**
 * One tick of an officer: standing at ease facing the road until a fast car goes by close; then they turn to follow it, raise a hand
 * to the whistle and blow it once, hold the pose for a couple of seconds and go back to watching the road. Returns true on the tick
 * the whistle blows.
 */
export function stepOfficer(o: OfficerState, dt: number, at: { x: number; z: number }, idleYaw: number, p: Player): boolean {
  o.cooldown = Math.max(0, o.cooldown - dt);
  const dist = Math.hypot(p.x - at.x, p.z - at.z);
  let blew = false;
  if (o.pose === 'idle' && o.cooldown <= 0 && dist < NOTICE_RANGE && p.speed > NOTICE_SPEED) {
    o.pose = 'whistle';
    o.hold = OFFICER_HOLD;
    o.cooldown = OFFICER_COOLDOWN;
    blew = true;
  }
  const target = o.pose === 'whistle' ? Math.atan2(p.x - at.x, p.z - at.z) : idleYaw;
  o.yaw += clamp(wrapPi(target - o.yaw), -TURN_RATE * dt, TURN_RATE * dt);
  if (o.pose === 'whistle') {
    o.hold -= dt;
    if (o.hold <= 0) o.pose = 'idle';
  }
  return blew;
}

export interface BrowserState {
  /** 0 = at the stall, 1 = stepped back from the road. */
  back: number;
  hold: number;
  cooldown: number;
}

export const BROWSER_COOLDOWN = 9;
export const BROWSER_STEP = 0.9; // metres away from the road

/** A browser steps back from a fast car going by close, and (returns true) calls out once; then eases back to the stall. */
export function stepBrowser(b: BrowserState, dt: number, at: { x: number; z: number }, p: Player): boolean {
  b.cooldown = Math.max(0, b.cooldown - dt);
  const dist = Math.hypot(p.x - at.x, p.z - at.z);
  let called = false;
  if (b.hold <= 0 && b.cooldown <= 0 && dist < NOTICE_RANGE + 6 && p.speed > NOTICE_SPEED) {
    b.hold = 2.2;
    b.cooldown = BROWSER_COOLDOWN;
    called = true;
  }
  if (b.hold > 0) b.hold -= dt;
  const want = b.hold > 0 ? 1 : 0;
  b.back += clamp(want - b.back, -dt * 1.6, dt * 3.2);
  return called;
}

export interface ScooterState {
  /** Sideways wobble, metres, towards the road side. */
  wobble: number;
  hold: number;
  cooldown: number;
}

/** The scooter rider keeps their line; a fast car close by makes them wobble and shout once. */
export function stepScooter(sc: ScooterState, dt: number, at: { x: number; z: number }, p: Player): boolean {
  sc.cooldown = Math.max(0, sc.cooldown - dt);
  const dist = Math.hypot(p.x - at.x, p.z - at.z);
  let called = false;
  if (sc.hold <= 0 && sc.cooldown <= 0 && dist < NOTICE_RANGE - 3 && p.speed > NOTICE_SPEED) {
    sc.hold = 1.4;
    sc.cooldown = 8;
    called = true;
  }
  if (sc.hold > 0) sc.hold -= dt;
  const want = sc.hold > 0 ? 0.55 : 0;
  sc.wobble += clamp(want - sc.wobble, -dt * 1.2, dt * 2.4);
  return called;
}

// ------------------------------------------------------------------------------------------------------------ scene

export interface StreetHooks {
  /** A speech bubble over (x, z): French first, English under it when the interface is English. */
  say(x: number, z: number, fr: string, en: string, police: boolean): void;
  /** The whistle sound. */
  whistle(): void;
}

export interface StreetLife {
  group: THREE.Group;
  /** Call every frame while racing. `t` is seconds since the race began. */
  update(dt: number, t: number, p: Player, hooks: StreetHooks): void;
  /** What the street is doing right now (for tests and the debug API). */
  state(): { officers: Array<{ x: number; z: number; pose: 'idle' | 'whistle' }>; scooter: { x: number; z: number; wobble: number } | null; browsersBack: number[]; stalls: number };
  dispose(): void;
}

const SAY = {
  officer: { fr: 'Pfiiit ! Doucement, monsieur !', en: 'Whistle! Slow down, sir!' },
  browser: { fr: 'Hé, doucement !', en: 'Hey, easy!' },
  scooter: { fr: 'Oh là là ! Doucement !', en: 'Whoa! Easy there!' },
};

/**
 * Builds the street for a district that has a showcase spec (otherwise null). `kit` holds the Blender models; anything missing is
 * skipped, so a failed download costs the decoration, never the race. On `low` quality the stalls are thinned and the browsers dropped.
 */
export function buildStreetLife(districtId: string, cl: Centerline, terrain: HeightField | null, kit: StreetKit, low: boolean): StreetLife | null {
  const spec = SHOWCASES[districtId];
  if (!spec) return null;
  const plan = planStreet(spec, cl);
  const group = new THREE.Group();
  group.name = 'streetLife';
  const disposables: Array<{ dispose(): void }> = [];
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 });
  disposables.push(mat);
  const ground = (x: number, z: number): number => (terrain ? terrain.at(x, z) : 0) + 0.1;
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const pos = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  const zero = new THREE.Vector3(0, 0, 0);
  const place = (mesh: THREE.InstancedMesh, i: number, x: number, z: number, yaw: number, shown = true): void => {
    q.setFromEuler(e.set(0, yaw, 0));
    m4.compose(pos.set(x, ground(x, z), z), q, shown ? one : zero);
    mesh.setMatrixAt(i, m4);
  };
  const instanced = (geo: THREE.BufferGeometry | undefined, spots: Spot[]): THREE.InstancedMesh | null => {
    if (!geo || spots.length === 0) return null;
    const mesh = new THREE.InstancedMesh(geo, mat, spots.length);
    mesh.frustumCulled = false;
    spots.forEach((s, i) => place(mesh, i, s.x, s.z, s.yaw));
    mesh.instanceMatrix.needsUpdate = true;
    group.add(mesh);
    return mesh;
  };

  // the fixed furniture: every other stall on low quality
  instanced(kit.bouquiniste, low ? plan.stalls.filter((_, i) => i % 2 === 0) : plan.stalls);
  instanced(kit.kiosk, plan.kiosks);
  instanced(kit.morris, plan.morris);

  // browsers: static figures, two models alternating; they step back when a fast car goes by
  const browserGeo = [kit.tourist, kit.artist, kit.grandma];
  const browsers = low ? [] : plan.browsers;
  const browserMeshes = browserGeo.map((g, k) => {
    const mine = browsers.filter((_, i) => i % browserGeo.length === k);
    const mesh = g && mine.length > 0 ? new THREE.InstancedMesh(g, mat, mine.length) : null;
    if (mesh) {
      mesh.frustumCulled = false;
      group.add(mesh);
    }
    return { mesh, spots: mine };
  });
  const browserState = browsers.map((): BrowserState => ({ back: 0, hold: 0, cooldown: 0 }));
  const browserSlot = browsers.map((_, i) => ({ kind: i % browserGeo.length, index: Math.floor(i / browserGeo.length) }));

  // officers: one instanced mesh per pose, shown or hidden by scale
  const officerIdle = kit.officer && plan.officers.length > 0 ? new THREE.InstancedMesh(kit.officer, mat, plan.officers.length) : null;
  const officerWhistle = kit.officer_whistle && plan.officers.length > 0 ? new THREE.InstancedMesh(kit.officer_whistle, mat, plan.officers.length) : null;
  for (const m of [officerIdle, officerWhistle]) {
    if (m) {
      m.frustumCulled = false;
      group.add(m);
    }
  }
  const officerState = plan.officers.map((o): OfficerState => ({ pose: 'idle', yaw: o.yaw, hold: 0, cooldown: 0 }));

  // the scooter rider
  const scooterMesh = kit.scooter ? new THREE.InstancedMesh(kit.scooter, mat, 1) : null;
  if (scooterMesh) {
    scooterMesh.frustumCulled = false;
    group.add(scooterMesh);
  }
  const scooterState: ScooterState = { wobble: 0, hold: 0, cooldown: 0 };
  const tmp = makeSample();
  let lastT = 0;

  return {
    group,
    update(dt, t, p, hooks): void {
      lastT = t;
      // officers
      plan.officers.forEach((o, i) => {
        const st = officerState[i]!;
        if (stepOfficer(st, dt, o, o.yaw, p)) {
          hooks.whistle();
          hooks.say(o.x, o.z, SAY.officer.fr, SAY.officer.en, true);
        }
        const whistling = st.pose === 'whistle';
        if (officerIdle) place(officerIdle, i, o.x, o.z, st.yaw, !whistling);
        if (officerWhistle) place(officerWhistle, i, o.x, o.z, st.yaw, whistling);
      });
      for (const m of [officerIdle, officerWhistle]) if (m) m.instanceMatrix.needsUpdate = true;

      // browsers step back from the road side
      browsers.forEach((b, i) => {
        const st = browserState[i]!;
        if (stepBrowser(st, dt, b, p)) hooks.say(b.x, b.z, SAY.browser.fr, SAY.browser.en, false);
        const slot = browserSlot[i]!;
        const mesh = browserMeshes[slot.kind]?.mesh;
        if (!mesh) return;
        // away from the road = the direction the model's back points (the model faces the road)
        const bx = -Math.sin(b.yaw) * BROWSER_STEP * st.back;
        const bz = -Math.cos(b.yaw) * BROWSER_STEP * st.back;
        place(mesh, slot.index, b.x + bx, b.z + bz, b.yaw);
      });
      for (const bm of browserMeshes) if (bm.mesh) bm.mesh.instanceMatrix.needsUpdate = true;

      // the scooter rider keeps a predictable line
      if (scooterMesh) {
        const sc = scooterAt(spec, cl, t);
        if (stepScooter(scooterState, dt, sc, p)) hooks.say(sc.x, sc.z, SAY.scooter.fr, SAY.scooter.en, false);
        // wobble toward the road: the side opposite the river
        const wx = Math.cos(tmpHeading(cl, sc.s, tmp)) * -spec.riverSide * scooterState.wobble;
        const wz = -Math.sin(tmpHeading(cl, sc.s, tmp)) * -spec.riverSide * scooterState.wobble;
        place(scooterMesh, 0, sc.x + wx, sc.z + wz, sc.yaw + (scooterState.wobble > 0.05 ? Math.sin(t * 9) * 0.12 * scooterState.wobble : 0));
        scooterMesh.instanceMatrix.needsUpdate = true;
      }
    },
    state() {
      const sc = scooterMesh ? scooterAt(spec, cl, lastT) : null;
      return {
        officers: plan.officers.map((o, i) => ({ x: o.x, z: o.z, pose: officerState[i]!.pose })),
        scooter: sc ? { x: sc.x, z: sc.z, wobble: scooterState.wobble } : null,
        browsersBack: browserState.map((b) => b.back),
        stalls: plan.stalls.length,
      };
    },
    dispose(): void {
      for (const o of group.children) (o as THREE.InstancedMesh).dispose?.();
      for (const d of disposables) d.dispose();
    },
  };
}

function tmpHeading(cl: Centerline, s: number, tmp: ReturnType<typeof makeSample>): number {
  cl.at(s, tmp);
  return tmp.h;
}
