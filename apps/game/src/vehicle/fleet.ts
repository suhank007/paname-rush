import * as THREE from 'three';
import { Rng } from '@paname/shared';
import { bakeStaticDriver, randomDriverStyle, type DriverStyle } from './driver';
import type { LiveryInfo, TukTukRig } from './tuktuk';

const CELLS = 3; // livery sheet is 3x3 cells
const CELL_PX = 1024;
const DRIVER_VARIANTS = 3;

interface Part {
  inst: THREE.InstancedMesh;
  perCar: THREE.Mesh[];
  livery: THREE.InstancedBufferAttribute;
}

/** Makes every material read its UVs from the cell chosen per instance (attribute `aLivery`, 0..8). */
function patchLivery(mat: THREE.MeshStandardMaterial): void {
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aLivery;')
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
#ifdef USE_MAP
  vMapUv = (vMapUv + vec2(mod(aLivery, ${CELLS}.0), floor(aLivery / ${CELLS}.0))) / ${CELLS}.0;
#endif`,
      );
  };
  mat.customProgramCacheKey = () => 'paname-fleet-livery';
}

function meshesOf(root: THREE.Object3D): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh);
  });
  return out;
}

/**
 * Renders the AI rivals with GPU instancing: one draw call per part (body, wheels, fork, handlebar, driver variants)
 * for ALL rivals together, instead of ~45 per car. Each car keeps its own node hierarchy (steering, wheel spin, lean)
 * which supplies the instance matrices every frame. The 9 livery atlases are packed into one 3x3 sheet and each
 * instance picks its cell in the shader.
 */
export class Fleet {
  readonly group = new THREE.Group();
  private readonly parts: Part[] = [];
  private readonly drivers: Array<{ inst: THREE.InstancedMesh; cars: number[] }> = [];
  private readonly sheet: THREE.CanvasTexture;
  private readonly sheetCtx: CanvasRenderingContext2D;
  private readonly zero = new THREE.Matrix4().makeScale(0, 0, 0);

  constructor(
    template: TukTukRig,
    private readonly cars: TukTukRig[],
    castShadow: boolean,
    seed = 77,
  ) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = CELLS * CELL_PX;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas is not available');
    this.sheetCtx = ctx;
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    this.sheet = new THREE.CanvasTexture(canvas);
    this.sheet.flipY = false;
    this.sheet.colorSpace = THREE.SRGBColorSpace;
    this.sheet.anisotropy = 4;

    const tpl = meshesOf(template.model);
    const perCarMeshes = cars.map((c) => meshesOf(c.model));
    for (const list of perCarMeshes) {
      if (list.length !== tpl.length) throw new Error('fleet: cloned car does not match the template');
    }

    const matCache = new Map<string, THREE.MeshStandardMaterial>();
    const fleetMaterial = (src: THREE.Material): THREE.MeshStandardMaterial => {
      const cached = matCache.get(src.uuid);
      if (cached) return cached;
      const m = (src as THREE.MeshStandardMaterial).clone();
      m.map = this.sheet;
      patchLivery(m);
      matCache.set(src.uuid, m);
      return m;
    };

    tpl.forEach((mesh, k) => {
      const src = Array.isArray(mesh.material) ? mesh.material[0]! : mesh.material;
      const geometry = mesh.geometry.clone();
      const livery = new THREE.InstancedBufferAttribute(new Float32Array(cars.length), 1);
      geometry.setAttribute('aLivery', livery);
      const inst = new THREE.InstancedMesh(geometry, fleetMaterial(src), cars.length);
      inst.frustumCulled = false;
      inst.castShadow = castShadow && !(src as THREE.Material).transparent;
      inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.group.add(inst);
      this.parts.push({ inst, perCar: perCarMeshes.map((l) => l[k]!), livery });
    });

    // the cloned cars only supply transforms: hide their own meshes
    for (const list of perCarMeshes) for (const m of list) m.visible = false;

    // driver variants (beret / cap / bare-headed) baked into single meshes, assigned round-robin
    const rng = new Rng(seed);
    const styles: DriverStyle[] = Array.from({ length: DRIVER_VARIANTS }, (_, v) => {
      const s = randomDriverStyle(rng);
      s.hat = (['beret', 'cap', 'none'] as const)[v]!;
      s.stripes = false;
      return s;
    });
    const driverMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
    for (let v = 0; v < DRIVER_VARIANTS; v++) {
      const idx = cars.map((_, j) => j).filter((j) => j % DRIVER_VARIANTS === v);
      if (idx.length === 0) continue;
      const inst = new THREE.InstancedMesh(bakeStaticDriver(styles[v]!), driverMat, idx.length);
      inst.frustumCulled = false;
      inst.castShadow = castShadow;
      inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      const tint = new THREE.Color();
      idx.forEach((_, i) => {
        // a little per-driver colour variation so the same variant does not look cloned
        tint.setRGB(rng.range(0.7, 1), rng.range(0.7, 1), rng.range(0.7, 1));
        inst.setColorAt(i, tint);
      });
      this.group.add(inst);
      this.drivers.push({ inst, cars: idx });
    }
  }

  /** Loads the livery atlases into the 3x3 sheet (cell i = livery i). Call once. */
  async loadSheet(liveries: LiveryInfo[]): Promise<void> {
    await Promise.all(
      liveries.slice(0, CELLS * CELLS).map(
        (l, i) =>
          new Promise<void>((resolve) => {
            const img = new Image();
            img.onload = () => {
              this.sheetCtx.drawImage(img, (i % CELLS) * CELL_PX, Math.floor(i / CELLS) * CELL_PX, CELL_PX, CELL_PX);
              resolve();
            };
            img.onerror = () => resolve();
            img.src = new URL(l.file, document.baseURI).href;
          }),
      ),
    );
    this.sheet.needsUpdate = true;
  }

  /** Which livery cell each car uses (index into the livery list). */
  setLiveries(cells: number[]): void {
    for (const p of this.parts) {
      cells.forEach((c, j) => p.livery.setX(j, c));
      p.livery.needsUpdate = true;
    }
  }

  /** Repaints one livery cell as a white police car (grey-scales and brightens what was loaded into it). */
  paintPolice(cell: number): void {
    const x = (cell % CELLS) * CELL_PX;
    const y = Math.floor(cell / CELLS) * CELL_PX;
    this.sheetCtx.save();
    this.sheetCtx.filter = 'grayscale(0.9) brightness(1.6) contrast(0.85)';
    this.sheetCtx.drawImage(this.sheetCtx.canvas, x, y, CELL_PX, CELL_PX, x, y, CELL_PX, CELL_PX);
    this.sheetCtx.restore();
    this.sheet.needsUpdate = true;
  }

  /** Copies every car's current part transforms into the instance buffers. Cars with `visible[j]` false are hidden. */
  update(visible: readonly boolean[]): void {
    for (let j = 0; j < this.cars.length; j++) this.cars[j]!.root.updateMatrixWorld(true);
    // cars hidden at the END of the list (the police) are dropped from the draw entirely, not drawn as zero-size instances
    const last = visible.lastIndexOf(true);
    for (const p of this.parts) {
      for (let j = 0; j < this.cars.length; j++) p.inst.setMatrixAt(j, visible[j] ? p.perCar[j]!.matrixWorld : this.zero);
      p.inst.count = last + 1;
      p.inst.instanceMatrix.needsUpdate = true;
    }
    for (const d of this.drivers) {
      d.cars.forEach((j, i) => d.inst.setMatrixAt(i, visible[j] ? this.cars[j]!.model.matrixWorld : this.zero));
      d.inst.count = d.cars.filter((j) => j <= last).length;
      d.inst.instanceMatrix.needsUpdate = true;
    }
  }
}
