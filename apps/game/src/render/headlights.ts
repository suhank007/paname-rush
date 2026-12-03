import * as THREE from 'three';

/**
 * Headlight beams: two soft cones of light in the air in front of a car's lamps, and two pools of light on the road ahead of them. One mesh per car
 * (a single draw call), one shared additive material. Only drawn when it is dark; rain and mist make the beams stronger, as they do in life.
 */

const VERT = /* glsl */ `
attribute float aAlpha;
attribute float aFlat;
varying float vAlpha;
varying float vFlat;
varying vec3 vN;
varying vec3 vV;
varying float vDepth;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vDepth = -mv.z;
  vAlpha = aAlpha;
  vFlat = aFlat;
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uLevel;
varying float vAlpha;
varying float vFlat;
varying vec3 vN;
varying vec3 vV;
varying float vDepth;
void main() {
  // a cone is brightest through its middle and fades at the silhouette; a pool on the road is lit the same all over
  float f = pow(abs(dot(normalize(vN), normalize(vV))), 1.7);
  float near = smoothstep(1.5, 9.0, vDepth); // the camera standing in a beam is not blinded by it
  float a = vAlpha * mix(f, 1.0, vFlat) * uLevel * near;
  gl_FragColor = vec4(uColor, a);
}`;

let shared: THREE.ShaderMaterial | null = null;
function material(): THREE.ShaderMaterial {
  shared ??= new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(1, 0.93, 0.78) }, uLevel: { value: 0 } },
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: false,
  });
  return shared;
}

/** How strong every beam is (0 by day): call once a frame with the darkness and the rain. */
export function setHeadlightLevel(level: number): void {
  (material().uniforms['uLevel'] as THREE.IUniform<number>).value = level;
}

interface Parts {
  pos: number[];
  nrm: number[];
  alpha: number[];
  flat: number[];
  idx: number[];
}

/** A cone with its tip at `o`, opening along +Z and sinking a little towards the road. */
function addCone(p: Parts, o: THREE.Vector3, len: number, endR: number, drop: number): void {
  const SEG = 10;
  const rings: Array<[number, number, number]> = [
    [0, 0.05, 0.5],
    [0.45, endR * 0.42, 0.16],
    [1, endR, 0],
  ];
  const base = p.pos.length / 3;
  for (const [t, r, a] of rings) {
    for (let s = 0; s < SEG; s++) {
      const ang = (s / SEG) * Math.PI * 2;
      const c = Math.cos(ang);
      const sn = Math.sin(ang);
      p.pos.push(o.x + c * r, o.y + sn * r - drop * len * t, o.z + len * t);
      p.nrm.push(c, sn, -0.1);
      p.alpha.push(a);
      p.flat.push(0);
    }
  }
  for (let k = 0; k < rings.length - 1; k++) {
    for (let s = 0; s < SEG; s++) {
      const a = base + k * SEG + s;
      const b = base + k * SEG + ((s + 1) % SEG);
      const c = base + (k + 1) * SEG + s;
      const d = base + (k + 1) * SEG + ((s + 1) % SEG);
      p.idx.push(a, b, c, b, d, c);
    }
  }
}

/** A flat pool of light on the road: bright in the middle, nothing at the edge. */
function addPool(p: Parts, cx: number, cz: number, rx: number, rz: number, alpha: number): void {
  const SEG = 16;
  const base = p.pos.length / 3;
  p.pos.push(cx, 0.04, cz);
  p.nrm.push(0, 1, 0);
  p.alpha.push(alpha);
  p.flat.push(1);
  for (let s = 0; s < SEG; s++) {
    const ang = (s / SEG) * Math.PI * 2;
    p.pos.push(cx + Math.cos(ang) * rx, 0.04, cz + Math.sin(ang) * rz);
    p.nrm.push(0, 1, 0);
    p.alpha.push(0);
    p.flat.push(1);
  }
  for (let s = 0; s < SEG; s++) p.idx.push(base, base + 1 + s, base + 1 + ((s + 1) % SEG));
}

/** The two lamps of a car: where the beams start, in the car's own space (x to the left, z forwards, y up from the road). */
export function findHeadlamps(root: THREE.Object3D): THREE.Vector3[] {
  root.updateWorldMatrix(true, true);
  const sum = [new THREE.Vector3(), new THREE.Vector3()];
  const n = [0, 0];
  const v = new THREE.Vector3();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || Array.isArray(m.material) || m.material.name !== 'mat_light_head') return;
    const pos = m.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
      if (v.z < 0.3) continue; // the rear light bar of some cars shares the material
      const side = v.x >= 0 ? 0 : 1;
      sum[side]!.add(v);
      n[side]!++;
    }
  });
  const out: THREE.Vector3[] = [];
  for (let s = 0; s < 2; s++) if (n[s]! > 0) out.push(sum[s]!.clone().multiplyScalar(1 / n[s]!));
  return out;
}

/** The beams of one car, ready to be added to the car's `lean` group. */
export function makeHeadlights(lamps: readonly THREE.Vector3[], reach = 22): THREE.Mesh | null {
  if (lamps.length === 0) return null;
  const p: Parts = { pos: [], nrm: [], alpha: [], flat: [], idx: [] };
  for (const l of lamps) {
    addCone(p, l, reach, 2.9, 0.03);
    addPool(p, l.x * 0.8, l.z + reach * 0.5, 3.2, reach * 0.42, 0.2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(p.nrm, 3));
  g.setAttribute('aAlpha', new THREE.Float32BufferAttribute(p.alpha, 1));
  g.setAttribute('aFlat', new THREE.Float32BufferAttribute(p.flat, 1));
  g.setIndex(p.idx);
  const mesh = new THREE.Mesh(g, material());
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  mesh.visible = false;
  mesh.name = 'headlights';
  return mesh;
}
