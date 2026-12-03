import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import type { TimeOfDay } from '../core/config';
import { SunShaftsPass, shaftStrength } from './sunShafts';

/** The scene pass, remembering what the scene alone cost (the later full-screen passes would otherwise swamp the draw-call numbers). */
class SceneRenderPass extends RenderPass {
  calls = 0;
  triangles = 0;
  override render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget, deltaTime: number, maskActive: boolean): void {
    super.render(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
    this.calls = renderer.info.render.calls;
    this.triangles = renderer.info.render.triangles;
  }
}

/**
 * The final grade, done in display colours after tone mapping: a light radial blur and colour fringe that grow with speed, the film-like
 * contrast curve and saturation, a vignette and a little dither so the smooth sky gradients never band.
 */
const GRADE = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uAspect: { value: 1 },
    uSpeed: { value: 0 },
    uVignette: { value: 0.3 },
    uSat: { value: 1.08 },
    uContrast: { value: 1.06 },
    uTint: { value: new THREE.Color(1, 1, 1) },
    uLift: { value: new THREE.Color(0, 0, 0) },
    uSeed: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uAspect;
    uniform float uSpeed;
    uniform float uVignette;
    uniform float uSat;
    uniform float uContrast;
    uniform vec3 uTint;
    uniform vec3 uLift;
    uniform float uSeed;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p + uSeed, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec2 c = vUv - 0.5;
      vec2 cc = c * vec2(uAspect, 1.0);
      float r = length(cc);
      vec3 col;
      if (uSpeed > 0.02) {
        // zoom blur toward the centre, stronger at the edges, with the colour channels pulled apart a touch
        float edge = smoothstep(0.12, 0.75, r);
        vec2 dir = -c * uSpeed * 0.036 * edge;
        vec3 acc = vec3(0.0);
        for (int i = 0; i < 6; i++) {
          float k = float(i) / 5.0;
          vec2 o = dir * k;
          acc.r += texture2D(tDiffuse, vUv + o * 1.12).r;
          acc.g += texture2D(tDiffuse, vUv + o).g;
          acc.b += texture2D(tDiffuse, vUv + o * 0.88).b;
        }
        col = acc / 6.0;
      } else {
        col = texture2D(tDiffuse, vUv).rgb;
      }
      col *= uTint;
      col += uLift * (1.0 - col); // lifted shadows: the darkest parts keep a tint instead of going to flat black
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l), col, uSat);
      col = (col - 0.5) * uContrast + 0.5;
      col *= 1.0 - uVignette * smoothstep(0.32, 0.95, r);
      col += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
      gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
    }`,
};

interface Look {
  bloom: number;
  threshold: number;
  vignette: number;
  sat: number;
  contrast: number;
  tint: [number, number, number];
  lift: [number, number, number];
}

/** Per time of day: lamps and windows glow at night, the evening gets a warm cast, the morning stays clean and bright. */
const LOOKS: Record<TimeOfDay, Look> = {
  morning: { bloom: 0.2, threshold: 1.0, vignette: 0.26, sat: 1.1, contrast: 1.07, tint: [1.0, 0.995, 0.985], lift: [0.006, 0.006, 0.01] },
  sunset: { bloom: 0.38, threshold: 0.92, vignette: 0.34, sat: 1.14, contrast: 1.09, tint: [1.03, 0.99, 0.95], lift: [0.012, 0.006, 0.014] },
  night: { bloom: 0.7, threshold: 0.8, vignette: 0.34, sat: 1.1, contrast: 1.04, tint: [0.96, 0.99, 1.04], lift: [0.014, 0.024, 0.06] },
};

/** Steps the governor takes when frames run long: each trades a little beauty for speed. */
const MAX_LEVEL = 3;

/**
 * The high-quality picture: the scene renders in half-float colour with 4x multisampling, then ambient occlusion grounds the cars and
 * buildings, bloom makes lamps, sirens, rockets and the sun glow, tone mapping, and a final grade. A small governor watches the real frame
 * time and quietly turns off the costliest parts (and lowers the resolution) on a slower machine so it stays smooth.
 */
export class PostFx {
  private readonly composer: EffectComposer;
  private readonly scenePass: SceneRenderPass;
  private readonly ao: GTAOPass;
  private readonly bloom: UnrealBloomPass;
  private readonly shafts: SunShaftsPass;
  private readonly grade: ShaderPass;
  private look: Look = LOOKS.morning;
  private tod: TimeOfDay = 'morning';
  /** `?shafts=0` turns the light shafts off (to compare). */
  shaftsAllowed = true;
  /** How bright the light shafts are at full strength (QA can change it to compare). */
  get shaftIntensity(): number {
    return this.shafts.intensity;
  }
  set shaftIntensity(v: number) {
    this.shafts.intensity = v;
  }
  private level = 0;
  private slow = 0;
  private fast = 0;
  private w = 1;
  private h = 1;
  private readonly baseRatio: number;
  private ratio: number;
  private speed = 0;
  private readonly adaptive: boolean;
  private rainFx = 0;
  private nightFx = 0;

  /** True once the governor has had to start turning things off (the rain mirror is the first to go). */
  get degraded(): boolean {
    return this.level >= 1;
  }

  /** What the scene alone drew last frame (for the debug readout and the budgets). */
  get stats(): { calls: number; triangles: number } {
    return { calls: this.scenePass.calls, triangles: this.scenePass.triangles };
  }

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    width: number,
    height: number,
    ratio: number,
  ) {
    this.baseRatio = this.ratio = ratio;
    // a scripted browser (tests, screenshots) is far slower than a real GPU: the governor would only get in the way there
    this.adaptive = !(typeof navigator !== 'undefined' && navigator.webdriver);
    this.w = width;
    this.h = height;
    renderer.info.autoReset = false;
    // the depth texture is how the light shafts tell sky from buildings without drawing the scene a second time
    const rt = new THREE.WebGLRenderTarget(width * ratio, height * ratio, { type: THREE.HalfFloatType, samples: 4, depthTexture: new THREE.DepthTexture(width * ratio, height * ratio) });
    rt.texture.name = 'post.rt';
    this.composer = new EffectComposer(renderer, rt);
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(width, height);

    this.scenePass = new SceneRenderPass(scene, camera);
    this.composer.addPass(this.scenePass);

    // straight after the scene pass: only the buffer the scene was drawn into has its depth (the occlusion pass below copies the picture into the other one)
    this.shafts = new SunShaftsPass(camera, width * ratio, height * ratio);
    this.composer.addPass(this.shafts);

    this.ao = new GTAOPass(scene, camera, width * ratio, height * ratio);
    // the world is a miniature: occlusion reaches about a car's length, soft and a little strong in the crevices under cars and eaves
    this.ao.updateGtaoMaterial({ radius: 1.6, distanceExponent: 1.4, thickness: 1.2, scale: 1.1, samples: 12, distanceFallOff: 1, screenSpaceRadius: false });
    this.ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 5, radiusExponent: 1, rings: 2, samples: 12 });
    this.ao.blendIntensity = 0.85;
    this.composer.addPass(this.ao);

    this.bloom = new UnrealBloomPass(new THREE.Vector2(width, height), 0.2, 0.55, 1.0);
    this.composer.addPass(this.bloom);

    this.composer.addPass(new OutputPass());

    this.grade = new ShaderPass(GRADE);
    this.composer.addPass(this.grade);
    this.applyLook();
    this.setSize(width, height);
  }

  setTimeOfDay(tod: TimeOfDay): void {
    this.tod = tod;
    this.look = LOOKS[tod];
    this.applyLook();
  }

  /** Called every frame: how fast the car is (0..1, drives the zoom blur) plus the weather and the dark. */
  setDynamics(speed: number, night: number, rain: number): void {
    this.speed = speed;
    this.nightFx = night;
    this.rainFx = rain;
  }

  /** Where the sun is (a unit direction) and its colour: the light shafts stripe the street away from it. */
  setSun(dir: THREE.Vector3, color: THREE.Color): void {
    this.shafts.direction.copy(dir);
    this.shafts.setColor(color);
  }

  private applyLook(): void {
    const l = this.look;
    this.bloom.threshold = l.threshold;
    this.bloom.strength = l.bloom;
    const u = this.grade.uniforms as typeof GRADE.uniforms;
    u.uVignette.value = l.vignette;
    u.uSat.value = l.sat;
    u.uContrast.value = l.contrast;
    u.uTint.value.setRGB(l.tint[0], l.tint[1], l.tint[2]);
    u.uLift.value.setRGB(l.lift[0], l.lift[1], l.lift[2]);
  }

  setSize(width: number, height: number): void {
    this.w = width;
    this.h = height;
    this.composer.setPixelRatio(this.ratio);
    this.composer.setSize(width, height);
    (this.grade.uniforms as typeof GRADE.uniforms).uAspect.value = width / height;
  }

  /** Renders one frame and feeds the frame-time governor. `dt` is the real elapsed seconds. */
  render(dt: number): void {
    const u = this.grade.uniforms as typeof GRADE.uniforms;
    u.uSpeed.value = this.speed;
    u.uSeed.value = (u.uSeed.value + 0.37) % 17;
    // rain softens the light and the glow spreads a little; night lets the lamps bloom harder
    this.bloom.strength = this.look.bloom * (1 + this.rainFx * 0.25 + this.nightFx * 0.1);
    this.ao.enabled = this.level < 1;
    // the shafts are the second thing to go on a slow machine (after the ambient occlusion)
    this.shafts.strength = shaftStrength(this.tod, this.nightFx, this.rainFx);
    this.shafts.enabled = this.shaftsAllowed && this.level < 2 && this.shafts.prepare();
    // the scene's depth is only copied out of the multisampled buffer on the frames that use it
    this.composer.renderTarget1.resolveDepthBuffer = this.composer.renderTarget2.resolveDepthBuffer = this.shafts.enabled;
    this.renderer.info.reset();
    this.composer.render(dt);
    this.govern(dt);
  }

  private govern(dt: number): void {
    if (!this.adaptive || dt <= 0 || dt > 0.25) return; // a tab switch or a hitch is not a trend
    if (dt > 1 / 36) {
      this.slow += dt;
      this.fast = 0;
    } else {
      this.fast += dt;
      this.slow = Math.max(0, this.slow - dt * 0.5);
    }
    if (this.slow > 2.5 && this.level < MAX_LEVEL) {
      this.level++;
      this.slow = 0;
      if (this.level >= 2) {
        // lower the resolution as well: first to 1.25x, then to 1x
        this.ratio = Math.max(1, Math.min(this.baseRatio, this.level === 2 ? 1.25 : 1));
        this.renderer.setPixelRatio(this.ratio);
        this.setSize(this.w, this.h);
      }
    }
  }

  dispose(): void {
    this.composer.dispose();
    this.ao.dispose();
    this.shafts.dispose();
    this.bloom.dispose();
  }
}
