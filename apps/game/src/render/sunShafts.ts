import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import type { TimeOfDay } from '../core/config';

/** How strong the shafts are for each time of day (the low evening sun is where they earn their keep). Night and rain switch them off. */
const BASE: Record<TimeOfDay, number> = { morning: 0.55, sunset: 1, night: 0 };

/** 0..1: how much of the shaft effect to show for this light. */
export function shaftStrength(tod: TimeOfDay, night: number, rain: number): number {
  return BASE[tod] * (1 - Math.min(1, Math.max(0, night))) * (1 - Math.min(1, Math.max(0, rain)));
}

export interface SunOnScreen {
  /** Position in 0..1 texture space (0,0 at the bottom left, the same as a UV). */
  u: number;
  v: number;
  /** 0..1: fades out as the sun leaves the front of the camera or drifts far outside the picture. */
  weight: number;
}

const WHITE = new THREE.Color(1, 1, 1);
const _p = new THREE.Vector3();
const _f = new THREE.Vector3();

/** Where the sun (a direction, infinitely far) lands in the picture, or weight 0 when it is behind the camera or well off to the side. */
export function sunOnScreen(camera: THREE.PerspectiveCamera, dir: THREE.Vector3, out: SunOnScreen): SunOnScreen {
  camera.getWorldDirection(_f);
  const facing = _f.dot(dir);
  out.weight = 0;
  if (facing <= 0.05) return out;
  _p.copy(camera.position).addScaledVector(dir, 1000).project(camera);
  out.u = _p.x * 0.5 + 0.5;
  out.v = _p.y * 0.5 + 0.5;
  // the sky around the sun still lights the street when the sun itself has just left the frame
  const off = Math.max(Math.abs(_p.x), Math.abs(_p.y));
  out.weight = THREE.MathUtils.smoothstep(facing, 0.05, 0.35) * (1 - THREE.MathUtils.smoothstep(off, 1.4, 2.4));
  return out;
}

const SAMPLES = 28;

/**
 * Pass 1, at half resolution: for every pixel, walk toward the sun and add up how much open sky (and how much of the sun's glow) it can see.
 * Sky is where the scene's depth buffer was never written, so no second render of the scene is needed.
 */
const SHAFT_SHADER = {
  uniforms: {
    tDepth: { value: null as THREE.Texture | null },
    uSun: { value: new THREE.Vector2(0.5, 0.5) },
    uAspect: { value: 1 },
    uGlow: { value: 12 },
    uReach: { value: 0.96 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = vec4(position.xy, 0.0, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDepth;
    uniform vec2 uSun;
    uniform float uAspect;
    uniform float uGlow;
    uniform float uReach;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    float openSky(vec2 uv) {
      if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return 0.0;
      float sky = step(0.99999, texture2D(tDepth, uv).x);
      vec2 q = (uv - uSun) * vec2(uAspect, 1.0);
      return sky * exp(-dot(q, q) * uGlow);
    }
    void main() {
      vec2 step1 = (uSun - vUv) * uReach / ${SAMPLES}.0;
      // a different starting point for every pixel turns the banding of a few samples into fine noise
      vec2 uv = vUv + step1 * hash(gl_FragCoord.xy);
      float acc = 0.0;
      float w = 1.0;
      for (int i = 0; i < ${SAMPLES}; i++) {
        acc += openSky(uv) * w;
        w *= 0.972;
        uv += step1;
      }
      gl_FragColor = vec4(vec3(acc / ${SAMPLES}.0), 1.0);
    }`,
};

/** Pass 2: lays the shafts over the picture in the sun's colour (additive, before bloom and tone mapping, so they are real light). */
const ADD_SHADER = {
  uniforms: {
    tShafts: { value: null as THREE.Texture | null },
    uColor: { value: new THREE.Color(1, 0.8, 0.5) },
  },
  vertexShader: SHAFT_SHADER.vertexShader,
  fragmentShader: /* glsl */ `
    uniform sampler2D tShafts;
    uniform vec3 uColor;
    varying vec2 vUv;
    void main() {
      // the curve keeps the faint broad glare down and the crisp beams up, so the street is striped rather than fogged
      float s = pow(texture2D(tShafts, vUv).r, 1.7);
      gl_FragColor = vec4(uColor * s, 1.0);
    }`,
};

/**
 * Crepuscular rays: the sun's light stripes the street between the buildings at sunrise and sunset. A screen-space radial march at half
 * resolution (about 0.8 million pixels by 28 reads on a full-HD screen), so it is cheap, and it only runs when the sun is in front of the camera.
 * It sits in the composer straight after the scene pass (only that buffer holds the scene's depth) and never swaps buffers.
 */
export class SunShaftsPass extends Pass {
  private readonly rt: THREE.WebGLRenderTarget;
  private readonly march: THREE.ShaderMaterial;
  private readonly add: THREE.ShaderMaterial;
  private readonly quad: FullScreenQuad;
  private readonly sun: SunOnScreen = { u: 0.5, v: 0.5, weight: 0 };
  private readonly tint = new THREE.Color(1, 0.8, 0.5);
  private gain = 0;
  /** 0..1, set every frame from the light (see {@link shaftStrength}). */
  strength = 0;
  /** How bright the shafts get at full strength (one sunset's worth: the morning is dimmer through {@link shaftStrength}). */
  intensity = 0.5;
  /** The sun as a unit direction. */
  readonly direction = new THREE.Vector3(0, 1, 0);

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    width: number,
    height: number,
  ) {
    super();
    this.needsSwap = false;
    this.rt = new THREE.WebGLRenderTarget(Math.max(1, width >> 1), Math.max(1, height >> 1), { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false });
    this.rt.texture.name = 'sunShafts.rt';
    this.march = new THREE.ShaderMaterial({ ...SHAFT_SHADER, uniforms: THREE.UniformsUtils.clone(SHAFT_SHADER.uniforms), depthTest: false, depthWrite: false });
    this.add = new THREE.ShaderMaterial({
      ...ADD_SHADER,
      uniforms: THREE.UniformsUtils.clone(ADD_SHADER.uniforms),
      depthTest: false,
      depthWrite: false,
      transparent: true,
      blending: THREE.AdditiveBlending,
    });
    this.quad = new FullScreenQuad(this.march);
  }

  /** The sun's colour (also tinted a touch toward white so the shafts do not go muddy against a warm sky). */
  setColor(c: THREE.Color): void {
    this.tint.copy(c).lerp(WHITE, 0.25);
  }

  /**
   * Called before the frame is drawn: works out where the sun is in the picture and whether there is anything to do. When there is not
   * (night, rain, the sun behind the camera) the caller skips the pass and the depth copy that only this pass needs.
   */
  prepare(): boolean {
    this.gain = 0;
    if (this.strength <= 0.01) return false;
    this.camera.updateMatrixWorld();
    this.camera.matrixWorldInverse.copy(this.camera.matrixWorld).invert();
    sunOnScreen(this.camera, this.direction, this.sun);
    this.gain = this.strength * this.sun.weight;
    return this.gain > 0.01;
  }

  override setSize(width: number, height: number): void {
    this.rt.setSize(Math.max(1, width >> 1), Math.max(1, height >> 1));
    this.march.uniforms['uAspect']!.value = width / height;
  }

  override render(renderer: THREE.WebGLRenderer, _write: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget): void {
    const depth = read.depthTexture;
    if (!depth || this.gain <= 0.01) return;

    // drawing into the scene's own buffer must add to it, not wipe it first
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    this.march.uniforms['tDepth']!.value = depth;
    (this.march.uniforms['uSun']!.value as THREE.Vector2).set(this.sun.u, this.sun.v);
    this.quad.material = this.march;
    renderer.setRenderTarget(this.rt);
    this.quad.render(renderer);

    // scale the colour, not the texture, so the strength can change every frame without touching the render target
    this.add.uniforms['tShafts']!.value = this.rt.texture;
    (this.add.uniforms['uColor']!.value as THREE.Color).copy(this.tint).multiplyScalar(this.intensity * this.gain);
    this.quad.material = this.add;
    renderer.setRenderTarget(read);
    this.quad.render(renderer);
    renderer.autoClear = autoClear;
  }

  override dispose(): void {
    this.rt.dispose();
    this.march.dispose();
    this.add.dispose();
    this.quad.dispose();
  }
}
