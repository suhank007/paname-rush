import * as THREE from 'three';
import { softSpriteTexture } from '../world/textures';
import { FLIP_FRAMES, flipMaterial, flipSheets } from './flipbook';

const SOFT_VERT = /* glsl */ `
attribute float aSize;
attribute float aAlpha;
attribute vec3 aColor;
varying float vAlpha;
varying vec3 vColor;
void main() {
  vAlpha = aAlpha;
  vColor = aColor;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * (360.0 / -mv.z);
  gl_Position = projectionMatrix * mv;
}`;

const SOFT_FRAG = /* glsl */ `
uniform sampler2D uMap;
varying float vAlpha;
varying vec3 vColor;
void main() {
  float a = texture2D(uMap, gl_PointCoord).a * vAlpha;
  gl_FragColor = vec4(vColor, a);
}`;

const TAU = Math.PI * 2;
const rnd = (a: number, b: number): number => a + Math.random() * (b - a);
const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** What one sprite starts as. Colours may go above 1 on an additive cloud (they feed the bloom). */
export interface Spawn {
  x: number;
  y: number;
  z: number;
  vx?: number;
  vy?: number;
  vz?: number;
  size: number;
  life: number;
  r?: number;
  g?: number;
  b?: number;
  alpha?: number;
  /** Size multiplier gained over the life (1 = doubles). */
  grow?: number;
  /** Downwards acceleration, negative rises. */
  gravity?: number;
  /** Speed lost per second (exponential). */
  drag?: number;
  rot?: number;
  spin?: number;
  /** A flipbook sprite starts at this frame and reaches the last one when it dies. */
  frame?: number;
}

/**
 * A pooled cloud of camera-facing sprites with per-particle colour, size, fade, drag and gravity. With a flipbook sheet each sprite steps
 * through the frames over its life (and can turn), otherwise it is a soft round dot.
 */
export class Cloud {
  readonly points: THREE.Points;
  private readonly pos: Float32Array;
  private readonly vel: Float32Array;
  private readonly size: Float32Array;
  private readonly size0: Float32Array;
  private readonly alpha: Float32Array;
  private readonly alpha0: Float32Array;
  private readonly color: Float32Array;
  private readonly flip: Float32Array;
  private readonly life: Float32Array;
  private readonly maxLife: Float32Array;
  private readonly grow: Float32Array;
  private readonly gravity: Float32Array;
  private readonly drag: Float32Array;
  private readonly rot0: Float32Array;
  private readonly spin: Float32Array;
  private readonly frame0: Float32Array;
  private cursor = 0;
  private readonly names: string[];

  constructor(
    private readonly max: number,
    map: THREE.Texture,
    additive: boolean,
    private readonly flipbook = false,
    /** For a flipbook: where in its life a sprite starts to fade out (the sheet itself already thins). */
    private readonly fadeFrom = 0.5,
  ) {
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.size0 = new Float32Array(max);
    this.alpha = new Float32Array(max);
    this.alpha0 = new Float32Array(max);
    this.color = new Float32Array(max * 3);
    this.flip = new Float32Array(max * 2);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.grow = new Float32Array(max);
    this.gravity = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.rot0 = new Float32Array(max);
    this.spin = new Float32Array(max);
    this.frame0 = new Float32Array(max);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1));
    geo.setAttribute('aColor', new THREE.BufferAttribute(this.color, 3));
    this.names = ['position', 'aSize', 'aAlpha', 'aColor'];
    if (flipbook) {
      geo.setAttribute('aFlip', new THREE.BufferAttribute(this.flip, 2));
      this.names.push('aFlip');
    }
    const mat = flipbook
      ? flipMaterial(map, additive)
      : new THREE.ShaderMaterial({
          uniforms: { uMap: { value: map } },
          vertexShader: SOFT_VERT,
          fragmentShader: SOFT_FRAG,
          transparent: true,
          depthWrite: false,
          blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
        });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 7 : 5;
    this.points.visible = false;
  }

  emit(s: Spawn): void {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    this.pos[i * 3] = s.x;
    this.pos[i * 3 + 1] = s.y;
    this.pos[i * 3 + 2] = s.z;
    this.vel[i * 3] = s.vx ?? 0;
    this.vel[i * 3 + 1] = s.vy ?? 0;
    this.vel[i * 3 + 2] = s.vz ?? 0;
    this.size0[i] = this.size[i] = s.size;
    this.life[i] = this.maxLife[i] = s.life;
    this.color[i * 3] = s.r ?? 1;
    this.color[i * 3 + 1] = s.g ?? 1;
    this.color[i * 3 + 2] = s.b ?? 1;
    this.alpha0[i] = s.alpha ?? 1;
    this.grow[i] = s.grow ?? 0;
    this.gravity[i] = s.gravity ?? 0;
    this.drag[i] = s.drag ?? 0;
    this.rot0[i] = s.rot ?? 0;
    this.spin[i] = s.spin ?? 0;
    this.frame0[i] = s.frame ?? 0;
    this.points.visible = true;
  }

  update(dt: number): void {
    if (!this.points.visible) return;
    let alive = 0;
    for (let i = 0; i < this.max; i++) {
      const l = this.life[i]!;
      if (l <= 0) {
        this.alpha[i] = 0;
        continue;
      }
      alive++;
      this.life[i] = l - dt;
      const k = 1 - l / this.maxLife[i]!;
      const d = this.drag[i]! > 0 ? Math.exp(-this.drag[i]! * dt) : 1;
      this.vel[i * 3 + 1] = this.vel[i * 3 + 1]! - this.gravity[i]! * dt;
      this.vel[i * 3] *= d;
      this.vel[i * 3 + 1] *= d;
      this.vel[i * 3 + 2] *= d;
      this.pos[i * 3] += this.vel[i * 3]! * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1]! * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2]! * dt;
      if (this.flipbook) {
        this.alpha[i] = this.alpha0[i]! * Math.min(1, k / 0.06) * (1 - smooth(this.fadeFrom, 1, k));
        const f0 = this.frame0[i]!;
        this.flip[i * 2] = f0 + k * (FLIP_FRAMES - 1 - f0);
        this.flip[i * 2 + 1] = this.rot0[i]! + this.spin[i]! * k * this.maxLife[i]!;
      } else {
        this.alpha[i] = this.alpha0[i]! * (1 - k) * (k < 0.08 ? k / 0.08 : 1);
      }
      this.size[i] = this.size0[i]! * (1 + this.grow[i]! * k);
    }
    this.points.visible = alive > 0;
    const geo = this.points.geometry;
    for (const name of this.names) (geo.getAttribute(name) as THREE.BufferAttribute).needsUpdate = true;
  }

  /** Sprites alive right now (a debug read-out). */
  get alive(): number {
    let n = 0;
    for (let i = 0; i < this.max; i++) if (this.life[i]! > 0) n++;
    return n;
  }

  clear(): void {
    this.life.fill(0);
    this.alpha.fill(0);
    this.points.visible = false;
  }
}

function starTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff';
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 30 : 12;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const x = 32 + Math.cos(a) * r;
    const y = 32 + Math.sin(a) * r;
    if (i === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.closePath();
  g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A ring of light that opens on the ground: transparent in the middle, bright near the rim, soft on both sides. */
function ringTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,190,110,0)');
  grad.addColorStop(0.5, 'rgba(255,170,80,0)');
  grad.addColorStop(0.74, 'rgba(255,200,130,0.35)');
  grad.addColorStop(0.86, 'rgba(255,245,225,0.95)');
  grad.addColorStop(0.94, 'rgba(255,210,140,0.35)');
  grad.addColorStop(1, 'rgba(255,170,80,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

interface Ring {
  x: number;
  y: number;
  z: number;
  age: number;
  life: number;
  radius: number;
  tint: [number, number, number];
}

const MAX_RINGS = 8;

/** The shockwave: rings of light that race out over the road from a burst. */
class Shockwaves {
  readonly mesh: THREE.InstancedMesh;
  private readonly rings: Ring[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly c = new THREE.Color();

  constructor() {
    const geo = new THREE.PlaneGeometry(2, 2);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({ map: ringTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX_RINGS);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.renderOrder = 6;
  }

  add(x: number, y: number, z: number, radius: number, life: number, tint: [number, number, number]): void {
    if (this.rings.length >= MAX_RINGS) this.rings.shift();
    this.rings.push({ x, y, z, age: 0, life, radius, tint });
  }

  update(dt: number): void {
    let n = 0;
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i]!;
      r.age += dt;
      if (r.age >= r.life) this.rings.splice(i, 1);
    }
    for (const r of this.rings) {
      const k = r.age / r.life;
      const open = 1 - Math.pow(1 - k, 2.4); // fast at first, then it settles
      this.p.set(r.x, r.y, r.z);
      this.m.compose(this.p, this.q.identity(), this.s.setScalar(0.6 + r.radius * open));
      this.mesh.setMatrixAt(n, this.m);
      const f = (1 - k) * (1 - k) * 1.25;
      this.mesh.setColorAt(n, this.c.setRGB(r.tint[0] * f, r.tint[1] * f, r.tint[2] * f));
      n++;
    }
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (n > 0) {
      this.mesh.instanceMatrix.needsUpdate = true;
      if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    }
  }

  clear(): void {
    this.rings.length = 0;
    this.mesh.count = 0;
    this.mesh.visible = false;
  }
}

const DEBRIS_COLORS = [0x4a4540, 0x5b554e, 0x6a6760, 0x7a3b1e, 0x8a8f96, 0x3a2e28, 0x9a8a6a];

/** Chunks of wreck: tumbling slabs that fly out, bounce off the road and settle before they vanish. One draw call. */
class Debris {
  readonly mesh: THREE.InstancedMesh;
  private readonly max: number;
  private readonly pos: Float32Array;
  private readonly vel: Float32Array;
  private readonly rot: Float32Array;
  private readonly spin: Float32Array;
  private readonly dim: Float32Array;
  private readonly life: Float32Array;
  private readonly floor: Float32Array;
  private readonly settled: Uint8Array;
  private cursor = 0;
  private active = false;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly c = new THREE.Color();

  constructor(max: number) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.rot = new Float32Array(max * 3);
    this.spin = new Float32Array(max * 3);
    this.dim = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.floor = new Float32Array(max);
    this.settled = new Uint8Array(max);
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75, metalness: 0.35 }), max);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.count = 0;
    this.mesh.visible = false;
    for (let i = 0; i < max; i++) this.mesh.setColorAt(i, this.c.setHex(0x333333));
  }

  burst(x: number, y: number, z: number, ground: number, count: number): void {
    for (let n = 0; n < count; n++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % this.max;
      const a = rnd(0, TAU);
      const h = rnd(3, 11);
      this.pos[i * 3] = x + rnd(-0.6, 0.6);
      this.pos[i * 3 + 1] = y;
      this.pos[i * 3 + 2] = z + rnd(-0.6, 0.6);
      this.vel[i * 3] = Math.cos(a) * h;
      this.vel[i * 3 + 1] = rnd(5, 13);
      this.vel[i * 3 + 2] = Math.sin(a) * h;
      for (let k = 0; k < 3; k++) {
        this.rot[i * 3 + k] = rnd(0, TAU);
        this.spin[i * 3 + k] = rnd(-12, 12);
      }
      const sz = rnd(0.09, 0.26);
      this.dim[i * 3] = sz * rnd(0.6, 1.8);
      this.dim[i * 3 + 1] = sz * rnd(0.25, 0.8);
      this.dim[i * 3 + 2] = sz * rnd(0.6, 1.5);
      this.life[i] = rnd(1.8, 3.2);
      this.floor[i] = ground + 0.1;
      this.settled[i] = 0;
      this.mesh.setColorAt(i, this.c.setHex(DEBRIS_COLORS[Math.floor(Math.random() * DEBRIS_COLORS.length)]!));
    }
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.active = true;
  }

  update(dt: number): void {
    if (!this.active) return;
    let top = 0;
    for (let i = 0; i < this.max; i++) {
      const l = this.life[i]!;
      if (l <= 0) {
        this.m.makeScale(0, 0, 0);
        this.mesh.setMatrixAt(i, this.m);
        continue;
      }
      top = i + 1;
      this.life[i] = l - dt;
      if (!this.settled[i]) {
        this.vel[i * 3 + 1] = this.vel[i * 3 + 1]! - 22 * dt;
        this.pos[i * 3] += this.vel[i * 3]! * dt;
        this.pos[i * 3 + 1] += this.vel[i * 3 + 1]! * dt;
        this.pos[i * 3 + 2] += this.vel[i * 3 + 2]! * dt;
        for (let k = 0; k < 3; k++) this.rot[i * 3 + k] += this.spin[i * 3 + k]! * dt;
        if (this.pos[i * 3 + 1]! < this.floor[i]!) {
          this.pos[i * 3 + 1] = this.floor[i]!;
          const up = -this.vel[i * 3 + 1]! * 0.38;
          this.vel[i * 3] *= 0.62;
          this.vel[i * 3 + 2] *= 0.62;
          for (let k = 0; k < 3; k++) this.spin[i * 3 + k] *= 0.55;
          if (up < 1.2) {
            this.settled[i] = 1;
            this.vel[i * 3 + 1] = 0;
          } else this.vel[i * 3 + 1] = up;
        }
      }
      const fade = Math.min(1, l / 0.35); // they shrink away at the very end
      this.p.set(this.pos[i * 3]!, this.pos[i * 3 + 1]!, this.pos[i * 3 + 2]!);
      this.q.setFromEuler(this.e.set(this.rot[i * 3]!, this.rot[i * 3 + 1]!, this.rot[i * 3 + 2]!));
      this.s.set(this.dim[i * 3]! * fade, this.dim[i * 3 + 1]! * fade, this.dim[i * 3 + 2]! * fade);
      this.m.compose(this.p, this.q, this.s);
      this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.count = top;
    this.mesh.visible = top > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (top === 0) this.active = false;
  }

  clear(): void {
    this.life.fill(0);
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.active = false;
  }
}

/**
 * The weapons' effects. A rocket leaves a flame and a trail of billowing smoke; a burst is a flash, a fireball and rolling flames (flipbook
 * sprites), a column of black smoke, a ring of dust, flying sparks, tumbling wreckage and a shockwave over the road; bullets strike sparks, a launcher
 * or a gun breathes out smoke, a car grinding a wall throws sparks. Pooled clouds: flipbook smoke (normal blend), flipbook fire, soft glow and stars (additive).
 */
export class Particles {
  /** QA only (the debug API): 0.1 plays every effect ten times slower so a burst can be inspected frame by frame. */
  static timeScale = 1;
  readonly group = new THREE.Group();
  private readonly smoke: Cloud;
  private readonly fire: Cloud;
  private readonly glow: Cloud;
  private readonly stars: Cloud;
  private readonly waves = new Shockwaves();
  private readonly debris: Debris;

  constructor(lowQuality = false) {
    const k = lowQuality ? 0.5 : 1;
    const sheets = flipSheets(lowQuality);
    this.smoke = new Cloud(Math.round(340 * k), sheets.smoke, false, true, 0.45);
    this.fire = new Cloud(Math.round(120 * k), sheets.fire, true, true, 0.7);
    this.glow = new Cloud(Math.round(360 * k), softSpriteTexture(), true);
    this.stars = new Cloud(Math.round(120 * k), starTexture(), true);
    this.debris = new Debris(Math.round(40 * k));
    this.group.add(this.smoke.points, this.fire.points, this.glow.points, this.stars.points, this.waves.mesh, this.debris.mesh);
  }

  /** One frame of a rocket's flight at (x, y, z), moving with velocity (vx, vz): a flame, a puff of smoke now and then, a glow and a star. */
  trail(x: number, y: number, z: number, vx: number, vz: number, owner: 'player' | 'police' | 'rival', frame: number): void {
    this.fire.emit({ x: x - vx * 0.02, y, z: z - vz * 0.02, size: 1.15, life: 0.17, r: 1.5, g: 1.3, b: 1.1, alpha: 0.95, grow: -0.2, rot: rnd(0, TAU) });
    if (frame % 2 === 0) {
      this.smoke.emit({ x: x - vx * 0.012, y, z: z - vz * 0.012, vx: rnd(-0.4, 0.4), vy: rnd(0.2, 0.8), vz: rnd(-0.4, 0.4), size: rnd(1.0, 1.5), life: rnd(0.9, 1.3), r: 0.96, g: 0.96, b: 0.97, alpha: 0.7, grow: 1.5, drag: 0.6, rot: rnd(0, TAU), spin: rnd(-1, 1) });
    }
    this.glow.emit({ x, y, z, size: 0.9, life: 0.12, r: 1, g: 0.62, b: 0.2, alpha: 0.9, grow: -0.4 });
    if (frame % 3 === 0) {
      const c = owner === 'police' ? [1, 0.95, 0.4] : owner === 'rival' ? [0.6, 1, 0.5] : [1, 0.82, 0.25];
      this.stars.emit({ x, y, z, vx: rnd(-1.2, 1.2), vy: rnd(0.2, 1.4), vz: rnd(-1.2, 1.2), size: rnd(0.45, 0.7), life: rnd(0.5, 0.8), r: c[0]!, g: c[1]!, b: c[2]!, grow: -0.3 });
    }
  }

  /** Smoke and a flash from a launcher or a gun muzzle. */
  muzzle(x: number, y: number, z: number, heading: number, rocket: boolean): void {
    const dx = Math.sin(heading);
    const dz = Math.cos(heading);
    const n = rocket ? 8 : 2;
    for (let i = 0; i < n; i++) {
      const s = rocket ? rnd(2, 6) : rnd(0.5, 2);
      this.smoke.emit({ x, y, z, vx: -dx * s * 0.5 + rnd(-1.2, 1.2), vy: rnd(0.3, 1.4), vz: -dz * s * 0.5 + rnd(-1.2, 1.2), size: rnd(0.8, rocket ? 1.8 : 0.9), life: rnd(0.7, 1.2), r: 0.9, g: 0.9, b: 0.92, alpha: 0.65, grow: 1.5, drag: 1.2, rot: rnd(0, TAU), spin: rnd(-1.2, 1.2) });
    }
    if (rocket) {
      this.glow.emit({ x: x + dx * 0.3, y, z: z + dz * 0.3, size: 1.8, life: 0.14, r: 1, g: 0.7, b: 0.25, grow: -0.5 });
      this.fire.emit({ x: x - dx * 0.6, y, z: z - dz * 0.6, vx: -dx * 4, vz: -dz * 4, size: 1.9, life: 0.3, r: 1.4, g: 1.2, b: 1, alpha: 0.9, grow: 0.6, drag: 3, rot: rnd(0, TAU) });
    }
  }

  /**
   * A burst at (x, y, z): flash, fireball and rolling flames, a black column and grey after-smoke, a ring of dust, sparks, wreckage, and a
   * shockwave that opens on the road. `ground` is the road below (the shockwave and the wreckage use it).
   */
  explosion(x: number, y: number, z: number, ground = y - 1): void {
    const g = ground;
    this.glow.emit({ x, y: g + 1.2, z, size: 10, life: 0.14, r: 3, g: 2.5, b: 1.7, alpha: 1, grow: -0.3 });
    // the fireball: a cluster of big flames that billow out and burn from white-yellow to red
    for (let i = 0; i < 9; i++) {
      const a = rnd(0, TAU);
      const d = rnd(0, 1.1);
      const sp = rnd(0.5, 3.5);
      this.fire.emit({ x: x + Math.cos(a) * d, y: g + rnd(0.7, 1.8), z: z + Math.sin(a) * d, vx: Math.cos(a) * sp, vy: rnd(0.8, 3.5), vz: Math.sin(a) * sp, size: rnd(3.4, 5.6), life: rnd(0.7, 1.1), r: 1, g: 0.88, b: 0.78, alpha: 0.8, grow: 0.7, drag: 2.2, rot: rnd(0, TAU), spin: rnd(-1.4, 1.4) });
    }
    // flames licking upwards, quicker and smaller
    for (let i = 0; i < 6; i++) {
      const a = rnd(0, TAU);
      this.fire.emit({ x: x + Math.cos(a) * 0.5, y: g + rnd(1, 1.8), z: z + Math.sin(a) * 0.5, vx: Math.cos(a) * rnd(0.3, 1.8), vy: rnd(3, 7), vz: Math.sin(a) * rnd(0.3, 1.8), size: rnd(1.8, 3), life: rnd(0.5, 0.9), r: 1, g: 0.85, b: 0.7, alpha: 0.85, grow: 0.5, drag: 1.2, rot: rnd(0, TAU), spin: rnd(-2, 2) });
    }
    // the column of black smoke
    for (let i = 0; i < 13; i++) {
      this.smoke.emit({ x: x + rnd(-1, 1), y: g + rnd(0.8, 2), z: z + rnd(-1, 1), vx: rnd(-1.6, 1.6), vy: rnd(2.5, 6.5), vz: rnd(-1.6, 1.6), size: rnd(3, 5.2), life: rnd(2.1, 3.4), r: 0.27, g: 0.25, b: 0.24, alpha: 0.9, grow: 1.5, gravity: -0.7, drag: 0.9, rot: rnd(0, TAU), spin: rnd(-0.5, 0.5) });
    }
    // grey smoke that hangs on after the flames are gone
    for (let i = 0; i < 6; i++) {
      this.smoke.emit({ x: x + rnd(-1.5, 1.5), y: g + rnd(1, 2.5), z: z + rnd(-1.5, 1.5), vx: rnd(-1, 1), vy: rnd(1, 3), vz: rnd(-1, 1), size: rnd(3.2, 5.5), life: rnd(3.2, 4.6), r: 0.58, g: 0.57, b: 0.57, alpha: 0.5, grow: 1.4, gravity: -0.25, drag: 0.7, rot: rnd(0, TAU), spin: rnd(-0.4, 0.4), frame: 2 });
    }
    // a ring of dust thrown out along the road
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * TAU + rnd(-0.2, 0.2);
      const sp = rnd(6, 10);
      this.smoke.emit({ x, y: g + 0.55, z, vx: Math.cos(a) * sp, vy: rnd(0.2, 0.8), vz: Math.sin(a) * sp, size: rnd(2.2, 3.4), life: rnd(0.9, 1.5), r: 0.64, g: 0.59, b: 0.52, alpha: 0.55, grow: 1.2, gravity: -0.1, drag: 3.2, rot: rnd(0, TAU), spin: rnd(-1, 1) });
    }
    // sparks
    for (let i = 0; i < 22; i++) {
      this.glow.emit({ x, y: g + 0.8, z, vx: rnd(-9, 9), vy: rnd(2, 10), vz: rnd(-9, 9), size: rnd(0.18, 0.4), life: rnd(0.5, 1.1), r: 2.4, g: 1.7, b: 0.6, grow: -0.4, gravity: 14 });
    }
    this.debris.burst(x, g + 1, z, g, 22);
    this.waves.add(x, g + 0.2, z, 12, 0.55, [1, 0.85, 0.6]);
    this.waves.add(x, g + 0.22, z, 7.5, 0.8, [1, 0.5, 0.2]);
  }

  /** A bullet strikes a car: a few sparks. */
  sparks(x: number, y: number, z: number): void {
    for (let i = 0; i < 4; i++) this.glow.emit({ x, y, z, vx: rnd(-4, 4), vy: rnd(1, 4), vz: rnd(-4, 4), size: rnd(0.25, 0.4), life: rnd(0.2, 0.4), r: 1.6, g: 1.3, b: 0.7, grow: -0.5, gravity: 10 });
  }

  /**
   * A car grinding along a wall: a spray of bright sparks thrown back and out from (x, y, z). (tx, tz) is the way the car travels, (ox, oz) points from
   * the car out towards the wall; `speed` is the speed along the wall in m/s.
   */
  scrape(x: number, y: number, z: number, tx: number, tz: number, ox: number, oz: number, speed: number): void {
    const n = speed > 12 ? 4 : 2;
    for (let i = 0; i < n; i++) {
      const back = speed * rnd(0.08, 0.3);
      const out = rnd(0.4, 2.2);
      this.glow.emit({ x: x + tx * rnd(-1.4, 1.4), y: y + rnd(-0.15, 0.2), z: z + tz * rnd(-1.4, 1.4), vx: -tx * back + ox * out + rnd(-1, 1), vy: rnd(0.4, 3.2), vz: -tz * back + oz * out + rnd(-1, 1), size: rnd(0.18, 0.34), life: rnd(0.18, 0.4), r: 3, g: 2.1, b: 0.8, grow: -0.5, gravity: 13 });
    }
    if (Math.random() < 0.18) {
      this.smoke.emit({ x, y, z, vx: -tx * speed * 0.1 + ox, vy: rnd(0.3, 0.9), vz: -tz * speed * 0.1 + oz, size: rnd(0.5, 0.9), life: rnd(0.5, 0.9), r: 0.8, g: 0.8, b: 0.82, alpha: 0.4, grow: 1.4, drag: 1.5, rot: rnd(0, TAU), spin: rnd(-1, 1) });
    }
  }

  /** A trickle of dark smoke from a wrecked engine (a car with little armour left). */
  engineSmoke(x: number, y: number, z: number, strength: number): void {
    this.smoke.emit({ x: x + rnd(-0.15, 0.15), y, z: z + rnd(-0.15, 0.15), vx: rnd(-0.3, 0.3), vy: rnd(1.2, 2.2), vz: rnd(-0.3, 0.3), size: rnd(0.7, 1.2) * (0.7 + strength * 0.6), life: rnd(1.0, 1.7), r: 0.2 + (1 - strength) * 0.4, g: 0.19 + (1 - strength) * 0.4, b: 0.19 + (1 - strength) * 0.4, alpha: 0.5 + strength * 0.3, grow: 1.6, gravity: -0.4, drag: 0.5, rot: rnd(0, TAU), spin: rnd(-0.8, 0.8) });
    if (strength > 0.7 && Math.random() < 0.3) this.fire.emit({ x, y: y + 0.1, z, vy: rnd(1, 2), size: rnd(0.5, 0.9), life: rnd(0.25, 0.45), r: 1.3, g: 1, b: 0.8, alpha: 0.8, grow: 0.2, rot: rnd(0, TAU) });
  }

  update(rawDt: number): void {
    const dt = rawDt * Particles.timeScale;
    this.smoke.update(dt);
    this.fire.update(dt);
    this.glow.update(dt);
    this.stars.update(dt);
    this.waves.update(dt);
    this.debris.update(dt);
  }

  clear(): void {
    this.smoke.clear();
    this.fire.clear();
    this.glow.clear();
    this.stars.clear();
    this.waves.clear();
    this.debris.clear();
  }
}
