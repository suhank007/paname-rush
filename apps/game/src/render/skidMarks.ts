import * as THREE from 'three';

/** How far above the road the marks lie (m); the polygon offset does the rest of the work against z-fighting. */
const LIFT = 0.04;
/** A mark is extended only after the tyre has travelled this far (m): keeps the number of quads down. */
const STEP = 0.4;

interface Trail {
  x: number;
  y: number;
  z: number;
  /** Half-width vector of the last quad edge, so the next quad starts exactly where the last ended. */
  nx: number;
  nz: number;
  has: boolean;
}

/** The tyre-tread strip: dark in the two tread bands, soft at both edges, a touch worn in the middle. */
function treadTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 8;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 32, 0);
  grad.addColorStop(0, 'rgba(255,255,255,0)');
  grad.addColorStop(0.14, 'rgba(255,255,255,0.95)');
  grad.addColorStop(0.42, 'rgba(255,255,255,0.8)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.62)');
  grad.addColorStop(0.58, 'rgba(255,255,255,0.8)');
  grad.addColorStop(0.86, 'rgba(255,255,255,0.95)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 32, 8);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Rubber left on the road by sliding tyres. One dynamic mesh holds a ring of quads, each laid between two samples of a tyre's path; when the ring is
 * full the oldest marks give way. One draw call, however many cars are drifting. Only the part of the buffers that changed is sent to the GPU.
 */
export class SkidMarks {
  readonly mesh: THREE.Mesh;
  private readonly max: number;
  private readonly pos: THREE.BufferAttribute;
  private readonly col: THREE.BufferAttribute;
  private readonly uv: THREE.BufferAttribute;
  private readonly geo = new THREE.BufferGeometry();
  private cursor = 0;
  private filled = 0;
  private lo = Infinity;
  private hi = -1;
  private wrapped = false;
  private readonly trails = new Map<number, Trail>();
  private nextKey = 0;

  constructor(max = 5000) {
    this.max = Math.min(max, 16000);
    this.pos = new THREE.BufferAttribute(new Float32Array(this.max * 12), 3);
    this.col = new THREE.BufferAttribute(new Float32Array(this.max * 16), 4);
    this.uv = new THREE.BufferAttribute(new Float32Array(this.max * 8), 2);
    this.pos.setUsage(THREE.DynamicDrawUsage);
    this.col.setUsage(THREE.DynamicDrawUsage);
    const index = new Uint16Array(this.max * 6);
    for (let i = 0; i < this.max; i++) {
      const v = i * 4;
      index.set([v, v + 1, v + 2, v + 2, v + 1, v + 3], i * 6);
      this.uv.setXY(v, 0, 0);
      this.uv.setXY(v + 1, 1, 0);
      this.uv.setXY(v + 2, 0, 1);
      this.uv.setXY(v + 3, 1, 1);
    }
    this.geo.setAttribute('position', this.pos);
    this.geo.setAttribute('color', this.col);
    this.geo.setAttribute('uv', this.uv);
    this.geo.setIndex(new THREE.BufferAttribute(index, 1));
    this.geo.setDrawRange(0, 0);
    const mat = new THREE.MeshBasicMaterial({
      map: treadTexture(),
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.visible = false;
  }

  /** Quads laid so far (at most the capacity). */
  get count(): number {
    return this.filled;
  }

  /** A fresh id for a tyre (a car takes two). */
  newKey(): number {
    return this.nextKey++;
  }

  /** The tyre `key` is on the road at (x, y, z), marking with strength `alpha` (0..1), `width` metres wide. */
  stamp(key: number, x: number, y: number, z: number, alpha: number, width = 0.34): void {
    let t = this.trails.get(key);
    if (!t) {
      t = { x, y, z, nx: 0, nz: 0, has: false };
      this.trails.set(key, t);
    }
    if (alpha < 0.03) {
      t.has = false;
      t.x = x;
      t.y = y;
      t.z = z;
      return;
    }
    if (!t.has) {
      // the first sample of a mark only remembers where it began
      t.x = x;
      t.y = y;
      t.z = z;
      t.nx = t.nz = 0;
      t.has = true;
      return;
    }
    const dx = x - t.x;
    const dz = z - t.z;
    const d = Math.hypot(dx, dz);
    if (d < STEP) return;
    if (d > 5) {
      // a jump (a reset, a teleport): start again here
      t.x = x;
      t.y = y;
      t.z = z;
      t.nx = t.nz = 0;
      return;
    }
    const hw = width / 2;
    const nx = (-dz / d) * hw;
    const nz = (dx / d) * hw;
    const sx = t.nx === 0 && t.nz === 0 ? nx : t.nx;
    const sz = t.nx === 0 && t.nz === 0 ? nz : t.nz;
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    if (this.cursor === 0) this.wrapped = true;
    this.filled = Math.min(this.max, this.filled + 1);
    const v = i * 4;
    const y0 = t.y + LIFT;
    const y1 = y + LIFT;
    this.pos.setXYZ(v, t.x + sx, y0, t.z + sz);
    this.pos.setXYZ(v + 1, t.x - sx, y0, t.z - sz);
    this.pos.setXYZ(v + 2, x + nx, y1, z + nz);
    this.pos.setXYZ(v + 3, x - nx, y1, z - nz);
    const a = alpha * (0.78 + Math.random() * 0.22);
    for (let k = 0; k < 4; k++) this.col.setXYZW(v + k, 0.01, 0.01, 0.012, a);
    this.lo = Math.min(this.lo, i);
    this.hi = Math.max(this.hi, i);
    t.x = x;
    t.y = y;
    t.z = z;
    t.nx = nx;
    t.nz = nz;
  }

  /** The tyre `key` is no longer marking (it gripped again, or the car is gone): the next mark starts afresh. */
  lift(key: number): void {
    const t = this.trails.get(key);
    if (t) t.has = false;
  }

  /** Sends what changed this frame to the GPU. Call once per frame, after all the stamps. */
  flush(): void {
    if (this.hi < 0) return;
    const lo = this.wrapped ? 0 : this.lo;
    const hi = this.wrapped ? this.max - 1 : this.hi;
    for (const [attr, per] of [[this.pos, 12], [this.col, 16]] as const) {
      attr.clearUpdateRanges();
      attr.addUpdateRange(lo * per, (hi - lo + 1) * per);
      attr.needsUpdate = true;
    }
    this.uv.needsUpdate = this.uv.version === 0; // the texture coordinates never change after the first upload
    this.geo.setDrawRange(0, this.filled * 6);
    this.mesh.visible = this.filled > 0;
    this.lo = Infinity;
    this.hi = -1;
    this.wrapped = false;
  }

  clear(): void {
    this.cursor = 0;
    this.filled = 0;
    this.lo = Infinity;
    this.hi = -1;
    this.wrapped = false;
    this.trails.clear();
    this.geo.setDrawRange(0, 0);
    this.mesh.visible = false;
  }
}
