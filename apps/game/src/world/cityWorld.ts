import { gunzipSync } from 'three/addons/libs/fflate.module.js';
import * as THREE from 'three';
import { decodeChunk, FreeGround, HeightField, WorldManifestSchema, type ChunkData, type Track } from '@paname/shared';
import type { Quality } from '../core/config';
import { buildBoats, type BoatSpot, type Boats } from './boats';
import { addLandmarks, createFacadeMaterial, createWaterMaterial, mergeChunk, toGeometry, type CityHandle, type DistrictWorld } from './districtWorld';
import { PackCache } from './chunkPacks';
import { fetchBytes } from './fetchBytes';
import { buildTerrainApron, buildTerrainTile } from './terrain';
import { loadFacadeKitImages, paverTexture } from './textures';

/**
 * A whole baked city drawn as a stream of 160 m chunks around a focus point (the car, or the fly camera). Each chunk is one file; when one
 * arrives it becomes a wall/roof/ground mesh, a river mesh and a ground tile, and its collision goes into the `FreeGround` the car drives
 * on. A chunk that falls too far behind is taken out again, geometry freed. The height field is small (a few MB even for all of Paris), so it
 * is loaded whole; everything heavy streams.
 */

interface Entry {
  key: string;
  /** Chunk grid coordinates and centre in world metres. */
  ix: number;
  iz: number;
  x: number;
  z: number;
  /** The chunk file, absent for a cell that only has ground. In a build that bundles its chunks this is the pack the chunk sits in. */
  file: string | null;
  /** Where the chunk starts in its pack and how long it is; null when `file` is the chunk on its own. */
  off: number | null;
  len: number | null;
}

interface Live {
  meshes: THREE.Mesh[];
  geos: THREE.BufferGeometry[];
  triangles: number;
  /** The facade mesh, which is the one that casts shadows. */
  body: THREE.Mesh | null;
  /** Built from the ground alone because the chunk file did not arrive; it is fetched again once the retry wait is over and the buildings replace this. */
  partial: boolean;
}

/** Chunks farther than the view radius from the camera are not drawn; only the nearest cast shadows. */
const SHADOW_RADIUS = 110;
const MAX_IN_FLIGHT = 4;
const BUILDS_PER_FRAME = 1;
/** How long a chunk that failed to load is left alone before it is tried again, seconds. */
const RETRY_AFTER = 8;
/** A chunk file is 40 to 100 KB: if one has not arrived in this long the connection has stalled, and the request is dropped and counted as failed, milliseconds. */
const FETCH_TIMEOUT = 8000;
/** A pack (the chunk files of one square of the map, up to about half a MB) gets longer than a single chunk file to arrive, milliseconds. */
const PACK_FETCH_TIMEOUT = 20000;

interface SceneFile {
  boats?: BoatSpot[];
  spawns?: Array<{ label: string; x: number; z: number; h: number }>;
}

/**
 * The release ships the chunk files gzipped (the whole map is 138 MB raw and Vercel's free plan takes 100 MB per deployment). A gzip stream starts
 * with 1f 8b; a file that is plain, or that a server already decompressed, passes through untouched.
 */
async function inflateIfGzip(b: ArrayBuffer): Promise<ArrayBuffer> {
  const u = new Uint8Array(b, 0, Math.min(2, b.byteLength));
  if (u.length === 2 && u[0] === 0x1f && u[1] === 0x8b) {
    if (typeof DecompressionStream !== 'undefined') {
      try {
        return await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
      } catch {
        // fall through to the small in-page inflater
      }
    }
    // iPhones before iOS 16.4 (and some older Android browsers) have no DecompressionStream: inflate in script instead of feeding gzip bytes to the parser
    const out = gunzipSync(new Uint8Array(b));
    return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer;
  }
  return b;
}

export async function loadCityWorld(track: Track, id: string, quality: Quality, maxAniso: number, landmarkModels: ReadonlySet<string>, start: { x: number; z: number } | null): Promise<DistrictWorld> {
  // a race route (world-paris-gp) has no chunks of its own: its track.json points at the city's manifest
  const manifestUrl = new URL(track.data.assets.world ?? 'world.manifest.json', new URL(`districts/${id}/`, document.baseURI));
  const base = new URL('./', manifestUrl);
  const manifest = WorldManifestSchema.parse(await (await fetch(manifestUrl.href)).json());
  if (!manifest.terrain) throw new Error(`${id}: a city map needs a height field`);
  const { file: terrainFile, ...meta } = manifest.terrain;
  const res = await fetch(new URL(terrainFile, base).href);
  if (!res.ok) throw new Error(`terrain ${terrainFile}: HTTP ${res.status}`);
  const field = HeightField.decode(meta, await res.arrayBuffer());
  const kitImages = await loadFacadeKitImages();
  const scene: SceneFile = await fetch(new URL('scene.json', base).href)
    .then((r) => (r.ok ? (r.json() as Promise<SceneFile>) : {}))
    .catch(() => ({}));

  const size = manifest.chunkSize;
  const ground = new FreeGround(field, size);
  const group = new THREE.Group();
  group.name = 'cityWorld';
  const disposables: Array<{ dispose(): void }> = [];
  const keep = <T extends { dispose(): void }>(o: T): T => {
    disposables.push(o);
    return o;
  };
  const high = quality === 'high';
  const shadows = high;
  const aniso = Math.min(maxAniso, high ? 8 : 4);
  const viewRadius = high ? 640 : 340;
  const loadRadius = viewRadius + size * 0.8;
  const unloadRadius = loadRadius + size * 0.9;

  const fm = createFacadeMaterial(quality, aniso, kitImages);
  fm.disposables.forEach((d) => keep(d));
  const facadeMat = fm.mat;
  const groundMat = keep(new THREE.MeshStandardMaterial({ map: keep(paverTexture(aniso)), roughness: 0.95 }));
  const water = createWaterMaterial();
  keep(water.mat);

  // the whole map is a grid of chunk cells: every manifest chunk, and every cell the height field covers (a cell with no buildings still needs ground)
  const entries = new Map<string, Entry>();
  const at = (ix: number, iz: number): Entry => {
    const key = `${ix}_${iz}`;
    let e = entries.get(key);
    if (!e) {
      e = { key, ix, iz, x: (ix + 0.5) * size, z: (iz + 0.5) * size, file: null, off: null, len: null };
      entries.set(key, e);
    }
    return e;
  };
  for (const c of manifest.chunks) {
    const e = at(Math.floor(c.x / size), Math.floor(c.z / size));
    e.file = c.file;
    // both or neither: a half-described pack entry is read as a chunk file of its own, which then fails loudly rather than reading the wrong bytes
    if (c.off !== undefined && c.len !== undefined) {
      e.off = c.off;
      e.len = c.len;
    }
  }
  const fx1 = field.meta.x0 + (field.meta.nx - 1) * field.meta.step;
  const fz1 = field.meta.z0 + (field.meta.nz - 1) * field.meta.step;
  for (let iz = Math.floor(field.meta.z0 / size); iz <= Math.floor(fz1 / size); iz++) for (let ix = Math.floor(field.meta.x0 / size); ix <= Math.floor(fx1 / size); ix++) at(ix, iz);

  const apron = new THREE.Mesh(keep(buildTerrainApron(field)), groundMat);
  apron.name = 'terrainApron';
  apron.renderOrder = -2;
  apron.receiveShadow = shadows;
  group.add(apron);

  // ---- the stream
  const live = new Map<string, Live>();
  const inflight = new Map<string, Promise<ChunkData | null>>();
  const queued = new Set<string>();
  const ready: Array<{ e: Entry; data: ChunkData | null }> = [];
  const failedAt = new Map<string, number>();
  let clock = 0;
  const packs = new PackCache((url) => fetchBytes(url, PACK_FETCH_TIMEOUT));

  const fetchChunk = (e: Entry): Promise<ChunkData | null> => {
    let p = inflight.get(e.key);
    if (!p) {
      const file = e.file;
      const raw: Promise<ChunkData | null> = file
        ? (e.off !== null && e.len !== null ? packs.slice(new URL(file, base).href, e.off, e.len) : fetchBytes(new URL(file, base).href, FETCH_TIMEOUT))
            .then((b) => inflateIfGzip(b))
            .then((b) => decodeChunk(b))
            .then((data) => {
              failedAt.delete(e.key);
              return data;
            })
        : Promise.resolve(null);
      p = raw
        .catch((err: unknown) => {
          console.warn('[city]', err instanceof Error ? err.message : err);
          failedAt.set(e.key, clock);
          return null;
        })
        .then((data) => {
          inflight.delete(e.key);
          return data;
        });
      inflight.set(e.key, p);
    }
    return p;
  };

  const unload = (key: string): void => {
    const l = live.get(key);
    if (!l) return;
    for (const m of l.meshes) group.remove(m);
    for (const g of l.geos) g.dispose();
    ground.removeChunk(key);
    live.delete(key);
  };

  const build = (e: Entry, data: ChunkData | null): void => {
    const was = live.get(e.key);
    if (was) {
      // a chunk that came back after its file failed takes the place of its ground-only version; anything else already built stays as it is
      if (!was.partial || !data) return;
      unload(e.key);
    }
    const l: Live = { meshes: [], geos: [], triangles: 0, body: null, partial: e.file !== null && data === null };
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, z: number, order: number): THREE.Mesh => {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, 0, z);
      mesh.renderOrder = order;
      mesh.receiveShadow = shadows;
      group.add(mesh);
      l.meshes.push(mesh);
      l.geos.push(geo);
      l.triangles += (geo.getIndex()?.count ?? 0) / 3;
      return mesh;
    };
    const half = size / 2;
    const tile = buildTerrainTile(field, e.x - half, e.z - half, e.x + half, e.z + half);
    if (tile) add(tile, groundMat, 0, 0, -2);
    try {
      if (data) {
        const merge = mergeChunk(data);
        if (merge.idx.length > 0) l.body = add(toGeometry(merge), facadeMat, e.x, e.z, 0);
        // the river: drawn right after the ground and ignoring depth, so the water always fills its outline exactly (the lattice would poke through at the banks)
        const pos: number[] = [];
        const idx: number[] = [];
        for (const mesh of data.meshes) {
          if (mesh.kind !== 'water') continue;
          const o = pos.length / 3;
          for (let v = 0; v < mesh.positions.length; v++) pos.push(mesh.positions[v]!);
          for (let v = 0; v < mesh.indices.length; v++) idx.push(mesh.indices[v]! + o);
        }
        if (idx.length > 0) {
          const g = new THREE.BufferGeometry();
          g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
          g.setIndex(idx);
          g.computeVertexNormals();
          const wm = add(g, water.mat, e.x, e.z, -1);
          wm.receiveShadow = false;
        }
        if (data.collision) ground.addChunk(e.key, e.x, e.z, data.collision);
      }
    } catch (err) {
      // a chunk that cannot be turned into meshes keeps its ground and the stream goes on: one bad file must not stop the frame
      console.warn('[city]', `chunk ${e.key}:`, err instanceof Error ? err.message : err);
    }
    live.set(e.key, l);
  };

  const distance = (e: Entry, fx: number, fz: number): number => Math.hypot(e.x - fx, e.z - fz);

  const stream = (fx: number, fz: number): void => {
    // take out what fell behind
    for (const key of [...live.keys()]) {
      const e = entries.get(key)!;
      if (distance(e, fx, fz) > unloadRadius) unload(key);
    }
    // start what is wanted, nearest first
    if (inflight.size < MAX_IN_FLIGHT) {
      const want: Array<{ e: Entry; d: number }> = [];
      for (const e of entries.values()) {
        // a chunk that is built but only has its ground (its file failed) is wanted again once the retry wait is over
        if (live.get(e.key)?.partial === false || inflight.has(e.key) || queued.has(e.key)) continue;
        const failed = failedAt.get(e.key);
        if (failed !== undefined && clock - failed < RETRY_AFTER) continue;
        const d = distance(e, fx, fz);
        if (d < loadRadius) want.push({ e, d });
      }
      want.sort((a, b) => a.d - b.d);
      for (const { e } of want) {
        if (inflight.size >= MAX_IN_FLIGHT) break;
        queued.add(e.key);
        void fetchChunk(e).then((data) => ready.push({ e, data }));
      }
    }
    // build what arrived, a few per frame so a burst of chunks never freezes the picture
    for (let n = 0; n < BUILDS_PER_FRAME && ready.length > 0; n++) {
      const item = ready.shift()!;
      queued.delete(item.e.key);
      if (distance(item.e, fx, fz) <= unloadRadius) build(item.e, item.data);
    }
  };

  const chunkAt = (x: number, z: number): [number, number] => [Math.floor(x / size), Math.floor(z / size)];

  const city: CityHandle = {
    ground,
    spawns: scene.spawns ?? [],
    loadedAround(x: number, z: number): boolean {
      const [cx, cz] = chunkAt(x, z);
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const e = entries.get(`${cx + dx}_${cz + dz}`);
          if (e?.file && !live.has(e.key) && !failedAt.has(e.key)) return false;
        }
      }
      return true;
    },
    async preload(x: number, z: number, radius: number): Promise<void> {
      const wanted = [...entries.values()].filter((e) => distance(e, x, z) < radius && !live.has(e.key));
      await Promise.all(
        wanted.map(async (e) => {
          const data = await fetchChunk(e);
          build(e, data);
        }),
      );
    },
    stats(): { loaded: number; inFlight: number; queued: number; triangles: number } {
      let triangles = 0;
      for (const l of live.values()) triangles += l.triangles;
      return { loaded: live.size, inFlight: inflight.size, queued: ready.length, triangles };
    },
  };

  const sx = start?.x ?? field.meta.x0 + (field.meta.nx * field.meta.step) / 2;
  const sz = start?.z ?? field.meta.z0 + (field.meta.nz * field.meta.step) / 2;
  await city.preload(sx, sz, size * 1.6);

  await addLandmarks(group, track, { landmarkModels, shadows, isWorld: true, terrain: field, keep });
  let boats: Boats | null = buildBoats(scene.boats ?? []);
  if (boats) group.add(boats.group);

  return {
    group,
    key: manifestUrl.href,
    terrain: field,
    street: null,
    ambient: null,
    city,
    update(night: number, focus: THREE.Vector3, wet = 0): void {
      clock = performance.now() / 1000;
      fm.setWet(wet);
      facadeMat.emissiveIntensity = night * 0.95;
      water.time.value = clock;
      boats?.update(clock);
      stream(focus.x, focus.z);
      for (const [key, l] of live) {
        const e = entries.get(key)!;
        const d = distance(e, focus.x, focus.z);
        const visible = d < viewRadius;
        for (const m of l.meshes) m.visible = visible;
        if (l.body) l.body.castShadow = shadows && d < SHADOW_RADIUS;
      }
    },
    dispose(): void {
      for (const key of [...live.keys()]) unload(key);
      boats?.dispose();
      boats = null;
      for (const d of disposables) d.dispose();
    },
  };
}
