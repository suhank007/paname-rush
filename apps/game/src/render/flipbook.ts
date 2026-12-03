import * as THREE from 'three';

/**
 * Flipbook sprite sheets for fire and smoke, painted once at start-up from layered noise (no downloaded art, nothing added to the build): 4 x 4 frames
 * of one puff or one flame burning out, so a particle that steps through the frames billows and licks like film of the real thing instead of
 * fading as a round blob. Each frame is cleared to nothing at the edge of its cell, so sprites can be turned freely without bleeding into a neighbour.
 */
export const FLIP_COLS = 4;
export const FLIP_FRAMES = FLIP_COLS * FLIP_COLS;

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, k: number): number => a + (b - a) * k;

function hash2(ix: number, iy: number, seed: number): number {
  let n = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1274126177)) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function valueNoise(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);
  return mix(mix(a, b, sx), mix(c, d, sx), sy);
}

/** Fractal noise in 0..1. */
function fbm(x: number, y: number, seed: number, octaves: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let f = 1;
  for (let o = 0; o < octaves; o++) {
    sum += amp * valueNoise(x * f + o * 17.3, y * f - o * 9.1, seed + o * 31);
    norm += amp;
    amp *= 0.5;
    f *= 2.03;
  }
  return sum / norm;
}

type Texel = [number, number, number, number];

function buildSheet(cell: number, texel: (u: number, v: number, t: number, out: Texel) => void): THREE.DataTexture {
  const size = cell * FLIP_COLS;
  const data = new Uint8Array(size * size * 4);
  const out: Texel = [0, 0, 0, 0];
  const enc = (c: number): number => Math.round(clamp01(c) * 255);
  for (let f = 0; f < FLIP_FRAMES; f++) {
    const col = f % FLIP_COLS;
    const row = Math.floor(f / FLIP_COLS);
    const t = f / (FLIP_FRAMES - 1);
    for (let j = 0; j < cell; j++) {
      for (let i = 0; i < cell; i++) {
        texel(((i + 0.5) / cell) * 2 - 1, ((j + 0.5) / cell) * 2 - 1, t, out); // v grows upwards: the top of a sprite is the large j
        const k = ((row * cell + j) * size + col * cell + i) * 4;
        data[k] = enc(out[0]);
        data[k + 1] = enc(out[1]);
        data[k + 2] = enc(out[2]);
        data[k + 3] = enc(out[3]);
      }
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/** One flame burning out: a white-yellow core that spreads, turns orange, then dark red, with tongues leaning upwards. */
function fireTexel(u: number, v: number, t: number, out: Texel): void {
  const r = Math.hypot(u, v * 0.95) * 0.5; // in cell widths: 0.5 is the middle of an edge
  const nA = fbm(u * 2.1 + 1.7, v * 2.1 - t * 1.9, 11, 4);
  const nB = fbm(u * 3.1 - 4.2 + t * 0.7, v * 3.1 - t * 2.6, 23, 3);
  const n = nA * 0.65 + nB * 0.35;
  const radius = 0.17 + 0.27 * Math.sqrt(t) - 0.12 * t * t;
  const edge = radius * (0.55 + 0.95 * n) * (1 + 0.25 * Math.max(0, v));
  const body = smooth(0, 1, (edge - r) / (0.14 + 0.1 * t));
  const mask = 1 - smooth(0.34, 0.49, r);
  const burn = 1 - smooth(0.55, 1, t);
  const heat = clamp01(body * (1.15 - 0.85 * t) + (n - 0.5) * 0.35 * (1 - t));
  let cr: number;
  let cg: number;
  let cb: number;
  if (heat > 0.75) {
    const k = (heat - 0.75) / 0.25;
    cr = 1;
    cg = mix(0.62, 0.97, k);
    cb = mix(0.12, 0.78, k);
  } else if (heat > 0.4) {
    const k = (heat - 0.4) / 0.35;
    cr = mix(0.85, 1, k);
    cg = mix(0.22, 0.62, k);
    cb = mix(0.04, 0.12, k);
  } else {
    const k = heat / 0.4;
    cr = mix(0.15, 0.85, k);
    cg = mix(0.02, 0.22, k);
    cb = mix(0.01, 0.04, k);
  }
  out[0] = cr;
  out[1] = cg;
  out[2] = cb;
  out[3] = body * mask * (0.25 + 0.75 * burn);
}

/** One billowing puff of smoke, lit from the upper left, growing and thinning over the frames. */
function smokeTexel(u: number, v: number, t: number, out: Texel): void {
  const r = Math.hypot(u, v) * 0.5;
  const n = fbm(u * 2.4 + 5.1 + t * 0.5, v * 2.4 + 9.7 + t * 0.8, 31, 4);
  const fine = fbm(u * 5.2 + 2.0, v * 5.2 - t * 0.6, 47, 3);
  const radius = 0.2 + 0.2 * t;
  const edge = radius * (0.5 + 1.0 * n);
  const body = smooth(0, 1, (edge - r) / 0.2) * (1 - smooth(0.33, 0.49, r));
  const shade = 0.55 + 0.6 * (n - 0.5) + 0.25 * (-u * 0.5 + v * 0.7) + 0.15 * (fine - 0.5);
  const lum = Math.min(1, Math.max(0.18, shade));
  out[0] = lum;
  out[1] = lum;
  out[2] = lum * 1.02;
  out[3] = body * (0.55 + 0.45 * fine);
}

export interface FlipSheets {
  fire: THREE.DataTexture;
  smoke: THREE.DataTexture;
}

let sheets: FlipSheets | null = null;

/** The two sheets (made on first use, then shared). `lo` paints smaller frames for phones. */
export function flipSheets(lo: boolean): FlipSheets {
  if (!sheets) {
    const cell = lo ? 80 : 128;
    sheets = { fire: buildSheet(cell, fireTexel), smoke: buildSheet(cell, smokeTexel) };
  }
  return sheets;
}

const FLIP_VERT = /* glsl */ `
attribute float aSize;
attribute float aAlpha;
attribute vec3 aColor;
attribute vec2 aFlip;
varying float vAlpha;
varying vec3 vColor;
varying vec2 vFlip;
void main() {
  vAlpha = aAlpha;
  vColor = aColor;
  vFlip = aFlip;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * (360.0 / -mv.z);
  gl_Position = projectionMatrix * mv;
}`;

const FLIP_FRAG = /* glsl */ `
uniform sampler2D uMap;
uniform float uCols;
varying float vAlpha;
varying vec3 vColor;
varying vec2 vFlip;
vec2 cellOf(float f) { return vec2(mod(f, uCols), floor(f / uCols)); }
void main() {
  vec2 pc = gl_PointCoord - 0.5;
  float cs = cos(vFlip.y);
  float sn = sin(vFlip.y);
  vec2 q = vec2(cs * pc.x - sn * pc.y, sn * pc.x + cs * pc.y) + 0.5;
  if (q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0) discard;
  q.y = 1.0 - q.y;
  float last = uCols * uCols - 1.0;
  float f0 = floor(clamp(vFlip.x, 0.0, last));
  float f1 = min(f0 + 1.0, last);
  float k = clamp(vFlip.x, 0.0, last) - f0;
  vec4 a = texture2D(uMap, (cellOf(f0) + q) / uCols);
  vec4 b = texture2D(uMap, (cellOf(f1) + q) / uCols);
  vec4 tex = mix(a, b, k);
  gl_FragColor = vec4(vColor * tex.rgb, tex.a * vAlpha);
}`;

/** Material for point sprites that step through a flipbook (`aFlip` = frame, turn). */
export function flipMaterial(map: THREE.Texture, additive: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uMap: { value: map }, uCols: { value: FLIP_COLS } },
    vertexShader: FLIP_VERT,
    fragmentShader: FLIP_FRAG,
    transparent: true,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
}
