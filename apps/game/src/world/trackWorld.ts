import * as THREE from 'three';
import { Rng, hashSeed, makeProjection, makeSample, type Centerline, type Sim, type Track } from '@paname/shared';
import type { Quality } from '../core/config';
import {
  asphaltTexture,
  barrierTexture,
  checkerTexture,
  cobbleTexture,
  curbTexture,
  facadeTextures,
  paverTexture,
} from './textures';
import { gateFrame } from './gate';

/** Height of the race road above the ground plane in district mode (above every baked ground layer). */
export const DISTRICT_ROAD_Y = 0.14;

export interface TrackWorld {
  group: THREE.Group;
  /** The flat ground plane; hidden when the district brings its own terrain mesh. */
  ground: THREE.Mesh;
  /** Updates animated bits (pickups, lamp glow). `night` is 0..1. */
  update(timeS: number, sim: Sim, night: number): void;
  /** Wet look for the road surface: `rain` 0..1 and the sky reflection to use. */
  setWeather(rain: number, env: THREE.Texture | null): void;
  dispose(): void;
}

type SampleFn = (halfL: number, halfR: number) => number;

/** Flat ribbon along the centreline between two lateral offsets (positive = right of travel). */
function ribbon(
  cl: Centerline,
  s0: number,
  s1: number,
  step: number,
  latA: SampleFn,
  latB: SampleFn,
  yOff: number,
  uTile: number,
  vTile: number,
): THREE.BufferGeometry {
  const n = Math.max(1, Math.ceil((s1 - s0) / step));
  const pos = new Float32Array((n + 1) * 2 * 3);
  const uv = new Float32Array((n + 1) * 2 * 2);
  const nor = new Float32Array((n + 1) * 2 * 3);
  const idx: number[] = [];
  const t = makeSample();
  for (let i = 0; i <= n; i++) {
    const s = Math.min(s0 + i * step, s1);
    cl.at(s, t);
    const rx = -Math.cos(t.h);
    const rz = Math.sin(t.h);
    const a = latA(t.halfL, t.halfR);
    const b = latB(t.halfL, t.halfR);
    const o = i * 6;
    pos[o] = t.x + rx * a;
    pos[o + 1] = t.y + yOff;
    pos[o + 2] = t.z + rz * a;
    pos[o + 3] = t.x + rx * b;
    pos[o + 4] = t.y + yOff;
    pos[o + 5] = t.z + rz * b;
    nor[o + 1] = 1;
    nor[o + 4] = 1;
    const u = i * 4;
    uv[u] = 0;
    uv[u + 1] = (s - s0) / vTile;
    uv[u + 2] = uTile;
    uv[u + 3] = (s - s0) / vTile;
    if (i < n) {
      const a0 = i * 2;
      idx.push(a0, a0 + 1, a0 + 2, a0 + 1, a0 + 3, a0 + 2);
    }
  }
  // make sure triangles face up regardless of which side is "A"
  const ax = pos[0]!;
  const az = pos[2]!;
  const bx = pos[3]!;
  const bz = pos[5]!;
  const cx = pos[6]!;
  const cz = pos[8]!;
  const ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
  if (ny < 0) {
    for (let i = 0; i < idx.length; i += 3) {
      const tmp = idx[i + 1]!;
      idx[i + 1] = idx[i + 2]!;
      idx[i + 2] = tmp;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** Vertical barrier wall (with a thin top cap) along a polyline. */
function wallGeometry(pts: ReadonlyArray<readonly [number, number]>, closed: boolean, height: number, thick: number, yAt: (x: number, z: number) => number): THREE.BufferGeometry {
  const n = pts.length;
  const segs = closed ? n : n - 1;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  let dist = 0;
  for (let i = 0; i < segs; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % n]!;
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz) || 1;
    const nx = (-dz / len) * thick;
    const nz = (dx / len) * thick;
    const base = pos.length / 3;
    // inner face, outer face and top, each as its own quad (flat shading looks right for a barrier)
    const quad = (p0: number[], p1: number[], p2: number[], p3: number[], u0: number, u1: number, v0: number, v1: number): void => {
      const b0 = pos.length / 3;
      pos.push(...p0, ...p1, ...p2, ...p3);
      uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
      idx.push(b0, b0 + 1, b0 + 2, b0, b0 + 2, b0 + 3);
    };
    const u0 = dist / 2;
    const u1 = (dist + len) / 2;
    const ya = yAt(a[0], a[1]);
    const yb = yAt(b[0], b[1]);
    quad([a[0] + nx, ya, a[1] + nz], [b[0] + nx, yb, b[1] + nz], [b[0] + nx, yb + height, b[1] + nz], [a[0] + nx, ya + height, a[1] + nz], u0, u1, 0, 1);
    quad([b[0] - nx, yb, b[1] - nz], [a[0] - nx, ya, a[1] - nz], [a[0] - nx, ya + height, a[1] - nz], [b[0] - nx, yb + height, b[1] - nz], u0, u1, 0, 1);
    quad([a[0] - nx, ya + height, a[1] - nz], [a[0] + nx, ya + height, a[1] + nz], [b[0] + nx, yb + height, b[1] + nz], [b[0] - nx, yb + height, b[1] - nz], u0, u1, 1, 1);
    void base;
    dist += len;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

interface Placed {
  x: number;
  z: number;
  r: number;
}

/** Builds merged Haussmann-style building masses beside the road. One draw call for facades, one for roofs. */
function buildBuildings(track: Track, rng: Rng): { facades: THREE.BufferGeometry; roofs: THREE.BufferGeometry } {
  const cl = track.centerline;
  const t = makeSample();
  const placed: Placed[] = [];
  const fPos: number[] = [];
  const fUv: number[] = [];
  const fCol: number[] = [];
  const fIdx: number[] = [];
  const rPos: number[] = [];
  const rCol: number[] = [];
  const rIdx: number[] = [];
  const creams = [0xece2cb, 0xe6d9bb, 0xf0e8d4, 0xdccfae, 0xe9dec4];
  const zincs = [0x6d7886, 0x5f6a78, 0x76808c];
  const SAMPLE_STRIDE = 6;

  const farFromTrack = (x: number, z: number, radius: number, s: number): boolean => {
    for (let i = 0; i < cl.count; i += SAMPLE_STRIDE) {
      const si = i * cl.step;
      const ds = Math.abs(track.deltaS(s, si));
      if (ds < 28) continue;
      const hw = Math.max(cl.halfL[i]!, cl.halfR[i]!);
      if (Math.hypot(x - cl.x[i]!, z - cl.z[i]!) < radius + hw + 9) return false;
    }
    return true;
  };

  for (let s = 6; s < cl.length; s += 15) {
    for (const side of [-1, 1] as const) {
      cl.at(s, t);
      const w = rng.range(13, 24);
      const d = rng.range(13, 19);
      const half = side > 0 ? t.halfR : t.halfL;
      const lat = side * (half + 1.2 + 7.5 + d / 2);
      const rx = -Math.cos(t.h);
      const rz = Math.sin(t.h);
      const cx = t.x + rx * lat;
      const cz = t.z + rz * lat;
      const rad = Math.hypot(w, d) / 2;
      if (!farFromTrack(cx, cz, rad, s)) continue;
      if (placed.some((p) => Math.hypot(p.x - cx, p.z - cz) < p.r + rad * 0.85)) continue;
      placed.push({ x: cx, z: cz, r: rad * 0.85 });
      const floors = rng.int(6, 9);
      const h = floors * 3.2;
      addBox(cx, cz, w, d, h, t.h, rng.pick(creams), rng.pick(zincs));
    }
  }

  function addBox(cx: number, cz: number, w: number, d: number, h: number, rot: number, cream: number, zinc: number): void {
    const cs = Math.cos(rot);
    const sn = Math.sin(rot);
    const hw = w / 2;
    const hd = d / 2;
    // local corners (x along the street, z across), counter-clockwise seen from above
    const corners: Array<[number, number]> = [
      [-hw, -hd],
      [hw, -hd],
      [hw, hd],
      [-hw, hd],
    ];
    const world = corners.map(([lx, lz]) => [cx + lx * cs + lz * sn, cz - lx * sn + lz * cs] as [number, number]);
    const color = new THREE.Color(cream);
    const tint = rng.range(0.92, 1.04);
    color.multiplyScalar(tint);
    for (let i = 0; i < 4; i++) {
      const a = world[i]!;
      const b = world[(i + 1) % 4]!;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const base = fPos.length / 3;
      fPos.push(a[0], 0, a[1], b[0], 0, b[1], b[0], h, b[1], a[0], h, a[1]);
      const uMax = Math.max(1, Math.round(len / 3.6));
      const vMax = h / 6.4;
      fUv.push(0, 0, uMax, 0, uMax, vMax, 0, vMax);
      for (let k = 0; k < 4; k++) fCol.push(color.r, color.g, color.b);
      // outward-facing winding for a counter-clockwise footprint
      fIdx.push(base, base + 2, base + 1, base, base + 3, base + 2);
    }
    // mansard roof: sloped frustum + flat cap
    const inset1 = 0.5;
    const inset2 = 3.0;
    const roofH = 3.4;
    const ring = (inset: number, y: number): Array<[number, number, number]> =>
      corners.map(([lx, lz]) => {
        const sx = Math.sign(lx) * Math.max(Math.abs(lx) - inset, 0.5);
        const sz = Math.sign(lz) * Math.max(Math.abs(lz) - inset, 0.5);
        return [cx + sx * cs + sz * sn, y, cz - sx * sn + sz * cs];
      });
    const lo = ring(inset1, h);
    const hi = ring(inset2, h + roofH);
    const zc = new THREE.Color(zinc).multiplyScalar(rng.range(0.9, 1.08));
    const rb = rPos.length / 3;
    for (const p of lo) rPos.push(...p);
    for (const p of hi) rPos.push(...p);
    for (let k = 0; k < 8; k++) rCol.push(zc.r, zc.g, zc.b);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      rIdx.push(rb + i, rb + 4 + j, rb + j, rb + i, rb + 4 + i, rb + 4 + j);
    }
    rIdx.push(rb + 4, rb + 6, rb + 5, rb + 4, rb + 7, rb + 6);
    // ledge from facade top to roof base
    for (let i = 0; i < 4; i++) {
      const a = world[i]!;
      const b = world[(i + 1) % 4]!;
      const lb = lo[i]!;
      const lc = lo[(i + 1) % 4]!;
      const base = rPos.length / 3;
      rPos.push(a[0], h, a[1], b[0], h, b[1], lc[0], h, lc[2], lb[0], h, lb[2]);
      for (let k = 0; k < 4; k++) rCol.push(zc.r * 0.8, zc.g * 0.8, zc.b * 0.8);
      rIdx.push(base, base + 2, base + 1, base, base + 3, base + 2);
    }
  }

  const facades = new THREE.BufferGeometry();
  facades.setAttribute('position', new THREE.Float32BufferAttribute(fPos, 3));
  facades.setAttribute('uv', new THREE.Float32BufferAttribute(fUv, 2));
  facades.setAttribute('color', new THREE.Float32BufferAttribute(fCol, 3));
  facades.setIndex(fIdx);
  facades.computeVertexNormals();
  const roofs = new THREE.BufferGeometry();
  roofs.setAttribute('position', new THREE.Float32BufferAttribute(rPos, 3));
  roofs.setAttribute('color', new THREE.Float32BufferAttribute(rCol, 3));
  roofs.setIndex(rIdx);
  roofs.computeVertexNormals();
  return { facades, roofs };
}

export interface TrackWorldOptions {
  /** Real-district mode: buildings, trees, lamps and sidewalks come from the baked chunks, not from the procedural filler. */
  district?: boolean;
}

export function buildTrackWorld(track: Track, quality: Quality, maxAniso: number, opts: TrackWorldOptions = {}): TrackWorld {
  const district = opts.district ?? false;
  const roadY = district ? DISTRICT_ROAD_Y : 0;
  const group = new THREE.Group();
  group.name = 'trackWorld';
  const cl = track.centerline;
  const L = cl.length;
  const aniso = Math.min(maxAniso, quality === 'high' ? 8 : 4);
  const rng = new Rng(hashSeed(track.data.id));
  const disposables: Array<{ dispose(): void }> = [];
  const keep = <T extends { dispose(): void }>(o: T): T => {
    disposables.push(o);
    return o;
  };
  const tmp = makeSample();

  // ---- ground ----
  const paver = keep(paverTexture(aniso));
  paver.repeat.set(500, 500);
  const ground = new THREE.Mesh(
    keep(new THREE.PlaneGeometry(4000, 4000)),
    keep(new THREE.MeshStandardMaterial({ map: paver, roughness: 0.95 })),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = district ? -0.08 : -0.06;
  ground.receiveShadow = true;
  group.add(ground);

  // ---- road ----
  const asphalt = keep(asphaltTexture(aniso));
  const roadMat = keep(new THREE.MeshStandardMaterial({ map: asphalt, roughness: 0.92, polygonOffset: district, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  const road = new THREE.Mesh(keep(ribbon(cl, 0, L, 2, (hl) => -hl, (_hl, hr) => hr, roadY, 1, 16)), roadMat);
  const wetMats: THREE.MeshStandardMaterial[] = [roadMat];
  road.receiveShadow = true;
  group.add(road);

  // cobbled sections drawn slightly above the asphalt
  const cobble = keep(cobbleTexture(aniso));
  for (const surf of track.data.surfaces) {
    if (surf.type !== 'cobble') continue;
    const mat = keep(new THREE.MeshStandardMaterial({ map: cobble.clone(), roughness: 1 }));
    wetMats.push(mat);
    mat.map!.repeat.set(1, 1);
    mat.map!.needsUpdate = true;
    const g = keep(ribbon(cl, surf.s0, surf.s1, 2, (hl) => -hl, (_hl, hr) => hr, roadY + 0.02, 5, 4));
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = true;
    group.add(m);
  }

  // ---- kerbs + sidewalks ----
  const curb = keep(curbTexture());
  const curbMat = keep(new THREE.MeshStandardMaterial({ map: curb, roughness: 0.8 }));
  const curbL = new THREE.Mesh(keep(ribbon(cl, 0, L, 2, (hl) => -hl - 0.8, (hl) => -hl, roadY + 0.035, 1, 2)), curbMat);
  const curbR = new THREE.Mesh(keep(ribbon(cl, 0, L, 2, (_hl, hr) => hr, (_hl, hr) => hr + 0.8, roadY + 0.035, 1, 2)), curbMat);
  group.add(curbL, curbR);

  if (!district) {
    const walkTex = keep(paverTexture(aniso));
    walkTex.repeat.set(1, 1);
    const walkMat = keep(new THREE.MeshStandardMaterial({ map: walkTex, roughness: 0.95 }));
    const swL = new THREE.Mesh(keep(ribbon(cl, 0, L, 3, (hl) => -hl - 8.5, (hl) => -hl - 0.8, 0.14, 2.6, 5)), walkMat);
    const swR = new THREE.Mesh(keep(ribbon(cl, 0, L, 3, (_hl, hr) => hr + 0.8, (_hl, hr) => hr + 8.5, 0.14, 2.6, 5)), walkMat);
    swL.receiveShadow = swR.receiveShadow = true;
    group.add(swL, swR);
  }

  // ---- barriers from collision walls ----
  const barrierTex = keep(barrierTexture());
  const barrierMat = keep(new THREE.MeshStandardMaterial({ map: barrierTex, roughness: 0.85 }));
  // barriers stand on the road: their height is the centreline's at the nearest point
  const wallProj = makeProjection();
  let wallHint = 0;
  const wallY = (x: number, z: number): number => {
    cl.project(x, z, wallHint, wallProj);
    wallHint = wallProj.index;
    return cl.y[wallProj.index]!;
  };
  for (const w of track.data.collision.walls) {
    wallHint = 0;
    const m = new THREE.Mesh(keep(wallGeometry(w.pts, w.closed, 1.0, 0.28, wallY)), barrierMat);
    m.castShadow = quality === 'high';
    m.receiveShadow = true;
    group.add(m);
  }

  let facadeMat: THREE.MeshStandardMaterial | null = null;
  let lampMat: THREE.MeshStandardMaterial | null = null;

  if (!district) {
    // ---- buildings ----
    const { facades, roofs } = buildBuildings(track, rng);
    keep(facades);
    keep(roofs);
    const fac = facadeTextures(aniso);
    keep(fac.map);
    keep(fac.emissive);
    facadeMat = keep(
      new THREE.MeshStandardMaterial({
        map: fac.map,
        emissiveMap: fac.emissive,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 0,
        vertexColors: true,
        roughness: 0.9,
      }),
    );
    const facadeMesh = new THREE.Mesh(facades, facadeMat);
    facadeMesh.castShadow = quality === 'high';
    facadeMesh.receiveShadow = quality === 'high';
    group.add(facadeMesh);
    const roofMesh = new THREE.Mesh(roofs, keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.2 })));
    roofMesh.castShadow = quality === 'high';
    group.add(roofMesh);

    // ---- trees + lamp posts (instanced) ----
    const treeSpots: Array<[number, number]> = [];
    const lampSpots: Array<[number, number, number]> = [];
    for (let s = 10; s < L; s += 17) {
      for (const side of [-1, 1] as const) {
        cl.at(s, tmp);
        const half = side > 0 ? tmp.halfR : tmp.halfL;
        const lat = side * (half + 3.4);
        treeSpots.push([tmp.x + -Math.cos(tmp.h) * lat, tmp.z + Math.sin(tmp.h) * lat]);
      }
    }
    for (let s = 24; s < L; s += 38) {
      const side = Math.floor(s / 38) % 2 === 0 ? 1 : -1;
      cl.at(s, tmp);
      const half = side > 0 ? tmp.halfR : tmp.halfL;
      const lat = side * (half + 2.4);
      lampSpots.push([tmp.x + -Math.cos(tmp.h) * lat, tmp.z + Math.sin(tmp.h) * lat, -side]);
    }
    const trunkGeo = keep(new THREE.CylinderGeometry(0.14, 0.2, 2.6, 6));
    trunkGeo.translate(0, 1.3, 0);
    const trunks = new THREE.InstancedMesh(trunkGeo, keep(new THREE.MeshStandardMaterial({ color: 0x5a4332, roughness: 1 })), treeSpots.length);
    const leafGeo = keep(new THREE.IcosahedronGeometry(1.7, 1));
    leafGeo.translate(0, 3.7, 0);
    const leaves = new THREE.InstancedMesh(leafGeo, keep(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true })), treeSpots.length);
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const sc = new THREE.Vector3();
    const col = new THREE.Color();
    treeSpots.forEach(([x, z], i) => {
      const sVal = rng.range(0.8, 1.25);
      sc.set(sVal, sVal * rng.range(0.9, 1.2), sVal);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng.range(0, 6.28));
      m4.compose(new THREE.Vector3(x, 0.14, z), q, sc);
      trunks.setMatrixAt(i, m4);
      leaves.setMatrixAt(i, m4);
      col.setHSL(rng.range(0.22, 0.3), rng.range(0.35, 0.55), rng.range(0.28, 0.4));
      leaves.setColorAt(i, col);
    });
    trunks.castShadow = leaves.castShadow = quality === 'high';
    group.add(trunks, leaves);

    const poleGeo = keep(new THREE.CylinderGeometry(0.07, 0.1, 5.2, 6));
    poleGeo.translate(0, 2.6, 0);
    const poles = new THREE.InstancedMesh(poleGeo, keep(new THREE.MeshStandardMaterial({ color: 0x1f3a2f, roughness: 0.6, metalness: 0.4 })), lampSpots.length);
    const headGeo = keep(new THREE.BoxGeometry(0.9, 0.16, 0.34));
    headGeo.translate(0, 5.3, 0);
    lampMat = keep(new THREE.MeshStandardMaterial({ color: 0xfff1c9, emissive: 0xffd98a, emissiveIntensity: 0.1, roughness: 0.4 }));
    const heads = new THREE.InstancedMesh(headGeo, lampMat, lampSpots.length);
    lampSpots.forEach(([x, z], i) => {
      m4.compose(new THREE.Vector3(x, 0.14, z), new THREE.Quaternion(), new THREE.Vector3(1, 1, 1));
      poles.setMatrixAt(i, m4);
      heads.setMatrixAt(i, m4);
    });
    group.add(poles, heads);

  }

  // ---- start / finish gate ----
  cl.at(track.data.finish.s, tmp);
  const gate = new THREE.Group();
  const span = tmp.halfL + tmp.halfR + 3; // equals gateFrame(...).span
  const pillarMat = keep(new THREE.MeshStandardMaterial({ color: 0x2f4f3e, roughness: 0.6 }));
  const pillarGeo = keep(new THREE.BoxGeometry(0.8, 7, 0.8));
  for (const sx of [-1, 1]) {
    const p = new THREE.Mesh(pillarGeo, pillarMat);
    p.position.set(sx * span * 0.5, 3.5, 0);
    p.castShadow = quality === 'high';
    gate.add(p);
  }
  const checker = keep(checkerTexture());
  checker.repeat.set(Math.max(2, Math.round(span / 3)), 1);
  const banner = new THREE.Mesh(keep(new THREE.BoxGeometry(span, 1.4, 0.4)), keep(new THREE.MeshStandardMaterial({ map: checker, roughness: 0.7 })));
  banner.position.set(0, 6.6, 0);
  gate.add(banner);
  // A painted chequered line across the road under the gate (the gate's local X axis runs across the road, Z along it).
  const lineTex = keep(checker.clone());
  lineTex.needsUpdate = true;
  lineTex.repeat.set((tmp.halfL + tmp.halfR) / 9.6, 1); // 16 squares per tile, squares of 0.6 m
  const line = new THREE.Mesh(
    keep(new THREE.PlaneGeometry(tmp.halfL + tmp.halfR, 2.4)),
    keep(new THREE.MeshStandardMaterial({ map: lineTex, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })),
  );
  line.rotation.x = -Math.PI / 2;
  line.position.set(0, 0.05, 0);
  line.receiveShadow = quality === 'high';
  gate.add(line);
  // The road runs from -halfL to +halfR across the centreline (positive = right of travel = (-cos h, sin h)), so the gate is
  // centred on the road, not on the centreline, and turned so its pillars stand either side of it.
  const gf = gateFrame(tmp.x, tmp.z, tmp.h, tmp.halfL, tmp.halfR);
  gate.position.set(gf.x, tmp.y + roadY, gf.z);
  gate.rotation.y = gf.rotY;
  group.add(gate);

  // ---- nitro pickups: three instanced meshes (canister, cap, ring) instead of three meshes per pickup ----
  const canGeo = keep(new THREE.CylinderGeometry(0.34, 0.34, 1.0, 14));
  const canMat = keep(new THREE.MeshStandardMaterial({ color: 0x19d3ff, emissive: 0x0aa3d6, emissiveIntensity: 0.9, roughness: 0.3, metalness: 0.3 }));
  const capGeo = keep(new THREE.CylinderGeometry(0.2, 0.34, 0.2, 14));
  const capMat = keep(new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.4, metalness: 0.5 }));
  const ringGeo = keep(new THREE.TorusGeometry(0.85, 0.05, 6, 24));
  const ringMat = keep(new THREE.MeshBasicMaterial({ color: 0x19d3ff, transparent: true, opacity: 0.55 }));
  const nP = track.pickups.length;
  const cans = new THREE.InstancedMesh(canGeo, canMat, Math.max(1, nP));
  const caps = new THREE.InstancedMesh(capGeo, capMat, Math.max(1, nP));
  const rings = new THREE.InstancedMesh(ringGeo, ringMat, Math.max(1, nP));
  for (const m of [cans, caps, rings]) {
    m.frustumCulled = false;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(m);
  }
  // a small rig computes each pickup's three matrices (can tilted and spinning, cap on its end, ring around it)
  const rig = new THREE.Object3D();
  const rigCan = new THREE.Object3D();
  const rigCap = new THREE.Object3D();
  const rigRing = new THREE.Object3D();
  rigCan.rotation.z = Math.PI / 2 - 0.5;
  rigCap.position.set(0, 0.6, 0);
  rigCan.add(rigCap);
  rigRing.rotation.x = Math.PI / 2;
  rig.add(rigCan, rigRing);
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);

  const pickupY = track.pickups.map((p) => cl.at(p.s, tmp).y);

  return {
    group,
    ground,
    setWeather(rain, env) {
      for (const m of wetMats) {
        m.color.setScalar(1 - 0.42 * rain);
        m.roughness = m === roadMat ? 0.92 - 0.66 * rain : 1 - 0.6 * rain;
        m.envMap = env;
        m.envMapIntensity = 1.15;
        m.needsUpdate = true;
      }
    },
    update(timeS, sim, night) {
      if (facadeMat) facadeMat.emissiveIntensity = night * 1.1;
      if (lampMat) lampMat.emissiveIntensity = 0.1 + night * 2.2;
      for (let i = 0; i < nP; i++) {
        const active = (sim.pickupCooldown[i] ?? 0) <= 0;
        if (!active) {
          cans.setMatrixAt(i, hidden);
          caps.setMatrixAt(i, hidden);
          rings.setMatrixAt(i, hidden);
          continue;
        }
        const p = track.pickups[i]!;
        rig.position.set(p.x, pickupY[i]! + roadY + 1.2 + Math.sin(timeS * 2.4 + i) * 0.18, p.z);
        rig.rotation.y = timeS * 1.8 + i;
        rig.updateMatrixWorld(true);
        cans.setMatrixAt(i, rigCan.matrixWorld);
        caps.setMatrixAt(i, rigCap.matrixWorld);
        rings.setMatrixAt(i, rigRing.matrixWorld);
      }
      cans.instanceMatrix.needsUpdate = true;
      caps.instanceMatrix.needsUpdate = true;
      rings.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}
