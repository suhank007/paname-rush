import * as THREE from 'three';

/**
 * Rain on the road. A mirrored second view of the scene is drawn into a small buffer, and every up-facing surface near road height (asphalt,
 * cobbles, pavements; walls, roofs and grass are left alone) shows that buffer blurred and smeared the way a wet street smears the lights:
 * lamps, windows, sirens, rockets, headlights and the car itself reflect. Puddles are mirrors, the rest of the road is only damp, drops ring
 * the puddles, and the asphalt darkens. The effect is added to the world's own materials (so it follows hills and kerbs and gets the fog),
 * not laid over them as a sheet.
 *
 * It only runs in the post-processing path (the buffer is linear HDR like the scene), only in rain, and it is the first thing the frame-time
 * governor turns off. The mirror view is the same trick as three.js's Reflector, with the plane fixed at the road.
 */

const COMMON_VERT = /* glsl */ `
varying vec3 vWetWorld;
varying vec3 vWetN;
`;

const BEGIN_VERT = /* glsl */ `
vec4 wetP = vec4(transformed, 1.0);
vec3 wetNObj = objectNormal;
#ifdef USE_INSTANCING
  wetP = instanceMatrix * wetP;
  wetNObj = mat3(instanceMatrix) * wetNObj;
#endif
vWetWorld = (modelMatrix * wetP).xyz;
vWetN = normalize(mat3(modelMatrix) * wetNObj);
`;

const COMMON_FRAG = /* glsl */ `
uniform sampler2D uWetRefl;
uniform mat4 uWetMatrix;
uniform float uWetTime;
uniform float uWet;
uniform float uWetMirror;
uniform float uWetPlane;
uniform vec3 uWetSky;
uniform vec3 uWetCenter;
varying vec3 vWetWorld;
varying vec3 vWetN;

float wetHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float wetNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(wetHash(i), wetHash(i + vec2(1.0, 0.0)), f.x), mix(wetHash(i + vec2(0.0, 1.0)), wetHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
// rings spreading from random spots, in two sizes: returns the tilt of the water surface they cause
vec2 wetRipples(vec2 p, float t) {
  vec2 acc = vec2(0.0);
  for (int i = 0; i < 2; i++) {
    float sc = i == 0 ? 1.6 : 2.7;
    vec2 q = p * sc + float(i) * 17.3;
    vec2 g = floor(q);
    vec2 f = fract(q) - 0.5;
    float h = wetHash(g);
    float ph = fract(t * (0.55 + 0.3 * h) + h * 3.1);
    vec2 c = (vec2(wetHash(g + 7.3), wetHash(g + 3.1)) - 0.5) * 0.5;
    vec2 d = f - c;
    float r = length(d);
    float edge = r - ph * 0.46;
    float ring = sin(edge * 40.0) * exp(-abs(edge) * 15.0) * (1.0 - ph) * step(0.3, h);
    acc += d / max(r, 1e-3) * ring;
  }
  return acc;
}

vec3 wetSurface(vec3 base, vec3 albedo) {
  if (uWet < 0.001) return base;
  float h = vWetWorld.y - uWetPlane;
  float up = smoothstep(0.8, 0.95, normalize(vWetN).y);
  float band = smoothstep(-1.2, -0.6, h) * (1.0 - smoothstep(0.45, 0.9, h));
  float m = up * band;
  if (m < 0.002) return base;
  // grass and anything strongly coloured stays matte; grey asphalt, pavers and cobbles get wet
  float sat = max(albedo.r, max(albedo.g, albedo.b)) - min(albedo.r, min(albedo.g, albedo.b));
  float hard = 1.0 - smoothstep(0.28, 0.55, sat);
  vec2 xz = vWetWorld.xz;
  float n = wetNoise(xz * 0.045) * 0.55 + wetNoise(xz * 0.16) * 0.3 + wetNoise(xz * 0.62) * 0.15;
  float puddle = smoothstep(0.4, 0.62, n);
  float wet = uWet * hard * mix(0.5, 1.0, puddle);

  vec3 V = normalize(cameraPosition - vWetWorld);
  float ndv = clamp(V.y, 0.02, 1.0);
  // a stylised Fresnel: a damp road still mirrors a little head-on, and a lot at a grazing angle
  float fres = mix(0.2, 1.0, pow(1.0 - ndv, 2.2));
  float dist = distance(xz, uWetCenter.xz);
  float fade = 1.0 - smoothstep(110.0, 200.0, dist);

  vec2 rip = wetRipples(xz, uWetTime) * puddle * uWet;
  vec4 pc = uWetMatrix * vec4(vWetWorld, 1.0);
  vec2 uv = pc.xy / pc.w + rip * 0.012;
  // the smear: wet roads stretch a reflection along the line of sight, and blur it more the further away it is
  float blur = 1.2 + clamp(dist / 28.0, 0.0, 2.6);
  float smear = 0.0045 * (0.6 + 0.8 * wetNoise(xz * 1.3));
  vec3 refl = texture2D(uWetRefl, uv, blur).rgb * 0.34;
  refl += texture2D(uWetRefl, uv + vec2(0.0, smear), blur).rgb * 0.22;
  refl += texture2D(uWetRefl, uv + vec2(0.0, smear * 2.2), blur + 0.6).rgb * 0.16;
  refl += texture2D(uWetRefl, uv - vec2(0.0, smear), blur).rgb * 0.16;
  refl += texture2D(uWetRefl, uv + vec2(smear * 1.4, smear), blur + 0.4).rgb * 0.06;
  refl += texture2D(uWetRefl, uv - vec2(smear * 1.4, -smear), blur + 0.4).rgb * 0.06;
  // without a mirror view (a slow frame, or the first one) the road just takes on the colour of the sky
  vec3 col = mix(uWetSky * 0.55, refl, uWetMirror);
  vec2 e = smoothstep(vec2(0.0), vec2(0.06), uv) * (1.0 - smoothstep(vec2(0.94), vec2(1.0), uv));
  col = mix(uWetSky * 0.55, col, e.x * e.y);

  float a = clamp(0.32 * wet + 0.22 * puddle * uWet * hard, 0.0, 0.62);
  return base * (1.0 - a * m) + col * fres * wet * 1.05 * fade * m;
}
`;

export class WetRoad {
  /** Shared by every patched material (and the mirror pass swaps the texture out while it draws, so nothing samples what it is drawing into). */
  private readonly uni = {
    uWetRefl: { value: null as THREE.Texture | null },
    uWetMatrix: { value: new THREE.Matrix4() },
    uWetTime: { value: 0 },
    uWet: { value: 0 },
    uWetMirror: { value: 0 },
    uWetPlane: { value: 0 },
    uWetSky: { value: new THREE.Color(0.4, 0.42, 0.46) },
    uWetCenter: { value: new THREE.Vector3() },
  };
  private readonly rt: THREE.WebGLRenderTarget;
  private readonly blank: THREE.DataTexture;
  private readonly mirror = new THREE.PerspectiveCamera();
  private readonly view = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private readonly target = new THREE.Vector3();
  private readonly camPos = new THREE.Vector3();
  private readonly rot = new THREE.Matrix4();
  private readonly plane = new THREE.Plane();
  private readonly clip = new THREE.Vector4();
  private readonly q = new THREE.Vector4();
  private readonly size = new THREE.Vector2();
  private readonly normal = new THREE.Vector3(0, 1, 0);
  private readonly origin = new THREE.Vector3();
  private readonly patched = new WeakSet<THREE.Material>();
  private readonly scale: number;
  private planeY = 0;
  private haveMirror = false;
  private wet = 0;

  constructor(scale: number) {
    this.scale = scale;
    this.rt = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true });
    this.rt.texture.name = 'wet.rt';
    this.blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
    this.blank.needsUpdate = true;
    this.uni.uWetRefl.value = this.blank;
  }

  /** Adds the wet look to every standard material under `root` (ground, kerbs, cobbles); the shader ignores walls, roofs and anything off road height. */
  patchWorld(root: THREE.Object3D): void {
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) if (m instanceof THREE.MeshStandardMaterial) this.patch(m);
    });
  }

  private patch(mat: THREE.MeshStandardMaterial): void {
    if (this.patched.has(mat) || mat.transparent) return;
    this.patched.add(mat);
    const prev = mat.onBeforeCompile;
    const prevKey = mat.customProgramCacheKey;
    mat.onBeforeCompile = (shader, renderer) => {
      prev.call(mat, shader, renderer);
      Object.assign(shader.uniforms, this.uni);
      shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${COMMON_VERT}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${BEGIN_VERT}`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${COMMON_FRAG}`)
        .replace('#include <opaque_fragment>', 'outgoingLight = wetSurface(outgoingLight, diffuseColor.rgb);\n#include <opaque_fragment>');
    };
    mat.customProgramCacheKey = () => `${prevKey.call(mat)}+wet`;
    mat.needsUpdate = true;
  }

  /** How wet it is (0..1, the weather) and the sky tone the road takes on when the mirror view is not available. */
  setWeather(rain: number, sky: THREE.Color): void {
    this.wet = rain;
    this.uni.uWet.value = rain;
    this.uni.uWetSky.value.copy(sky);
    if (rain <= 0.01) this.haveMirror = false;
  }

  /**
   * Draws the mirror view (when `mirror` is true) for the road at `roadY`. Call once a frame before the main picture is drawn.
   * `hide` are things that must not appear in the reflection (the rain streaks).
   */
  update(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, roadY: number, focus: THREE.Vector3, timeS: number, dt: number, mirror: boolean, hide: THREE.Object3D[]): void {
    if (this.wet <= 0.01) return;
    // follow the road's height smoothly, so a ramp does not make the reflections pop
    this.planeY = this.planeY === 0 ? roadY : this.planeY + (roadY - this.planeY) * (1 - Math.exp(-8 * dt));
    const u = this.uni;
    u.uWetPlane.value = this.planeY;
    u.uWetTime.value = timeS;
    u.uWetCenter.value.copy(focus);
    if (!mirror) {
      u.uWetMirror.value += (0 - u.uWetMirror.value) * 0.2;
      return;
    }
    renderer.getDrawingBufferSize(this.size);
    const w = Math.max(64, Math.round(this.size.x * this.scale));
    const h = Math.max(64, Math.round(this.size.y * this.scale));
    if (this.rt.width !== w || this.rt.height !== h) this.rt.setSize(w, h);
    this.renderMirror(renderer, scene, camera, this.planeY, hide);
    u.uWetRefl.value = this.rt.texture;
    u.uWetMirror.value += (1 - u.uWetMirror.value) * (this.haveMirror ? 1 : 0.5);
    this.haveMirror = true;
  }

  private renderMirror(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, y: number, hide: THREE.Object3D[]): void {
    const { mirror, view, look, target, camPos, rot, plane, clip, q, normal, origin } = this;
    origin.set(0, y, 0);
    camPos.setFromMatrixPosition(camera.matrixWorld);
    // the camera, mirrored through the road
    view.subVectors(origin, camPos).reflect(normal).negate().add(origin);
    rot.extractRotation(camera.matrixWorld);
    look.set(0, 0, -1).applyMatrix4(rot).add(camPos);
    target.subVectors(origin, look).reflect(normal).negate().add(origin);
    mirror.position.copy(view);
    mirror.up.set(0, 1, 0).applyMatrix4(rot).reflect(normal);
    mirror.lookAt(target);
    mirror.far = camera.far;
    mirror.updateMatrixWorld();
    mirror.projectionMatrix.copy(camera.projectionMatrix);
    // the picture is mirrored, so a view offset has to be as well
    mirror.projectionMatrix.elements[8] *= -1;
    mirror.projectionMatrix.elements[12] *= -1;
    const tex = this.uni.uWetMatrix.value;
    tex.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    tex.multiply(mirror.projectionMatrix);
    tex.multiply(mirror.matrixWorldInverse);
    // an oblique near plane: nothing below the road gets into the reflection (http://www.terathon.com/lengyel/Lengyel-Oblique.pdf)
    plane.setFromNormalAndCoplanarPoint(normal, origin);
    plane.applyMatrix4(mirror.matrixWorldInverse);
    clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const p = mirror.projectionMatrix;
    q.x = (Math.sign(clip.x) + p.elements[8]!) / p.elements[0]!;
    q.y = (Math.sign(clip.y) + p.elements[9]!) / p.elements[5]!;
    q.z = -1;
    q.w = (1 + p.elements[10]!) / p.elements[14]!;
    clip.multiplyScalar(2 / clip.dot(q));
    p.elements[2] = clip.x;
    p.elements[6] = clip.y;
    p.elements[10] = clip.z + 1 - 0.003;
    p.elements[14] = clip.w;

    const prevRT = renderer.getRenderTarget();
    const prevShadow = renderer.shadowMap.autoUpdate;
    const prevWet = this.uni.uWet.value;
    const vis = hide.map((o) => o.visible);
    for (const o of hide) o.visible = false;
    // the mirror shows the dry world, and no material may sample the picture it is drawing into
    this.uni.uWet.value = 0;
    this.uni.uWetRefl.value = this.blank;
    renderer.shadowMap.autoUpdate = false; // the shadows from the main view are reused
    renderer.setRenderTarget(this.rt);
    renderer.state.buffers.depth.setMask(true);
    if (renderer.autoClear === false) renderer.clear();
    renderer.render(scene, mirror);
    renderer.setRenderTarget(prevRT);
    renderer.shadowMap.autoUpdate = prevShadow;
    this.uni.uWet.value = prevWet;
    hide.forEach((o, i) => (o.visible = vis[i]!));
  }

  dispose(): void {
    this.rt.dispose();
    this.blank.dispose();
  }
}
