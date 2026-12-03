import * as THREE from 'three';
import type { Quality, TimeOfDay, Weather } from '../core/config';
import { setCarEnvironment } from '../vehicle/car';

interface Preset {
  skyTop: number;
  /** Optional middle stop of the sky gradient (the miniature city uses one so peach and blue never blend to grey). */
  skyMid?: number;
  skyHorizon: number;
  fog: number;
  fogNear: number;
  fogFar: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  sun: number;
  sunIntensity: number;
  sunDir: [number, number, number];
  exposure: number;
  /** 0 = day, 1 = night: drives lit windows and lamp glow. */
  night: number;
}

const PRESETS: Record<TimeOfDay, Preset> = {
  morning: {
    skyTop: 0x5f9fe0,
    skyHorizon: 0xdde8f0,
    fog: 0xd7e3ec,
    fogNear: 90,
    fogFar: 560,
    hemiSky: 0xcfe3ff,
    hemiGround: 0x77705f,
    hemiIntensity: 1.05,
    sun: 0xfff0d2,
    sunIntensity: 2.8,
    sunDir: [0.55, 0.8, 0.3],
    exposure: 1.0,
    night: 0,
  },
  sunset: {
    skyTop: 0x34437a,
    skyHorizon: 0xffa064,
    fog: 0xe39461,
    fogNear: 70,
    fogFar: 470,
    hemiSky: 0xffc7a0,
    hemiGround: 0x4f4150,
    hemiIntensity: 0.7,
    sun: 0xff9650,
    sunIntensity: 2.3,
    sunDir: [-0.85, 0.28, 0.35],
    exposure: 1.0,
    night: 0.25,
  },
  night: {
    skyTop: 0x040922,
    skyHorizon: 0x1b2754,
    fog: 0x0f1838,
    fogNear: 45,
    fogFar: 340,
    hemiSky: 0x4057a8,
    hemiGround: 0x16161f,
    hemiIntensity: 0.55,
    sun: 0x7f95ff,
    sunIntensity: 0.55,
    sunDir: [0.3, 0.85, 0.2],
    exposure: 1.15,
    night: 1,
  },
};

/**
 * The look of the miniature city (Paname World maps): golden-hour light, soft peach haze, a pale sky with a warm horizon, a low sun
 * that rakes across the zinc roofs and throws long shadows. The haze is thin so the city reads far away like a toy diorama; it still closes
 * in before the last streamed chunk so nothing pops. Race routes keep the presets above.
 */
const WORLD_PRESETS: Record<TimeOfDay, Preset> = {
  morning: {
    skyTop: 0x4a86d8,
    skyMid: 0xa9cdee,
    skyHorizon: 0xf8dcb8,
    fog: 0xf2d9bd,
    fogNear: 170,
    fogFar: 760,
    hemiSky: 0xffe8cf,
    hemiGround: 0x8e7a66,
    hemiIntensity: 1.05,
    sun: 0xffd49a,
    sunIntensity: 3.3,
    sunDir: [-0.62, 0.52, 0.42],
    exposure: 1.06,
    night: 0,
  },
  sunset: {
    skyTop: 0x3f5aa6,
    skyMid: 0xc790a8,
    skyHorizon: 0xff9c6a,
    fog: 0xf0a77e,
    fogNear: 140,
    fogFar: 700,
    hemiSky: 0xffc9a6,
    hemiGround: 0x5a4658,
    hemiIntensity: 0.8,
    sun: 0xff8a48,
    sunIntensity: 2.8,
    sunDir: [-0.9, 0.22, 0.3],
    exposure: 1.04,
    night: 0.22,
  },
  night: {
    skyTop: 0x050b26,
    skyMid: 0x101a44,
    skyHorizon: 0x24336a,
    fog: 0x141f45,
    fogNear: 90,
    fogFar: 520,
    hemiSky: 0x4a62b4,
    hemiGround: 0x1a1a26,
    hemiIntensity: 0.6,
    sun: 0x8aa0ff,
    sunIntensity: 0.6,
    sunDir: [0.3, 0.85, 0.2],
    exposure: 1.18,
    night: 1,
  },
};

/** Extra exposure when the picture goes through the post-processing chain. */
const GRADED_EXPOSURE: Record<TimeOfDay, number> = { morning: 1.0, sunset: 1.08, night: 1.7 };

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const SKY_FRAG = /* glsl */ `
uniform vec3 uTop;
uniform vec3 uHorizon;
uniform vec3 uMid;
uniform float uSrgb;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uNight;
uniform float uRain;
varying vec3 vDir;
float hash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
void main() {
  vec3 d = normalize(vDir);
  float h = clamp(d.y, 0.0, 1.0);
  float t = pow(h, 0.55);
  vec3 col = t < 0.5 ? mix(uHorizon, uMid, t * 2.0) : mix(uMid, uTop, (t - 0.5) * 2.0);
  // sun disc and glow (hidden behind rain clouds)
  float sd = max(dot(d, uSunDir), 0.0);
  col += uSunColor * (pow(sd, 700.0) * 2.4 + pow(sd, 24.0) * 0.32 + pow(sd, 4.0) * 0.06) * (1.0 - uRain);
  // a few stars on a clear night
  float star = step(0.9965, hash(floor(d * 220.0))) * smoothstep(0.08, 0.45, d.y);
  col += vec3(star) * uNight * (1.0 - uRain) * 0.9;
  // the miniature city's colours are authored as displayed colours, so they go back to sRGB like everything else on screen
  if (uSrgb > 0.5) col = pow(max(col, vec3(0.0)), vec3(1.0 / 2.2));
  gl_FragColor = vec4(col, 1.0);
}`;

export class Atmosphere {
  readonly sky: THREE.Mesh;
  readonly hemi: THREE.HemisphereLight;
  readonly sun: THREE.DirectionalLight;
  /** 0 = day, 1 = night. */
  night = 0;
  /** 0 = dry, 1 = raining. */
  rain = 0;
  /** How strongly lamps and lit windows glow: full at night, a little in heavy rain. */
  lights = 0;
  private envRT: THREE.WebGLRenderTarget | null = null;
  /** The reflection map that was replaced last time: kept alive one more round because materials may still point at it. */
  private oldEnvRT: THREE.WebGLRenderTarget | null = null;
  private envKey = '';
  private readonly pmrem: THREE.PMREMGenerator;
  private tod: TimeOfDay = 'morning';
  get timeOfDay(): TimeOfDay {
    return this.tod;
  }
  private weather: Weather = 'clear';
  private viewScale = 1;
  private readonly skyMat: THREE.ShaderMaterial;
  private dir = new THREE.Vector3();
  /** Where the sun is, as a unit direction (do not change it). */
  get sunDirection(): THREE.Vector3 {
    return this.dir;
  }

  constructor(
    private readonly scene: THREE.Scene,
    private readonly renderer: THREE.WebGLRenderer,
    quality: Quality,
  ) {
    this.skyMat = new THREE.ShaderMaterial({
      uniforms: {
        uTop: { value: new THREE.Color() },
        uHorizon: { value: new THREE.Color() },
        uMid: { value: new THREE.Color() },
        uSrgb: { value: 0 },
        uSunDir: { value: new THREE.Vector3(0, 1, 0) },
        uSunColor: { value: new THREE.Color() },
        uNight: { value: 0 },
        uRain: { value: 0 },
      },
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12), this.skyMat);
    this.sky.scale.setScalar(900);
    this.sky.renderOrder = -10;
    this.sky.frustumCulled = false;
    scene.add(this.sky);

    this.hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1);
    scene.add(this.hemi);

    this.sun = new THREE.DirectionalLight(0xffffff, 2);
    this.sun.castShadow = quality === 'high';
    if (this.sun.castShadow) {
      this.sun.shadow.mapSize.set(2048, 2048);
      const cam = this.sun.shadow.camera;
      cam.left = -48;
      cam.right = 48;
      cam.top = 48;
      cam.bottom = -48;
      cam.near = 1;
      cam.far = 260;
      this.sun.shadow.bias = -0.0004;
      this.sun.shadow.normalBias = 0.04;
    }
    scene.add(this.sun);
    scene.add(this.sun.target);
    scene.fog = new THREE.Fog(0xffffff, 50, 500);
    this.pmrem = new THREE.PMREMGenerator(renderer);
  }

  /** The tone a wet road takes on from the sky above it (used when there is no mirror view). */
  get skyTint(): THREE.Color {
    const h = this.skyMat.uniforms['uHorizon']!.value as THREE.Color;
    const t = this.skyMat.uniforms['uTop']!.value as THREE.Color;
    return h.clone().lerp(t, 0.35);
  }

  /** Sky reflections for wet surfaces; null while it is dry. */
  get environment(): THREE.Texture | null {
    return this.rain > 0 ? (this.envRT?.texture ?? null) : null;
  }

  /** The sky as a reflection map, always: car paint, chrome and glass mirror it (and the sun's glint). */
  get reflection(): THREE.Texture | null {
    return this.envRT?.texture ?? null;
  }

  /** Re-renders the sky into the reflection map when the light changed (time of day, weather, look); otherwise leaves it alone. */
  private rebuildEnvironment(key: string): void {
    if (key === this.envKey && this.envRT) return;
    this.envKey = key;
    const env = new THREE.Scene();
    const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12), this.skyMat);
    dome.scale.setScalar(50);
    env.add(dome);
    // a dim warm floor under the horizon, so the lower body mirrors "street" rather than a bright band of haze
    const floorCol = new THREE.Color(this.skyMat.uniforms['uHorizon']!.value as THREE.Color).multiplyScalar(0.38);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(60, 24), new THREE.MeshBasicMaterial({ color: floorCol, fog: false }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -4;
    env.add(floor);
    this.oldEnvRT?.dispose();
    this.oldEnvRT = this.envRT;
    this.envRT = this.pmrem.fromScene(env, 0.02, 1, 200);
    dome.geometry.dispose();
    floor.geometry.dispose();
    (floor.material as THREE.Material).dispose();
    setCarEnvironment(this.envRT.texture);
  }

  private worldLook = false;
  private graded = false;

  /** With the post-processing chain the sky is tone mapped and colour-encoded like everything else, so it must be written as plain linear colour. */
  setGraded(on: boolean): void {
    this.graded = on;
    this.apply(this.tod);
  }

  /** Switches between the race-route presets and the miniature-city look. */
  setWorldLook(on: boolean): void {
    this.worldLook = on;
    this.apply(this.tod);
  }

  /** Scales fog distances (dense districts hide their far chunks sooner, so the fog closes in with them). */
  setViewScale(k: number): void {
    this.viewScale = k;
    this.apply(this.tod);
  }

  apply(tod: TimeOfDay, weather: Weather = this.weather): void {
    this.tod = tod;
    this.weather = weather;
    const p = (this.worldLook ? WORLD_PRESETS : PRESETS)[tod];
    const wet = weather === 'rain' ? 1 : 0;
    // rain: the whole palette drifts to a flat grey, the sun almost disappears and the fog closes in
    const grey = (hex: number, amount: number, dim: number): THREE.Color => {
      const c = new THREE.Color(hex);
      const l = c.r * 0.3 + c.g * 0.59 + c.b * 0.11;
      return c.lerp(new THREE.Color(l, l * 1.02, l * 1.06), amount * wet).multiplyScalar(1 - (1 - dim) * wet);
    };
    this.skyMat.uniforms['uTop']!.value = grey(p.skyTop, 0.7, 0.75);
    const horizon = grey(p.skyHorizon, 0.85, 0.82);
    const top = grey(p.skyTop, 0.7, 0.75);
    this.skyMat.uniforms['uHorizon']!.value = horizon;
    // no explicit middle stop: halfway between the two, which is exactly the old straight gradient
    this.skyMat.uniforms['uMid']!.value = p.skyMid !== undefined ? grey(p.skyMid, 0.8, 0.8) : horizon.clone().lerp(top, 0.5);
    this.skyMat.uniforms['uSrgb']!.value = this.worldLook && !this.graded ? 1 : 0;
    this.skyMat.uniforms['uSunDir']!.value = new THREE.Vector3(...p.sunDir).normalize();
    this.skyMat.uniforms['uSunColor']!.value = new THREE.Color(p.sun);
    this.skyMat.uniforms['uNight']!.value = p.night;
    this.skyMat.uniforms['uRain']!.value = wet;
    const fog = this.scene.fog as THREE.Fog;
    fog.color.copy(grey(p.fog, 0.85, 0.8));
    fog.near = p.fogNear * this.viewScale * (wet ? 0.45 : 1);
    fog.far = p.fogFar * this.viewScale * (wet ? 0.62 : 1);
    this.hemi.color.copy(grey(p.hemiSky, 0.6, 0.95));
    this.hemi.groundColor.copy(grey(p.hemiGround, 0.3, 1));
    this.hemi.intensity = p.hemiIntensity * (wet ? 1.08 : 1);
    this.sun.color.copy(grey(p.sun, 0.6, 0.9));
    this.sun.intensity = p.sunIntensity * (wet ? 0.3 : 1);
    this.dir.set(...p.sunDir).normalize();
    // the post-processing chain tone maps the sky as well (it used to be written raw), so the dark presets need more light to read as they used to
    this.renderer.toneMappingExposure = p.exposure * (this.graded ? GRADED_EXPOSURE[tod] : 1);
    this.night = p.night;
    this.rain = wet;
    this.lights = Math.max(p.night, wet * 0.42);
    this.rebuildEnvironment(`${tod}|${wet}|${this.worldLook ? 1 : 0}`);
  }

  /** Keep the sky centred on the camera and the shadow frustum centred on the car. */
  follow(camera: THREE.Vector3, focus: THREE.Vector3): void {
    this.sky.position.copy(camera);
    this.sun.target.position.copy(focus);
    this.sun.position.copy(focus).addScaledVector(this.dir, 120);
  }
}
