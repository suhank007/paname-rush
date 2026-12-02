import { createHash } from 'node:crypto';
import {
  Centerline,
  HeightField,
  TRACK_SCHEMA_ID,
  WORLD_SCHEMA_ID,
  makeSample,
  parseTrack,
  type TrackData,
  type WorldManifest,
} from '@paname/shared';
import { buildBuildings, type BuildingStats, type LandmarkFootprint } from './buildings';
import { RouteIndex } from './corridor';
import { buildAreas, buildRoads } from './ground';
import { pointInRing, round, type Pt } from './geo';
import type { OsmElement } from './overpass';
import { extractProps } from './props';
import { polygonsFromElements } from './rings';
import { isCobble, type Recipe, type RoutePlan } from './route';
import { encodeChunks, WorldBuilder, CHUNK } from './world';
import { renderPreview } from './preview';
import { CARVE_RAMP, carveTerrain, carveWeight, routeProfile, terrainLayout, type TerrainLayout } from './terrain';

export const WALL_OFFSET = 1.2;
const CORRIDOR_MARGIN = 0.8;
const DISTRICT_RADIUS = 320;
export const GENERATOR = 'tools/build-district.ts v1';
export const ATTRIBUTION = '© OpenStreetMap contributors (ODbL), https://www.openstreetmap.org/copyright';

export interface BakeData {
  highways: OsmElement[];
  buildings: OsmElement[];
  landuse: OsmElement[];
  furniture: OsmElement[];
}

/** Ground elevation (metres above sea level) for one district: along the route and on the terrain lattice. */
export interface ElevationInput {
  /** One value per `plan.controlPoints`. */
  route: number[];
  /** One value per lattice node of `bakeLayout(plan)`, row-major. */
  grid: number[];
  source: string;
  attribution: string;
}

/** The terrain lattice a district is baked on; the CLI downloads elevations for exactly these nodes. */
export const bakeLayout = (plan: RoutePlan): TerrainLayout => terrainLayout(plan.samples, DISTRICT_RADIUS + 60);

export interface BakeMeta {
  osmTimestamp: string;
  queryHashes: Record<string, string>;
}

export interface DistrictReport {
  id: string;
  lengthM: number;
  minRadiusM: number;
  minSeparationM: number;
  maxHalfWidthM: number;
  streets: Array<{ name: string; meters: number }>;
  snappedWaypointsOffM: number[];
  buildings: BuildingStats;
  roadSegments: number;
  areas: number;
  props: Record<string, number>;
  landmarks: Array<{ id: string; fromOsm: boolean; size: number[] }>;
  chunks: { count: number; totalBytes: number; largestBytes: number };
  elevation: { source: string; baseM: number; routeMinM: number; routeMaxM: number; maxGradePct: number; gradeLimited: number; terrainMinM: number; terrainMaxM: number } | null;
  trackJsonBytes: number;
  osmTimestamp: string;
  errors: string[];
  warnings: string[];
}

export interface BakeResult {
  files: Map<string, Uint8Array | string>;
  report: DistrictReport;
}

const sha = (s: string): string => createHash('sha256').update(s).digest('hex');

function offsetLine(cl: Centerline, offset: (hl: number, hr: number) => number, step: number): Pt[] {
  const tmp = makeSample();
  const out: Pt[] = [];
  for (let s = 0; s < cl.length; s += step) {
    cl.at(s, tmp);
    const lat = offset(tmp.halfL, tmp.halfR);
    out.push([round(tmp.x - Math.cos(tmp.h) * lat), round(tmp.z + Math.sin(tmp.h) * lat)]);
  }
  return out;
}

/** Everything that happens after the raw OSM data is in memory. Pure and deterministic: same input, same bytes. */
export function bakeDistrict(recipe: Recipe, plan: RoutePlan, data: BakeData, meta: BakeMeta, elevation?: ElevationInput): BakeResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  // ---- road heights: DEM along the route, bridges straightened, smoothed, grade-capped
  let controlPoints = plan.controlPoints;
  let baseM = 0;
  let profileInfo: { maxGrade: number; limited: number; min: number; max: number } | null = null;
  const layout = bakeLayout(plan);
  const areaPolys = polygonsFromElements(data.landuse, plan.proj);
  // Bridge decks: OSM tags only some spans `bridge=yes` (the Pont Alexandre III has untagged approach ways), so a road
  // sample over a river polygon counts as a deck too, with a 12 m margin for the abutments.
  const waters = areaPolys.filter((p) => p.tags['natural'] === 'water' || p.tags['waterway'] === 'riverbank');
  const overWater = plan.samples.map(([x, z]) => waters.some((w) => pointInRing([x, z], w.outer) && !w.holes.some((h) => pointInRing([x, z], h))));
  const deckS = plan.samples.map((_, j) => {
    if (plan.deck[j] !== '') return true;
    for (let k = -12; k <= 12; k++) if (overWater[(((j + k) % overWater.length) + overWater.length) % overWater.length]) return true;
    return false;
  });
  if (elevation) {
    if (elevation.route.length !== plan.controlPoints.length) throw new Error('elevation.route does not match the control points');
    if (elevation.grid.length !== layout.nx * layout.nz) throw new Error('elevation.grid does not match the terrain lattice');
    const xz = plan.controlPoints.map((c) => [c.p[0], c.p[2]] as Pt);
    const deck = plan.controlIdx.map((j) => (deckS[j] ? 'bridge' : ''));
    const prof = routeProfile(xz, deck, elevation.route);
    baseM = Math.floor(Math.min(...elevation.grid, ...prof.y));
    controlPoints = plan.controlPoints.map((c, i) => ({ p: [c.p[0], round(prof.y[i]! - baseM, 2), c.p[2]] as const, w: c.w }));
    profileInfo = { maxGrade: prof.maxGrade, limited: prof.limited, min: Math.min(...prof.y), max: Math.max(...prof.y) };
    if (prof.maxGrade > 0.12) warnings.push(`the road climbs at up to ${(prof.maxGrade * 100).toFixed(0)} % (${prof.limited} control points were limited to 18 %)`);
  }
  const cl = new Centerline(controlPoints, true, 1);
  const L = cl.length;
  const tmp = makeSample();

  // ---- race barriers (invisible walls + visible jersey barriers), 3 m polyline spacing, both sides
  const leftWall = offsetLine(cl, (hl) => -(hl + WALL_OFFSET), 3);
  const rightWall = offsetLine(cl, (_hl, hr) => hr + WALL_OFFSET, 3);

  // ---- route index and the corridor buildings must stay out of
  const idxPts: Pt[] = [];
  const idxHalf: number[] = [];
  const quads: Pt[][] = [];
  const lat = (hl: number, hr: number): number => Math.max(hl, hr) + WALL_OFFSET + CORRIDOR_MARGIN;
  let prev: { l: Pt; r: Pt } | null = null;
  for (let s = 0; s <= L + 0.001; s += 4) {
    cl.at(Math.min(s, L), tmp);
    idxPts.push([tmp.x, tmp.z]);
    idxHalf.push(Math.max(tmp.halfL, tmp.halfR));
    const o = lat(tmp.halfL, tmp.halfR);
    const l: Pt = [tmp.x + Math.cos(tmp.h) * o, tmp.z - Math.sin(tmp.h) * o];
    const r: Pt = [tmp.x - Math.cos(tmp.h) * o, tmp.z + Math.sin(tmp.h) * o];
    if (prev) quads.push([prev.l, prev.r, r, l]);
    prev = { l, r };
  }
  const route = new RouteIndex(idxPts, idxHalf);
  quads.forEach((q) => route.addQuad(q));

  // ---- landmarks (slots with placeholder shapes until the owner's models arrive)
  const spots = (recipe.landmarks ?? []).filter((lm) => !lm.keepBuilding).map((lm) => {
    const [x, z] = plan.proj.toLocal(lm.lat, lm.lon);
    return { id: lm.id, x, z };
  });

  // ---- terrain: DEM lattice with the road's own height pulled in around it
  let field: HeightField | null = null;
  let heightAt: ((x: number, z: number) => number) | null = null;
  if (elevation) {
    const rel = Float32Array.from(elevation.grid.map((v) => v - baseM));
    const raw = new HeightField({ x0: layout.x0, z0: layout.z0, step: layout.step, nx: layout.nx, nz: layout.nz, baseM }, rel);
    const half = Array.from({ length: cl.count }, (_, i) => Math.max(cl.halfL[i]!, cl.halfR[i]!));
    const deckAt = Array.from({ length: cl.count }, (_, i) => deckS[Math.min(deckS.length - 1, Math.floor((i * deckS.length) / cl.count))] === true);
    field = carveTerrain(raw, { x: cl.x, z: cl.z, y: cl.y, half, deck: deckAt });
    // exact per-vertex ground height: the lattice, pulled to the road's own height beside the road (so layers drawn on
    // the road's own street sit flush under the race ribbon whatever the lattice resolution)
    const f = field;
    const fine: Pt[] = [];
    const fineHalf: number[] = [];
    const fineY: number[] = [];
    const fineDeck: boolean[] = [];
    for (let i = 0; i < cl.count; i += 2) {
      fine.push([cl.x[i]!, cl.z[i]!]);
      fineHalf.push(half[i]!);
      fineY.push(cl.y[i]!);
      fineDeck.push(deckAt[i]!);
    }
    const fineIdx = new RouteIndex(fine, fineHalf);
    heightAt = (x, z) => {
      const base = f.at(x, z);
      const near = fineIdx.nearest(x, z, 40);
      if (!near) return base;
      // on a deck, ground below it (a river) stays; ground above it (a tunnel's roof, a bridge approach) is cut down to it
      if (fineDeck[near.i] && base <= fineY[near.i]!) return base;
      const w = carveWeight(near.d, fineHalf[near.i]!, CARVE_RAMP);
      return w === 0 ? base : base + (fineY[near.i]! - base) * w;
    };
  }

  // ---- world geometry
  const wb = new WorldBuilder();
  wb.terrain = heightAt;
  const buildingPolys = polygonsFromElements(data.buildings, plan.proj);
  const { stats, landmarks: footprints } = buildBuildings(buildingPolys, route, spots, wb, DISTRICT_RADIUS);
  const roadSegments = buildRoads(wb, data.highways, plan.proj, route, DISTRICT_RADIUS);
  const xs = idxPts.map((p) => p[0]);
  const zs = idxPts.map((p) => p[1]);
  const box = { minX: Math.min(...xs) - DISTRICT_RADIUS, maxX: Math.max(...xs) + DISTRICT_RADIUS, minZ: Math.min(...zs) - DISTRICT_RADIUS, maxZ: Math.max(...zs) + DISTRICT_RADIUS };
  const areas = buildAreas(wb, areaPolys, box);
  const props = extractProps(data.furniture, plan.proj, route, WALL_OFFSET);
  const chunks = encodeChunks(wb.finish());

  // ---- landmark list for track.json
  const landmarkList: TrackData['landmarks'] = (recipe.landmarks ?? []).map((lm) => {
    const fp: LandmarkFootprint | undefined = lm.keepBuilding ? undefined : footprints.get(lm.id);
    let [x, z] = plan.proj.toLocal(lm.lat, lm.lon);
    if (!fp && !lm.keepBuilding) warnings.push(`landmark "${lm.id}": no OSM building contains its coordinates, using the recipe size`);
    let rotY = fp?.rotY ?? lm.rotY ?? 0;
    let size = fp ? [fp.size[0], fp.size[1], lm.size?.[2] ?? (fp.size[2] || 20)] : lm.size ?? [30, 30, 20];
    if (fp && lm.fit === 'footprint') {
      // long axis = model depth: the outline's axis fixes the rotation up to a half turn, the recipe picks the front
      x = fp.cx;
      z = fp.cz;
      const a = fp.rotY + Math.PI / 2;
      const want = lm.rotY ?? a;
      const turn = (v: number): number => Math.atan2(Math.sin(v), Math.cos(v));
      rotY = Math.abs(turn(a - want)) <= Math.abs(turn(a + Math.PI - want)) ? turn(a) : turn(a + Math.PI);
      size = [fp.size[1], fp.size[0], lm.size?.[2] ?? (fp.size[2] || 20)];
    }
    let y = heightAt ? heightAt(x, z) : 0;
    if (lm.onRoute) {
      let best = Infinity;
      for (let i = 0; i < cl.count; i++) {
        const d = Math.hypot(cl.x[i]! - x, cl.z[i]! - z);
        if (d < best) {
          best = d;
          y = cl.y[i]!;
        }
      }
    }
    return { id: lm.id, model: lm.model, pos: [round(x), round(y, 2), round(z)], rotY: round(rotY, 3), scale: 1, hero: true, size: size as [number, number, number] };
  });

  // ---- surfaces (cobbles from the OSM `surface` tag), pickups, checkpoints
  const surfaces: TrackData['surfaces'] = [];
  const k = L / plan.samples.length;
  let runStart = -1;
  for (let j = 0; j <= plan.samples.length; j++) {
    const on = j < plan.samples.length && isCobble(plan.surface[j] ?? '');
    if (on && runStart < 0) runStart = j;
    if (!on && runStart >= 0) {
      if ((j - runStart) * k >= 15) surfaces.push({ s0: round(runStart * k, 1), s1: round(j * k, 1), type: 'cobble' });
      runStart = -1;
    }
  }
  const pickups: TrackData['pickups'] = [];
  for (let i = 0; i < 6; i++) {
    const s = L * ((i + 0.5) / 6);
    cl.at(s, tmp);
    pickups.push({ kind: 'nitro', s: round(s, 1), lat: round((i % 2 ? -1 : 1) * Math.min(tmp.halfL, tmp.halfR) * 0.4, 1) });
  }

  const trackRaw = {
    schema: TRACK_SCHEMA_ID,
    id: recipe.id,
    arrondissement: recipe.arrondissement,
    name: recipe.names.en,
    names: recipe.names,
    mode: 'loop' as const,
    lengthM: round(L, 1),
    origin: { lat: plan.origin.lat, lon: plan.origin.lon, elevM: baseM },
    spline: { type: 'catmull-rom-centripetal' as const, closed: true, points: controlPoints.map((c) => ({ p: [c.p[0], c.p[1], c.p[2]] as [number, number, number], w: [c.w[0], c.w[1]] as [number, number] })) },
    surfaces,
    finish: { s: 0 },
    grid: { slots: 8, rowSpacingM: 7, lateralOffsetsM: [-2.6, 2.6] },
    checkpoints: [0.25, 0.5, 0.75].map((f) => ({ s: round(L * f, 1) })),
    pickups,
    collision: { walls: [{ pts: leftWall, closed: true }, { pts: rightWall, closed: true }], circles: [] },
    ai: { hints: [] },
    landmarks: landmarkList,
    environment: { weather: ['clear' as const], time: ['morning' as const, 'sunset' as const, 'night' as const] },
    assets: { world: 'world.manifest.json' },
    provenance: {
      generator: GENERATOR,
      attribution: ATTRIBUTION,
      osmTimestamp: meta.osmTimestamp,
      queryHashes: meta.queryHashes,
      recipeHash: sha(JSON.stringify(recipe)),
    },
  };
  const track = parseTrack(trackRaw);
  const trackJson = JSON.stringify(track);

  // ---- world manifest
  const manifest: WorldManifest = {
    schema: WORLD_SCHEMA_ID,
    chunkSize: CHUNK,
    chunks: chunks.map((c) => ({ x: c.x, z: c.z, file: `chunks/c_${c.cx}_${c.cz}.bin`, bytes: c.bytes.length })),
    props: { tree: props.tree, lamp: props.lamp, morris: props.morris, metro: props.metro, fountain: props.fountain },
    ...(field ? { terrain: { file: 'terrain.bin', x0: layout.x0, z0: layout.z0, step: layout.step, nx: layout.nx, nz: layout.nz, baseM } } : {}),
    attribution: elevation ? `${ATTRIBUTION} · ${elevation.attribution}` : ATTRIBUTION,
  };

  // ---- validation
  let minR = Infinity;
  let worst = { s: 0, margin: Infinity, r: Infinity };
  for (let i = 0; i < cl.count; i++) {
    if (Math.abs(cl.curv[i]!) < 1e-6) continue;
    const r = 1 / Math.abs(cl.curv[i]!);
    minR = Math.min(minR, r);
    const half = Math.max(cl.halfL[i]!, cl.halfR[i]!);
    const margin = r - (half + WALL_OFFSET + 1);
    if (margin < worst.margin) worst = { s: i * cl.step, margin, r };
  }
  const maxHalf = Math.max(...idxHalf);
  let minSep = Infinity;
  for (let i = 0; i < idxPts.length; i += 1) {
    for (let j = i + 1; j < idxPts.length; j += 1) {
      const ds = Math.min((j - i) * 4, L - (j - i) * 4);
      if (ds < 80) continue;
      const d = Math.hypot(idxPts[i]![0] - idxPts[j]![0], idxPts[i]![1] - idxPts[j]![1]);
      const need = idxHalf[i]! + idxHalf[j]! + 2 * WALL_OFFSET + 2;
      minSep = Math.min(minSep, d - need);
    }
  }
  if (L < 900 || L > 2600) errors.push(`length ${L.toFixed(0)} m is outside 900–2600 m`);
  else if (L < 1100 || L > 2200) warnings.push(`length ${L.toFixed(0)} m is outside the 1100–2200 m target`);
  if (worst.margin < 0) errors.push(`at s=${worst.s.toFixed(0)} m the corner radius ${worst.r.toFixed(1)} m is too tight for the corridor width: inside barriers would cross`);
  if (minR < 9) warnings.push(`minimum corner radius ${minR.toFixed(1)} m is very tight (below 9 m)`);
  if (minSep < 0) errors.push(`the route passes within ${(-minSep).toFixed(1)} m of overlapping itself (barriers would collide)`);
  let startCurv = 0;
  for (let s = -40; s <= 20; s += 2) {
    cl.at(s, tmp);
    startCurv = Math.max(startCurv, Math.abs(tmp.curv));
  }
  if (startCurv > 1 / 60) warnings.push(`the start/finish grid area is not straight (radius ${(1 / startCurv).toFixed(0)} m)`);
  if (stats.built < 100) warnings.push(`only ${stats.built} buildings were built; the district will look empty`);
  const totalBytes = chunks.reduce((a, c) => a + c.bytes.length, 0);
  const largest = chunks.reduce((a, c) => Math.max(a, c.bytes.length), 0);
  if (totalBytes > 6_000_000) errors.push(`world data is ${(totalBytes / 1e6).toFixed(1)} MB, over the 6 MB budget`);
  else if (totalBytes > 4_000_000) warnings.push(`world data is ${(totalBytes / 1e6).toFixed(1)} MB (target 3 MB, limit 6 MB)`);
  if (trackJson.length > 400_000) errors.push(`track.json is ${trackJson.length} bytes (limit 400 KB)`);

  const report: DistrictReport = {
    id: recipe.id,
    lengthM: round(L, 1),
    minRadiusM: round(minR, 1),
    minSeparationM: round(minSep, 1),
    maxHalfWidthM: round(maxHalf, 1),
    streets: plan.streets.map((s) => ({ name: s.name, meters: Math.round(s.len) })),
    snappedWaypointsOffM: plan.snapped.map((s) => Math.round(s.offM)),
    buildings: stats,
    roadSegments,
    areas,
    props: { tree: props.tree.length, lamp: props.lamp.length, morris: props.morris.length, metro: props.metro.length, fountain: props.fountain.length },
    landmarks: landmarkList.map((l) => ({ id: l.id, fromOsm: footprints.has(l.id) && !(recipe.landmarks ?? []).find((r) => r.id === l.id)?.keepBuilding, size: l.size ?? [] })),
    chunks: { count: chunks.length, totalBytes, largestBytes: largest },
    elevation:
      elevation && profileInfo && field
        ? {
            source: elevation.source,
            baseM,
            routeMinM: round(profileInfo.min, 1),
            routeMaxM: round(profileInfo.max, 1),
            maxGradePct: round(profileInfo.maxGrade * 100, 1),
            gradeLimited: profileInfo.limited,
            terrainMinM: round(Math.min(...field.heights) + baseM, 1),
            terrainMaxM: round(Math.max(...field.heights) + baseM, 1),
          }
        : null,
    trackJsonBytes: trackJson.length,
    osmTimestamp: meta.osmTimestamp,
    errors,
    warnings,
  };

  const files = new Map<string, Uint8Array | string>();
  files.set('track.json', trackJson);
  files.set('world.manifest.json', JSON.stringify(manifest));
  for (const c of chunks) files.set(`chunks/c_${c.cx}_${c.cz}.bin`, c.bytes);
  if (field) files.set('terrain.bin', field.encode());
  files.set('report.json', JSON.stringify(report, null, 2));
  files.set('preview.svg', renderPreview({ recipe, plan, route: idxPts, half: idxHalf, roads: data.highways, buildings: buildingPolys, areas: areaPolys, landmarks: landmarkList, report, box, leftWall, rightWall }));
  return { files, report };
}
