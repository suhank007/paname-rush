import * as THREE from 'three';
import type { Quality } from '../core/config';

const VERT = /* glsl */ `
attribute vec3 seed;
attribute float tail;
uniform float uTime;
uniform vec3 uCam;
uniform float uSize;
uniform float uHeight;
uniform float uSpeed;
uniform float uLen;
uniform vec2 uWind;
varying float vFade;
void main() {
  // a fixed lattice of drops that wraps around the camera, so the rain always surrounds the player
  vec2 u = fract(seed.xz - uCam.xz / uSize + 0.5) - 0.5;
  float fall = fract(seed.y - uTime * uSpeed / uHeight);
  vec3 p = vec3(uCam.x + u.x * uSize, uCam.y - 5.0 + fall * uHeight, uCam.z + u.y * uSize);
  p.xz += uWind * (fall * uHeight * 0.18);
  p.y += tail * uLen;
  p.xz -= uWind * tail * uLen * 0.9;
  vFade = 1.0 - tail * 0.65;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const FRAG = /* glsl */ `
uniform float uAlpha;
varying float vFade;
void main() { gl_FragColor = vec4(0.78, 0.85, 0.93, uAlpha * vFade); }`;

/** Streaks of rain in a box that follows the camera: one draw call, all motion on the GPU. */
export class RainFx {
  readonly object: THREE.LineSegments;
  private readonly mat: THREE.ShaderMaterial;

  constructor(quality: Quality) {
    const n = quality === 'high' ? 2600 : 1100;
    const seed = new Float32Array(n * 2 * 3);
    const tail = new Float32Array(n * 2);
    // deterministic scatter (no Math.random: the same drops every run, which keeps screenshots comparable)
    let s = 0x2545f491;
    const rnd = (): number => {
      s = (Math.imul(s, 1664525) + 1013904223) | 0;
      return ((s >>> 8) & 0xffffff) / 0x1000000;
    };
    for (let i = 0; i < n; i++) {
      const x = rnd();
      const y = rnd();
      const z = rnd();
      for (let k = 0; k < 2; k++) {
        const o = (i * 2 + k) * 3;
        seed[o] = x;
        seed[o + 1] = y;
        seed[o + 2] = z;
        tail[i * 2 + k] = k;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 2 * 3), 3));
    g.setAttribute('seed', new THREE.BufferAttribute(seed, 3));
    g.setAttribute('tail', new THREE.BufferAttribute(tail, 1));
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTime: { value: 0 },
        uCam: { value: new THREE.Vector3() },
        uSize: { value: 44 },
        uHeight: { value: 26 },
        uSpeed: { value: 22 },
        uLen: { value: 1.5 },
        uWind: { value: new THREE.Vector2(0.18, 0.06) },
        uAlpha: { value: 0.32 },
      },
    });
    this.object = new THREE.LineSegments(g, this.mat);
    this.object.frustumCulled = false;
    this.object.renderOrder = 20;
    this.object.visible = false;
  }

  setActive(on: boolean): void {
    this.object.visible = on;
  }

  update(timeS: number, camera: THREE.Vector3): void {
    if (!this.object.visible) return;
    this.mat.uniforms['uTime']!.value = timeS;
    (this.mat.uniforms['uCam']!.value as THREE.Vector3).copy(camera);
  }

  dispose(): void {
    this.object.geometry.dispose();
    this.mat.dispose();
  }
}
