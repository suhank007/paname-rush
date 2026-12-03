import * as THREE from 'three';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { decodeChunk, HeightField, WorldManifestSchema, type ChunkData, type FreeGround, type Track, type WorldManifest } from '@paname/shared';
import type { Quality } from '../core/config';
import { buildLandmarkPlaceholder } from './landmarks';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mergeParts } from './merge';
import { placeKiosks } from './kiosks';
import { loadPropGeometries, loadStreetGeometries } from './props';
import { buildStreetLife, type StreetLife } from './streetLife';
import { buildAmbientLife, type AmbientLife } from './ambientLife';
import { DISTRICT_ROAD_Y } from './trackWorld';
import { buildBoats, type BoatSpot, type Boats } from './boats';
import { facadeKit, KIT, loadFacadeKitImages, paverTexture } from './textures';
import { buildTerrainGeometry } from './terrain';

/**
 * Facade kit lookup. A wall's UV carries: u = metres along the wall / 3.6, v = building variant * 16 + 1 + height / 6.4.
 * Roofs and ground use a fixed UV with v < 0.8 and get the plain wall colour (their vertex colours are pre-divided by it).
 * Walls: the ground floor (4.2 m) is a shopfront chosen per 7.2 m bay by a weighted hash of the bay and the building variant; upper floors pick a plain or balcony cell by a
 * hash of the wall position, with continuous balconies on the 2nd and 5th floors, like a Haussmann building.
 */
const FACADE_GLSL = `
uniform float uFacadeWet;
const vec3 FACADE_WALL = vec3(0.8388, 0.7605, 0.5972);
float facadeHash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
// Ground-floor shopfront cells of the atlas: 0 cafe, 1 bakery, 2 pharmacy, 3 florist, 4 arcade, 5 residential door, 6 bistro, 7 greengrocer.
// A Paris street is mostly ordinary ground floors (cafes, doors, arcades) with a few specialist shops, so the cell of each 7.2 m bay is
// drawn from this weighted list of 20 slots (cafe 4, residential 4, bakery 3, arcade 3, bistro 2, greengrocer 2, pharmacy 1, florist 1).
const int SHOP_SLOTS[20] = int[20](0, 0, 0, 0, 5, 5, 5, 5, 1, 1, 1, 4, 4, 4, 6, 6, 7, 7, 2, 3);
vec4 facadeSample(sampler2D tex, vec2 uv, bool emissive) {
  float variant = floor(uv.y / 16.0);
  float vl = uv.y - variant * 16.0;
  if (vl < 0.8) return emissive ? vec4(0.0) : vec4(FACADE_WALL, 1.0);
  float y = max((vl - 1.0) * 6.4, 0.0);
  float u = uv.x;
  vec2 dX = vec2(dFdx(u), dFdx(vl) * 6.4);
  vec2 dY = vec2(dFdy(u), dFdy(vl) * 6.4);
  const vec2 ATLAS = vec2(${KIT.W}.0, ${KIT.H}.0);
  float pxx; float pxy; float sx; float litKill = 1.0;
  if (y < 4.2) {
    int cell = SHOP_SLOTS[int(facadeHash(vec2(floor(u / 2.0) * 1.3 + variant * 5.0, 91.0)) * 19.999)];
    float col = float(cell - 4 * (cell / 4));
    float row = float(cell / 4);
    float mu = mix(0.004, 0.996, fract(u / 2.0));
    float fy = mix(0.01, 0.99, y / 4.2);
    pxx = col * ${KIT.shopW}.0 + mu * ${KIT.shopW}.0;
    pxy = row * ${KIT.shopH}.0 + (1.0 - fy) * ${KIT.shopH}.0;
    sx = 0.5 * ${KIT.shopW}.0;
    litKill = 0.78 + 0.22 * facadeHash(vec2(floor(u / 2.0) + variant * 3.0, 77.0));
  } else {
    float f = floor((y - 4.2) / 3.2);
    float fy = mix(0.01, 0.99, fract((y - 4.2) / 3.2));
    float h = facadeHash(vec2(floor(u) + variant * 7.0, f));
    float balcony = (f == 0.0 || f == 3.0) ? 1.0 : 0.0;
    float cell = balcony * 4.0 + floor(h * 3.999);
    float mu = mix(0.004, 0.996, fract(u));
    pxx = cell * ${KIT.cellW}.0 + mu * ${KIT.cellW}.0;
    pxy = ${KIT.upperTop}.0 + (1.0 - fy) * ${KIT.cellH}.0;
    sx = ${KIT.cellW}.0;
    litKill = step(facadeHash(vec2(floor(u) * 1.7 + variant, f + 31.0)), 0.55) * (0.55 + 0.45 * facadeHash(vec2(floor(u) * 3.1 + variant, f + 5.0)));
  }
  vec2 auv = vec2(pxx / ATLAS.x, 1.0 - pxy / ATLAS.y);
  vec2 gx = vec2(dX.x * sx / ATLAS.x, 40.0 * dX.y / ATLAS.y);
  vec2 gy = vec2(dY.x * sx / ATLAS.x, 40.0 * dY.y / ATLAS.y);
  vec4 c = textureGrad(tex, auv, gx, gy);
  if (emissive) return vec4(c.rgb * litKill, c.a);
  // weathering: every bay a touch lighter or darker than its neighbour, the foot of the wall sooted by the traffic and splashed by the road, and
  // in rain the whole stone drinking water (darker and richer, and darkest at the foot)
  float bay = facadeHash(vec2(floor(u / 2.0) * 0.7 + variant * 3.0 + floor(y / 3.2) * 5.0, 17.0));
  float foot = 1.0 - smoothstep(0.0, 1.9, y);
  float tone = (0.95 + 0.1 * bay) * (1.0 - foot * (0.17 + 0.13 * uFacadeWet));
  c.rgb = pow(c.rgb, vec3(1.0 + 0.14 * uFacadeWet)) * tone * (1.0 - 0.2 * uFacadeWet);
  return c;
}
`;

/** The material every wall, roof and ground piece of a baked world shares: the facade atlas, drawn per bay by the shader. */
export function createFacadeMaterial(quality: Quality, aniso: number, kitImages: Awaited<ReturnType<typeof loadFacadeKitImages>>): { mat: THREE.MeshStandardMaterial; disposables: Array<{ dispose(): void }>; setWet(wet: number): void } {
  const fac = facadeKit(aniso, kitImages, quality);
  const mat = new THREE.MeshStandardMaterial({ map: fac.map, emissiveMap: fac.emissive, emissive: new THREE.Color(0xffffff), emissiveIntensity: 0, vertexColors: true, roughness: 0.9 });
  const wet = { value: 0 };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms['uFacadeWet'] = wet;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FACADE_GLSL}`)
      .replace('#include <map_fragment>', '#ifdef USE_MAP\n  vec4 sampledDiffuseColor = facadeSample(map, vMapUv, false);\n  diffuseColor *= sampledDiffuseColor;\n#endif')
      .replace('#include <emissivemap_fragment>', '#ifdef USE_EMISSIVEMAP\n  vec4 emissiveColor = facadeSample(emissiveMap, vMapUv, true);\n  totalEmissiveRadiance *= emissiveColor.rgb;\n#endif');
  };
  mat.customProgramCacheKey = () => 'paname-facade-kit';
  return {
    mat,
    disposables: [fac.map, fac.emissive, mat],
    /** 0 = dry, 1 = rain: the walls darken and take a sheen. */
    setWet(w: number): void {
      wet.value = w;
      mat.roughness = 0.9 - 0.3 * w;
    },
  };
}

/** Chunk centres farther than the view radius from the camera are not drawn; only the nearest cast shadows. */
const SHADOW_RADIUS = 110;

export interface DistrictWorld {
  group: THREE.Group;
  /** Ground heights of the district (null = flat). The ground mesh is part of `group`. */
  terrain: HeightField | null;
  /** The composed showcase street (bookstalls, officers, a scooter), when this district has one. */
  street: StreetLife | null;
  /** Leaves, manhole steam and pigeons along the route (district maps only). */
  ambient: AmbientLife | null;
  /** A city world: where its manifest lives, so a second track on the same city (a race route) can share the loaded world. */
  key?: string;
  /** A free-roam city only: the walls, bridges and heights a car drives on (kept in step with the chunks that are loaded). */
  city?: CityHandle;
  update(night: number, focus: THREE.Vector3, wet?: number): void;
  dispose(): void;
}

/** What the game needs from a streamed city world, beyond drawing it. */
export interface CityHandle {
  ground: FreeGround;
  /** Where a car can start: points on real streets, facing along them. */
  spawns: Array<{ label: string; x: number; z: number; h: number }>;
  /** True when every chunk within one chunk of (x, z) is loaded, so the walls around a car there are real. */
  loadedAround(x: number, z: number): boolean;
  /** Loads (and builds) the chunks within `radius` metres of (x, z); resolves when they are in. */
  preload(x: number, z: number, radius: number): Promise<void>;
  /** Chunks drawn right now (a debug and performance read-out). */
  stats(): { loaded: number; inFlight: number; queued: number; triangles: number };
}

const SRGB_TO_LINEAR = new Float32Array(256).map((_, i) => {
  const c = i / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
});

export interface Merge {
  pos: number[];
  uv: number[];
  col: number[];
  idx: number[];
}

export const newMerge = (): Merge => ({ pos: [], uv: [], col: [], idx: [] });

/** The river's material: lit like any surface but with a moving ripple normal. `time.value` is the clock in seconds. */
export function createWaterMaterial(): { mat: THREE.MeshStandardMaterial; time: { value: number } } {
  const time = { value: 0 };
  const mat = new THREE.MeshStandardMaterial({ color: 0x3f7898, roughness: 0.16, metalness: 0.05 });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms['uTime'] = time;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPos;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nvarying vec3 vWPos;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec2 q = vWPos.xz;
        float w1 = sin(q.x * 0.31 + uTime * 0.9 + sin(q.y * 0.17) * 2.0);
        float w2 = sin(q.y * 0.47 - uTime * 0.7 + q.x * 0.11);
        float w3 = sin((q.x + q.y) * 0.9 + uTime * 1.7);
        vec3 nw = normalize(vec3(w1 * 0.1 + w3 * 0.05, 1.0, w2 * 0.1 + w3 * 0.05));
        normal = normalize((viewMatrix * vec4(nw, 0.0)).xyz);`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb *= 0.86 + 0.14 * sin(vWPos.x * 0.21 + vWPos.z * 0.13 + uTime * 0.5);`);
  };
  return { mat, time };
}

/** One mesh for all the river water of a district. */
function buildWater(manifest: WorldManifest, chunks: ReturnType<typeof decodeChunk>[]): { geo: THREE.BufferGeometry; mat: THREE.MeshStandardMaterial; time: { value: number } } | null {
  const pos: number[] = [];
  const idx: number[] = [];
  manifest.chunks.forEach((c, i) => {
    for (const mesh of chunks[i]!.meshes) {
      if (mesh.kind !== 'water') continue;
      const base = pos.length / 3;
      for (let v = 0; v < mesh.positions.length; v += 3) pos.push(mesh.positions[v]! + c.x, mesh.positions[v + 1]!, mesh.positions[v + 2]! + c.z);
      for (let v = 0; v < mesh.indices.length; v++) idx.push(mesh.indices[v]! + base);
    }
  });
  if (idx.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return { geo, ...createWaterMaterial() };
}

interface Block {
  cx: number;
  cz: number;
  merge: Merge;
}

/** Linear colour of the plain-wall texel of the facade tile (#ece2cb); flat surfaces sample it, so their colours are pre-divided by it. */
const WALL = [SRGB_TO_LINEAR[236]!, SRGB_TO_LINEAR[226]!, SRGB_TO_LINEAR[203]!] as const;
/** A plain-wall texel of the facade tile (between the balcony bars), used as the constant UV of roofs and ground. */
const FLAT_UV: readonly [number, number] = [20 / 144, 1 - 60 / 256];

/**
 * One mesh per 160 m chunk. Roofs and ground use the SAME textured material as the facades: their UVs point at a plain
 * wall texel and their vertex colours are divided by that texel's colour, so they still come out as authored.
 */
export function mergeChunk(data: ChunkData): Merge {
  const m = newMerge();
  for (const mesh of data.meshes) {
    if (mesh.kind === 'water') continue; // drawn separately (one animated mesh for the whole district)
    const flat = mesh.kind !== 'facade';
    const base = m.pos.length / 3;
    for (let v = 0; v < mesh.positions.length; v += 3) m.pos.push(mesh.positions[v]!, mesh.positions[v + 1]!, mesh.positions[v + 2]!);
    for (let v = 0; v < mesh.colors.length; v += 3) {
      const r = SRGB_TO_LINEAR[mesh.colors[v]!]!;
      const g = SRGB_TO_LINEAR[mesh.colors[v + 1]!]!;
      const b = SRGB_TO_LINEAR[mesh.colors[v + 2]!]!;
      if (flat) m.col.push(Math.min(1, r / WALL[0]), Math.min(1, g / WALL[1]), Math.min(1, b / WALL[2]));
      else m.col.push(r, g, b);
    }
    if (flat) for (let v = 0; v < mesh.positions.length / 3; v++) m.uv.push(FLAT_UV[0], FLAT_UV[1]);
    else for (let v = 0; v < mesh.uvs!.length; v++) m.uv.push(mesh.uvs![v]!);
    for (let v = 0; v < mesh.indices.length; v++) m.idx.push(mesh.indices[v]! + base);
  }
  return m;
}

function mergeChunks(manifest: WorldManifest, chunks: ReturnType<typeof decodeChunk>[]): Block[] {
  return manifest.chunks.map((c, i) => ({ cx: c.x, cz: c.z, merge: mergeChunk(chunks[i]!) }));
}

export function toGeometry(m: Merge): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(m.pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(m.col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(m.uv, 2));
  g.setIndex(m.idx);
  g.computeVertexNormals();
  return g;
}

let gltfLoader: GLTFLoader | null = null;
function loader(): GLTFLoader {
  if (!gltfLoader) {
    const draco = new DRACOLoader();
    draco.setDecoderPath(new URL('draco/gltf/', document.baseURI).href);
    gltfLoader = new GLTFLoader().setDRACOLoader(draco);
  }
  return gltfLoader;
}

/** Hero landmarks: the owner's model when one exists, otherwise the code-built stand-in. On a city map they are the skyline, drawn through the haze. */
export async function addLandmarks(
  group: THREE.Group,
  track: Track,
  o: { landmarkModels: ReadonlySet<string>; shadows: boolean; isWorld: boolean; terrain: HeightField | null; keep: <T extends { dispose(): void }>(x: T) => T },
): Promise<void> {
  const { landmarkModels, shadows, isWorld, terrain, keep } = o;
  for (const lm of track.data.landmarks) {
    const size = lm.size ?? [20, 20, 20];
    const holder = new THREE.Group();
    holder.position.set(lm.pos[0], lm.pos[1], lm.pos[2]);
    holder.rotation.y = lm.rotY;
    holder.scale.setScalar(lm.scale);
    group.add(holder);
    let usedModel = false;
    if (landmarkModels.has(lm.id)) {
      try {
        const gltf = await loader().loadAsync(new URL(`models/landmarks/lm_${lm.id}.glb`, document.baseURI).href);
        gltf.scene.traverse((o) => {
          if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = shadows;
          if (o.name === 'collider') o.visible = false;
        });
        // on a city map the landmarks are the skyline: they stay clear through the haze like the Eiffel Tower in the picture
        if (isWorld) {
          // far from the baked area a landmark is a silhouette in the haze: tinted towards the haze colour, in proportion to how far away it is
          const mid = terrain ? [terrain.meta.x0 + (terrain.meta.nx * terrain.meta.step) / 2, terrain.meta.z0 + (terrain.meta.nz * terrain.meta.step) / 2] : [0, 0];
          const far = Math.hypot(lm.pos[0] - mid[0]!, lm.pos[2] - mid[1]!);
          const tint = Math.min(0.62, Math.max(0, (far - 1200) / 4500));
          const haze = new THREE.Color(0xf0cfa8);
          gltf.scene.traverse((o) => {
            const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
            if (m && 'fog' in m) {
              m.fog = false;
              if (tint > 0) {
                m.color.lerp(haze, tint * 0.5);
                m.emissive.copy(haze);
                m.emissiveIntensity = tint * 0.75; // lifts the dark silhouette into the haze
              }
            }
          });
        }
        holder.add(gltf.scene);
        usedModel = true;
      } catch (err) {
        console.warn(`[landmark] lm_${lm.id}.glb failed to load, using the placeholder:`, err instanceof Error ? err.message : err);
      }
    }
    if (!usedModel) {
      const ph = buildLandmarkPlaceholder(lm.id, size);
      ph.castShadow = shadows;
      keep(ph.geometry);
      holder.add(ph);
    }
  }

}

/** Loads the baked world of one district (chunks, street furniture, landmarks) and returns renderable objects. */
export async function loadDistrictWorld(track: Track, districtId: string, quality: Quality, maxAniso: number, landmarkModels: ReadonlySet<string>): Promise<DistrictWorld> {
  const base = new URL(`districts/${districtId}/`, document.baseURI);
  const manifest = WorldManifestSchema.parse(await (await fetch(new URL('world.manifest.json', base).href)).json());
  let terrain: HeightField | null = null;
  if (manifest.terrain) {
    const { file, ...meta } = manifest.terrain;
    const res = await fetch(new URL(file, base).href);
    if (!res.ok) throw new Error(`terrain ${file}: HTTP ${res.status}`);
    terrain = HeightField.decode(meta, await res.arrayBuffer());
  }
  const kitImages = await loadFacadeKitImages();
  const propKit = await loadPropGeometries();
  const decoded = await Promise.all(
    manifest.chunks.map(async (c) => {
      const res = await fetch(new URL(c.file, base).href);
      if (!res.ok) throw new Error(`chunk ${c.file}: HTTP ${res.status}`);
      return decodeChunk(await res.arrayBuffer());
    }),
  );

  const group = new THREE.Group();
  group.name = 'districtWorld';
  const disposables: Array<{ dispose(): void }> = [];
  const keep = <T extends { dispose(): void }>(o: T): T => {
    disposables.push(o);
    return o;
  };
  const aniso = Math.min(maxAniso, quality === 'high' ? 8 : 4);
  const fm = createFacadeMaterial(quality, aniso, kitImages);
  fm.disposables.forEach((d) => keep(d));
  const facadeMat = fm.mat;
  const shadows = quality === 'high';
  const isWorld = districtId.startsWith('world-');
  if (terrain) {
    const paver = keep(paverTexture(aniso));
    const ground = new THREE.Mesh(keep(buildTerrainGeometry(terrain, track.centerline)), keep(new THREE.MeshStandardMaterial({ map: paver, roughness: 0.95 })));
    ground.name = 'terrain';
    if (isWorld) ground.renderOrder = -2;
    ground.receiveShadow = shadows;
    group.add(ground);
  }
  // a city map shows farther: its haze is thinner and a streamed chunk is cheap (the ground and the sky carry the distance)
  const viewRadius = isWorld ? (quality === 'high' ? 640 : 340) : quality === 'high' ? 360 : 215;
  const water = buildWater(manifest, decoded);
  if (water) {
    keep(water.geo);
    keep(water.mat);
    const wm = new THREE.Mesh(water.geo, water.mat);
    wm.name = 'water';
    if (isWorld) {
      // on a city map the river is drawn right after the ground and ignores its depth, so the water always fills its outline exactly
      // (the coarse ground lattice would otherwise poke through at the banks); everything else, quay walls and bridges included, draws after it
      wm.renderOrder = -1;
      water.mat.depthTest = false;
      water.mat.depthWrite = false;
    }
    group.add(wm);
  }

  const chunkMeshes: Array<{ cx: number; cz: number; mesh: THREE.Mesh }> = [];
  for (const block of mergeChunks(manifest, decoded)) {
    if (block.merge.idx.length === 0) continue;
    const mesh = new THREE.Mesh(keep(toGeometry(block.merge)), facadeMat);
    mesh.position.set(block.cx, 0, block.cz);
    mesh.receiveShadow = shadows;
    group.add(mesh);
    chunkMeshes.push({ cx: block.cx, cz: block.cz, mesh });
  }

  // ---- street furniture, instanced and merged to one draw call per type
  /**
   * Bakes every instance of a template (non-indexed, with normals and vertex colours) into ONE static geometry. Street
   * furniture is small (tens of thousands of triangles in total), so a single always-drawn mesh beats many instanced
   * cells in draw calls. Near-white template colours (tree foliage) take the per-instance tint.
   */
  const bake = (list: Array<[number, number, number, number]>, template: THREE.BufferGeometry, tint?: (i: number) => THREE.Color): THREE.BufferGeometry | null => {
    if (list.length === 0) return null;
    const pos = template.getAttribute('position');
    const nor = template.getAttribute('normal');
    const col = template.getAttribute('color');
    const n = pos.count;
    const P = new Float32Array(list.length * n * 3);
    const N = new Float32Array(list.length * n * 3);
    const C = new Float32Array(list.length * n * 3);
    const v = new THREE.Vector3();
    list.forEach(([x, z, sc, rot], k) => {
      const cos = Math.cos(rot);
      const sin = Math.sin(rot);
      const t = tint ? tint(k) : null;
      for (let i = 0; i < n; i++) {
        const px = pos.getX(i) * sc;
        const py = pos.getY(i) * sc;
        const pz = pos.getZ(i) * sc;
        const o = (k * n + i) * 3;
        P[o] = x + px * cos + pz * sin;
        P[o + 1] = 0.1 + py + (terrain ? terrain.at(x, z) : 0);
        P[o + 2] = z - px * sin + pz * cos;
        v.set(nor.getX(i), nor.getY(i), nor.getZ(i));
        N[o] = v.x * cos + v.z * sin;
        N[o + 1] = v.y;
        N[o + 2] = -v.x * sin + v.z * cos;
        const r = col.getX(i);
        const g = col.getY(i);
        const b = col.getZ(i);
        const white = t !== null && r > 0.95 && g > 0.95 && b > 0.95;
        C[o] = white ? t.r : r;
        C[o + 1] = white ? t.g : g;
        C[o + 2] = white ? t.b : b;
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(P, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
    g.setAttribute('color', new THREE.BufferAttribute(C, 3));
    return keep(g);
  };
  const vcMat = keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }));
  const lampMat = keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, emissive: new THREE.Color(0xffd98a), emissiveIntensity: 0 }));
  // only the globes glow at night (lamps and the Metro entrance), in their own colour: pale yellow lamps, amber Metro globes. The
  // mask keeps only vertex colours with a full red channel that are bright; green metal, stone, cream and gold stay dark
  lampMat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance = vec3(max(emissive.r, max(emissive.g, emissive.b))) * pow(vColor.rgb, vec3(2.0)) * smoothstep(0.9, 0.97, vColor.r) * smoothstep(0.5, 0.65, dot(vColor.rgb, vec3(0.3333)));');
  };
  lampMat.customProgramCacheKey = () => 'paname-lamp-globes';
  const tint = (i: number): THREE.Color => new THREE.Color().setHSL(0.24 + ((i * 37) % 10) * 0.006, 0.4, 0.28 + ((i * 53) % 10) * 0.012);

  // street furniture kit: small, recognisable Paris silhouettes built from primitives (one merged geometry each)
  const PARIS_GREEN = 0x1f4a38;
  const oldTree = (): THREE.BufferGeometry => mergeParts([
    // a pruned plane tree: straight trunk, flat-topped dense crown
    { geo: new THREE.CylinderGeometry(0.17, 0.24, 3.4, 5), color: 0x6a5a48, at: [0, 1.7, 0] },
    { geo: new THREE.IcosahedronGeometry(1.7, 0), color: 0xffffff, at: [0, 4.5, 0], scale: [1.3, 0.85, 1.3] },
  ]);
  const oldMorris = (): THREE.BufferGeometry => mergeParts([
    // Morris column: green drum, a band of posters, a dome and finial
    { geo: new THREE.CylinderGeometry(0.62, 0.66, 0.5, 14), color: PARIS_GREEN, at: [0, 0.25, 0] },
    { geo: new THREE.CylinderGeometry(0.58, 0.58, 1.9, 14), color: 0xe9d9b0, at: [0, 1.45, 0] },
    { geo: new THREE.CylinderGeometry(0.585, 0.585, 0.5, 14), color: 0xc8362b, at: [0, 1.15, 0] },
    { geo: new THREE.CylinderGeometry(0.64, 0.6, 0.3, 14), color: PARIS_GREEN, at: [0, 2.55, 0] },
    { geo: new THREE.ConeGeometry(0.7, 0.55, 14), color: PARIS_GREEN, at: [0, 2.95, 0] },
    { geo: new THREE.SphereGeometry(0.1, 8, 6), color: 0xd4b86a, at: [0, 3.3, 0] },
  ]);
  const oldMetro = (): THREE.BufferGeometry => mergeParts([
    // Art Nouveau Metro entrance: two curved green posts, a lantern globe each, a plaque, a balustrade (no logos)
    { geo: new THREE.CylinderGeometry(0.06, 0.08, 3.0, 6), color: PARIS_GREEN, at: [-0.7, 1.5, 0] },
    { geo: new THREE.CylinderGeometry(0.06, 0.08, 3.0, 6), color: PARIS_GREEN, at: [0.7, 1.5, 0] },
    { geo: new THREE.TorusGeometry(0.7, 0.05, 6, 14, Math.PI), color: PARIS_GREEN, at: [0, 3.0, 0] },
    { geo: new THREE.SphereGeometry(0.2, 8, 6), color: 0xffd98a, at: [-0.7, 3.25, 0] },
    { geo: new THREE.SphereGeometry(0.2, 8, 6), color: 0xffd98a, at: [0.7, 3.25, 0] },
    { geo: new THREE.BoxGeometry(1.1, 0.34, 0.06), color: 0xe9d8a6, at: [0, 2.55, 0] },
    { geo: new THREE.BoxGeometry(1.7, 0.7, 0.07), color: PARIS_GREEN, at: [0, 0.55, 0] },
    { geo: new THREE.BoxGeometry(1.8, 0.07, 0.16), color: PARIS_GREEN, at: [0, 0.95, 0] },
  ]);
  const oldFountain = (): THREE.BufferGeometry => mergeParts([
    // Wallace fountain: octagonal base, four caryatid-like pillars, a dome
    { geo: new THREE.CylinderGeometry(0.62, 0.7, 0.35, 8), color: PARIS_GREEN, at: [0, 0.175, 0] },
    ...([[-0.32, -0.32], [0.32, -0.32], [-0.32, 0.32], [0.32, 0.32]] as const).map(([x, z]) => ({ geo: new THREE.CylinderGeometry(0.07, 0.07, 1.2, 6), color: PARIS_GREEN, at: [x, 0.95, z] as [number, number, number] })),
    { geo: new THREE.CylinderGeometry(0.5, 0.55, 0.12, 8), color: PARIS_GREEN, at: [0, 1.6, 0] },
    { geo: new THREE.ConeGeometry(0.56, 0.5, 8), color: PARIS_GREEN, at: [0, 1.92, 0] },
    { geo: new THREE.SphereGeometry(0.07, 6, 4), color: 0xd4b86a, at: [0, 2.22, 0] },
  ]);
  const oldLamp = (): THREE.BufferGeometry => mergeParts([
    // Haussmann street lamp: slim pole, a small arm and a lantern
    { geo: new THREE.CylinderGeometry(0.06, 0.1, 5.4, 6), color: PARIS_GREEN, at: [0, 2.7, 0] },
    { geo: new THREE.BoxGeometry(0.05, 0.05, 0.7), color: PARIS_GREEN, at: [0, 5.35, 0.3] },
    { geo: new THREE.BoxGeometry(0.34, 0.42, 0.34), color: 0xfff1c9, at: [0, 5.2, 0.62] },
  ]);
  // The Blender models replace the code-built shapes. Phones (low quality) keep the cheap code-built tree and lamp, which are
  // the two props with hundreds of instances, and cap the other three so the triangle budget holds.
  const high = quality === 'high';
  const kitGeo = (id: 'morris' | 'fountain' | 'metro' | 'lamp' | 'tree' | 'kiosk', use = true): THREE.BufferGeometry | null => (use ? (propKit[id]?.clone() ?? null) : null);
  const kTree = kitGeo('tree', high);
  const kLamp = kitGeo('lamp', high);
  const kMorris = kitGeo('morris');
  const kMetro = kitGeo('metro');
  const kFountain = kitGeo('fountain');
  const kKiosk = kitGeo('kiosk');
  const treeT = kTree ?? oldTree();
  const lampT = kLamp ?? oldLamp();
  const morrisT = kMorris ?? oldMorris();
  const metroT = kMetro ?? oldMetro();
  const fountainT = kFountain ?? oldFountain();
  const capLow = (list: Array<[number, number, number, number]>, n: number, geo: THREE.BufferGeometry | null): Array<[number, number, number, number]> => (!high && geo ? list.slice(0, n) : list);
  const furniture = [
    bake(manifest.props.tree.slice(0, high ? 520 : 300), treeT, tint),
    bake(capLow(manifest.props.morris, 30, kMorris), morrisT),
    bake(capLow(manifest.props.fountain, 24, kFountain), fountainT),
    kKiosk ? bake(capLow(placeKiosks(manifest.props.metro, track.centerline), 12, kKiosk), kKiosk) : null,
  ].filter((g): g is THREE.BufferGeometry => g !== null);
  if (furniture.length > 0) {
    const merged = mergeGeometries(furniture, false);
    if (merged) group.add(new THREE.Mesh(keep(merged), vcMat));
  }
  // lamps and Metro entrances share the glowing material (their globes light up at night)
  const lit = [bake(manifest.props.lamp.slice(0, high ? 240 : 140), lampT), bake(capLow(manifest.props.metro, 20, kMetro), metroT)].filter((g): g is THREE.BufferGeometry => g !== null);
  if (lit.length > 0) {
    const mergedLit = mergeGeometries(lit, false);
    if (mergedLit) group.add(new THREE.Mesh(keep(mergedLit), lampMat));
  }

  // warm pools of light on the ground under the street lamps (one instanced, additive mesh; visible only when lights are on)
  const poolList = manifest.props.lamp.slice(0, 240);
  let poolMat: THREE.MeshBasicMaterial | null = null;
  let pools: THREE.InstancedMesh | null = null;
  if (poolList.length > 0) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g2 = c.getContext('2d')!;
    const grad = g2.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,214,140,1)');
    grad.addColorStop(0.35, 'rgba(255,190,110,0.55)');
    grad.addColorStop(1, 'rgba(255,170,90,0)');
    g2.fillStyle = grad;
    g2.fillRect(0, 0, 64, 64);
    const tex = keep(new THREE.CanvasTexture(c));
    tex.colorSpace = THREE.SRGBColorSpace;
    poolMat = keep(new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: true }));
    const quad = keep(new THREE.PlaneGeometry(1, 1));
    quad.rotateX(-Math.PI / 2);
    pools = new THREE.InstancedMesh(quad, poolMat, poolList.length);
    const m4 = new THREE.Matrix4();
    poolList.forEach(([x, z], i) => {
      m4.makeScale(11, 1, 11).setPosition(x, 0.17 + (terrain ? terrain.at(x, z) : 0), z);
      pools!.setMatrixAt(i, m4);
    });
    pools.frustumCulled = false;
    pools.renderOrder = 2;
    pools.visible = false;
    group.add(pools);
  }
  [treeT, morrisT, metroT, fountainT, lampT, kKiosk].forEach((g) => g?.dispose());

  await addLandmarks(group, track, { landmarkModels, shadows, isWorld, terrain, keep });

  // city maps carry a scene.json (boats on the river, more to come)
  let boats: Boats | null = null;
  if (isWorld) {
    try {
      const res = await fetch(new URL('scene.json', base).href);
      if (res.ok) {
        boats = buildBoats(((await res.json()) as { boats?: BoatSpot[] }).boats ?? []);
        if (boats) group.add(boats.group);
      }
    } catch {
      /* no scene file: no boats */
    }
  }
  const street = buildStreetLife(districtId, track.centerline, terrain, await loadStreetGeometries().catch(() => ({})), quality === 'low');
  if (street) group.add(street.group);
  const ambient = buildAmbientLife({ districtId, centerline: track.centerline, terrain, trees: manifest.props.tree, low: quality === 'low', roadLift: DISTRICT_ROAD_Y });
  if (ambient) group.add(ambient.group);

  return {
    group,
    terrain,
    street,
    ambient,
    update(night: number, focus: THREE.Vector3, wet = 0): void {
      fm.setWet(wet);
      facadeMat.emissiveIntensity = night * 0.95;
      lampMat.emissiveIntensity = night * 1.9;
      if (water) water.time.value = performance.now() / 1000;
      boats?.update(performance.now() / 1000);
      if (pools && poolMat) {
        pools.visible = night > 0.02;
        poolMat.opacity = Math.min(1, night) * 0.8;
      }
      for (const c of chunkMeshes) {
        const d = Math.hypot(focus.x - c.cx, focus.z - c.cz);
        c.mesh.visible = d < viewRadius;
        c.mesh.castShadow = shadows && d < SHADOW_RADIUS;
      }
    },
    dispose(): void {
      street?.dispose();
      ambient?.dispose();
      boats?.dispose();
      for (const d of disposables) d.dispose();
    },
  };
}
