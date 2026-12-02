import * as THREE from 'three';
import { softSpriteTexture } from '../world/textures';

const VERT = /* glsl */ `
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

const FRAG = /* glsl */ `
uniform sampler2D uMap;
varying float vAlpha;
varying vec3 vColor;
void main() {
  float a = texture2D(uMap, gl_PointCoord).a * vAlpha;
  gl_FragColor = vec4(vColor, a);
}`;

/** A pooled cloud of camera-facing sprites with per-particle colour, size, fade and gravity. */
class Cloud {
  readonly points: THREE.Points;
  private readonly pos: Float32Array;
  private readonly vel: Float32Array;
  private readonly size: Float32Array;
  private readonly size0: Float32Array;
  private readonly alpha: Float32Array;
  private readonly alpha0: Float32Array;
  private readonly color: Float32Array;
  private readonly life: Float32Array;
  private readonly maxLife: Float32Array;
  private readonly grow: Float32Array;
  private readonly gravity: Float32Array;
  private cursor = 0;

  constructor(
    private readonly max: number,
    map: THREE.Texture,
    additive: boolean,
  ) {
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.size0 = new Float32Array(max);
    this.alpha = new Float32Array(max);
    this.alpha0 = new Float32Array(max);
    this.color = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.grow = new Float32Array(max);
    this.gravity = new Float32Array(max);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1));
    geo.setAttribute('aColor', new THREE.BufferAttribute(this.color, 3));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: map } },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 7 : 5;
  }

  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number, r: number, g: number, b: number, alpha: number, grow: number, gravity: number): void {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    this.pos[i * 3] = x;
    this.pos[i * 3 + 1] = y;
    this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx;
    this.vel[i * 3 + 1] = vy;
    this.vel[i * 3 + 2] = vz;
    this.size0[i] = this.size[i] = size;
    this.life[i] = this.maxLife[i] = life;
    this.color[i * 3] = r;
    this.color[i * 3 + 1] = g;
    this.color[i * 3 + 2] = b;
    this.alpha0[i] = alpha;
    this.grow[i] = grow;
    this.gravity[i] = gravity;
  }

  update(dt: number): void {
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
      this.vel[i * 3 + 1] = this.vel[i * 3 + 1]! - this.gravity[i]! * dt;
      this.pos[i * 3] += this.vel[i * 3]! * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1]! * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2]! * dt;
      this.alpha[i] = this.alpha0[i]! * (1 - k) * (k < 0.08 ? k / 0.08 : 1);
      this.size[i] = this.size0[i]! * (1 + this.grow[i]! * k);
    }
    this.points.visible = alive > 0;
    for (const name of ['position', 'aSize', 'aAlpha', 'aColor']) (this.points.geometry.getAttribute(name) as THREE.BufferAttribute).needsUpdate = true;
  }

  clear(): void {
    this.life.fill(0);
    this.alpha.fill(0);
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

const rnd = (a: number, b: number): number => a + Math.random() * (b - a);

/**
 * Cartoon effects for the weapons: rockets leave a trail of white smoke puffs and little yellow stars, a burst is fire, a column of smoke and flying
 * debris, bullets strike sparks, a launcher or a gun breathes out smoke. Three pooled clouds (normal-blended smoke, additive glow, additive stars).
 */
export class Particles {
  readonly group = new THREE.Group();
  private readonly smoke: Cloud;
  private readonly glow: Cloud;
  private readonly stars: Cloud;

  constructor(lowQuality = false) {
    const soft = softSpriteTexture();
    const k = lowQuality ? 0.5 : 1;
    this.smoke = new Cloud(Math.round(520 * k), soft, false);
    this.glow = new Cloud(Math.round(260 * k), soft, true);
    this.stars = new Cloud(Math.round(200 * k), starTexture(), true);
    this.group.add(this.smoke.points, this.glow.points, this.stars.points);
  }

  /** One frame of a rocket's trail at (x, y, z), moving with velocity (vx, vz): a puff of smoke now and then and a star. */
  trail(x: number, y: number, z: number, vx: number, vz: number, owner: 'player' | 'police' | 'rival', frame: number): void {
    if (frame % 2 === 0) {
      this.smoke.emit(x - vx * 0.012, y, z - vz * 0.012, rnd(-0.4, 0.4), rnd(0.2, 0.8), rnd(-0.4, 0.4), rnd(1.1, 1.6), rnd(0.7, 1.0), 0.97, 0.97, 0.98, 0.8, 1.4, 0);
    }
    this.glow.emit(x, y, z, 0, 0, 0, 0.9, 0.12, 1, 0.62, 0.2, 0.9, -0.4, 0);
    if (frame % 3 === 0) {
      const c = owner === 'police' ? [1, 0.95, 0.4] : owner === 'rival' ? [0.6, 1, 0.5] : [1, 0.82, 0.25];
      this.stars.emit(x, y, z, rnd(-1.2, 1.2), rnd(0.2, 1.4), rnd(-1.2, 1.2), rnd(0.45, 0.7), rnd(0.5, 0.8), c[0]!, c[1]!, c[2]!, 1, -0.3, 0);
    }
  }

  /** Smoke and a flash from a launcher or a gun muzzle. */
  muzzle(x: number, y: number, z: number, heading: number, rocket: boolean): void {
    const dx = Math.sin(heading);
    const dz = Math.cos(heading);
    const n = rocket ? 9 : 2;
    for (let i = 0; i < n; i++) {
      const s = rocket ? rnd(2, 6) : rnd(0.5, 2);
      this.smoke.emit(x, y, z, -dx * s * 0.5 + rnd(-1.2, 1.2), rnd(0.3, 1.4), -dz * s * 0.5 + rnd(-1.2, 1.2), rnd(0.8, rocket ? 1.7 : 0.9), rnd(0.6, 1.1), 0.9, 0.9, 0.92, 0.75, 1.5, 0);
    }
    if (rocket) this.glow.emit(x + dx * 0.3, y, z + dz * 0.3, 0, 0, 0, 1.8, 0.14, 1, 0.7, 0.25, 1, -0.5, 0);
  }

  /** A burst: fireball, a column of dark smoke, flying debris and stars. */
  explosion(x: number, y: number, z: number): void {
    for (let i = 0; i < 12; i++) this.glow.emit(x + rnd(-0.6, 0.6), y + rnd(0, 0.8), z + rnd(-0.6, 0.6), rnd(-3, 3), rnd(0.5, 4), rnd(-3, 3), rnd(2.2, 4.2), rnd(0.35, 0.6), 1, rnd(0.45, 0.8), 0.15, 1, -0.6, 0);
    for (let i = 0; i < 18; i++) this.smoke.emit(x + rnd(-1, 1), y + rnd(0, 1), z + rnd(-1, 1), rnd(-2.5, 2.5), rnd(1.5, 5), rnd(-2.5, 2.5), rnd(2.4, 4.6), rnd(1.0, 1.8), 0.22, 0.2, 0.2, 0.85, 1.6, -0.4);
    for (let i = 0; i < 16; i++) this.glow.emit(x, y + 0.5, z, rnd(-9, 9), rnd(2, 9), rnd(-9, 9), rnd(0.25, 0.5), rnd(0.5, 1.0), 1, 0.85, 0.35, 1, -0.4, 14); // sparks with gravity
    for (let i = 0; i < 8; i++) this.smoke.emit(x, y + 0.5, z, rnd(-7, 7), rnd(3, 8), rnd(-7, 7), rnd(0.3, 0.55), rnd(0.8, 1.3), 0.12, 0.12, 0.13, 1, -0.2, 16); // debris chunks
    for (let i = 0; i < 6; i++) this.stars.emit(x, y + 0.8, z, rnd(-5, 5), rnd(2, 6), rnd(-5, 5), rnd(0.6, 0.9), rnd(0.6, 1.0), 1, 0.85, 0.3, 1, -0.3, 6);
  }

  /** A bullet strikes a car: a few sparks. */
  sparks(x: number, y: number, z: number): void {
    for (let i = 0; i < 4; i++) this.glow.emit(x, y, z, rnd(-4, 4), rnd(1, 4), rnd(-4, 4), rnd(0.25, 0.4), rnd(0.2, 0.4), 1, 0.9, 0.5, 1, -0.5, 10);
  }

  update(dt: number): void {
    this.smoke.update(dt);
    this.glow.update(dt);
    this.stars.update(dt);
  }

  clear(): void {
    this.smoke.clear();
    this.glow.clear();
    this.stars.clear();
  }
}
