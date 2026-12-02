import * as THREE from 'three';
import { Rng, type VehicleState } from '@paname/shared';
import type { CarRig } from './car';
import { softSpriteTexture } from '../world/textures';

const DEFAULT_MAX = 180;

const VERT = /* glsl */ `
attribute float aSize;
attribute float aAlpha;
varying float vAlpha;
void main() {
  vAlpha = aAlpha;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * (320.0 / -mv.z);
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = /* glsl */ `
uniform sampler2D uMap;
uniform vec3 uColor;
varying float vAlpha;
void main() {
  float a = texture2D(uMap, gl_PointCoord).a * vAlpha;
  gl_FragColor = vec4(uColor, a);
}`;

/** Pooled drift smoke + nitro flame cones for one vehicle. */
export class VehicleFx {
  readonly group = new THREE.Group();
  private readonly points: THREE.Points;
  private readonly MAX: number;
  private readonly pos: Float32Array;
  private readonly size: Float32Array;
  private readonly alpha: Float32Array;
  private readonly life: Float32Array;
  private readonly maxLife: Float32Array;
  private readonly vel: Float32Array;
  private cursor = 0;
  /** Seconds of forced rear-tyre smoke (a launch). */
  private forceSmoke = 0;
  private readonly rng = new Rng(99);
  private readonly flames: THREE.Mesh[] = [];
  private readonly tmp = new THREE.Vector3();
  private readonly flameMatNitro = new THREE.MeshBasicMaterial({ color: 0x19d3ff, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
  private readonly flameMatBoost = new THREE.MeshBasicMaterial({ color: 0xff8a1f, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });

  constructor(
    private readonly rig: CarRig,
    maxParticles = DEFAULT_MAX,
  ) {
    this.MAX = maxParticles;
    this.pos = new Float32Array(maxParticles * 3);
    this.size = new Float32Array(maxParticles);
    this.alpha = new Float32Array(maxParticles);
    this.life = new Float32Array(maxParticles);
    this.maxLife = new Float32Array(maxParticles);
    this.vel = new Float32Array(maxParticles * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: softSpriteTexture() }, uColor: { value: new THREE.Color(0xdddddd) } },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.group.add(this.points);

    const coneGeo = new THREE.ConeGeometry(0.11, 0.9, 10);
    coneGeo.rotateX(-Math.PI / 2); // tip points along -Z (behind the car)
    coneGeo.translate(0, 0, -0.45);
    for (const ex of rig.exhaust) {
      const flame = new THREE.Mesh(coneGeo, this.flameMatNitro);
      flame.visible = false;
      ex.add(flame);
      this.flames.push(flame);
    }
  }

  private emit(x: number, y: number, z: number, vx: number, vz: number, size: number): void {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.MAX;
    this.pos[i * 3] = x;
    this.pos[i * 3 + 1] = y;
    this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx;
    this.vel[i * 3 + 1] = this.rng.range(0.4, 1.1);
    this.vel[i * 3 + 2] = vz;
    this.size[i] = size;
    this.life[i] = this.maxLife[i] = this.rng.range(0.6, 1.1);
  }

  /** A burst of rear-tyre smoke for `seconds` (the Charger's launch). */
  burst(seconds: number): void {
    this.forceSmoke = seconds;
  }

  update(v: VehicleState, dt: number): void {
    const sliding = Math.abs(v.slip) > 0.2 && v.u > 8;
    this.forceSmoke = Math.max(0, this.forceSmoke - dt);
    if (sliding || v.drifting || this.forceSmoke > 0) {
      for (const anchor of this.rig.smoke) {
        anchor.getWorldPosition(this.tmp);
        const n = this.forceSmoke > 0 ? 2 : Math.random() < 0.7 ? 1 : 0;
        for (let k = 0; k < n; k++) {
          this.emit(this.tmp.x + this.rng.range(-0.2, 0.2), this.tmp.y + 0.1, this.tmp.z + this.rng.range(-0.2, 0.2), v.vx * 0.12 + this.rng.range(-0.6, 0.6), v.vz * 0.12 + this.rng.range(-0.6, 0.6), this.rng.range(0.9, 1.5));
        }
      }
    }
    let alive = 0;
    for (let i = 0; i < this.MAX; i++) {
      const l = this.life[i]!;
      if (l <= 0) {
        this.alpha[i] = 0;
        continue;
      }
      alive++;
      this.life[i] = l - dt;
      const t = 1 - l / this.maxLife[i]!;
      this.pos[i * 3] += this.vel[i * 3]! * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1]! * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2]! * dt;
      this.alpha[i] = (1 - t) * 0.4;
      this.size[i] = this.size[i]! + dt * 1.6;
    }
    this.points.visible = alive > 0;
    (this.points.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.points.geometry.getAttribute('aSize') as THREE.BufferAttribute).needsUpdate = true;
    (this.points.geometry.getAttribute('aAlpha') as THREE.BufferAttribute).needsUpdate = true;

    const boosting = v.nitroOn || v.boostTime > 0;
    for (const f of this.flames) {
      f.visible = boosting;
      if (boosting) {
        f.material = v.nitroOn ? this.flameMatNitro : this.flameMatBoost;
        const flick = 0.8 + Math.random() * 0.5;
        f.scale.set(1, 1, (v.nitroOn ? 1.6 : 1.0) * flick);
      }
    }
  }
}
