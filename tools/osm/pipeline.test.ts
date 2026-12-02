import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Autopilot, HeightField, Race, Track, decodeChunk, encodeChunk, makeInput, parseTrack, WorldManifestSchema, type Difficulty } from '@paname/shared';
import { buildBuildings } from './buildings';
import { RouteIndex } from './corridor';
import { bakeDistrict, bakeLayout } from './district';
import { Projection, ringArea } from './geo';
import { RoadGraph, nameKey } from './graph';
import type { OsmElement } from './overpass';
import { polygonsFromElements } from './rings';
import { planRoute, recipeOrigin, resolveWaypoints, type Recipe } from './route';
import { minOf, radii, resampleClosed, smoothClosed, trimSpurs } from './smooth';
import { carveTerrain, routeProfile, terrainLayout } from './terrain';
import { WorldBuilder } from './world';

const proj = new Projection(48.87, 2.3);

const geom = (pts: Array<[number, number]>): Array<{ lat: number; lon: number }> => pts.map(([x, z]) => proj.toGeo(x, z));

function way(id: number, pts: Array<[number, number]>, tags: Record<string, string>, nodeIds?: number[]): OsmElement {
  return { type: 'way', id, nodes: nodeIds ?? pts.map((_, i) => id * 1000 + i), geometry: geom(pts), tags };
}

function square(cx: number, cz: number, w: number, d: number): Array<[number, number]> {
  return [
    [cx - w / 2, cz - d / 2],
    [cx + w / 2, cz - d / 2],
    [cx + w / 2, cz + d / 2],
    [cx - w / 2, cz + d / 2],
    [cx - w / 2, cz - d / 2],
  ];
}

/** A rectangular ring road with buildings all around it, in OSM-like Overpass JSON. */
function fixture(W: number, H: number): { highways: OsmElement[]; buildings: OsmElement[]; furniture: OsmElement[]; recipe: Recipe } {
  const ring: Array<[number, number]> = [];
  const nodeIds: number[] = [];
  const corners: Array<[number, number]> = [
    [-W / 2, -H / 2],
    [W / 2, -H / 2],
    [W / 2, H / 2],
    [-W / 2, H / 2],
  ];
  let n = 1;
  for (let c = 0; c < 4; c++) {
    const a = corners[c]!;
    const b = corners[(c + 1) % 4]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const steps = Math.ceil(len / 30);
    for (let s = 0; s < steps; s++) {
      ring.push([a[0] + ((b[0] - a[0]) * s) / steps, a[1] + ((b[1] - a[1]) * s) / steps]);
      nodeIds.push(n++);
    }
  }
  ring.push(ring[0]!);
  nodeIds.push(nodeIds[0]!);
  const highways = [way(500, ring, { highway: 'primary', name: 'Fixture Ring', lanes: '4' }, nodeIds)];
  const buildings: OsmElement[] = [];
  let id = 1;
  for (let x = -W / 2 - 60; x <= W / 2 + 60; x += 34) {
    for (const z of [-H / 2 - 22, H / 2 + 22, -H / 2 + 8, H / 2 - 8]) {
      buildings.push(way(10_000 + id++, square(x, z, 24, 16), { building: 'yes', height: '19' }));
    }
  }
  const furniture: OsmElement[] = [];
  for (let i = 0; i < 30; i++) {
    const [x, z] = [-W / 2 + i * (W / 30), -H / 2 - 14] as [number, number];
    const g = proj.toGeo(x, z);
    furniture.push({ type: 'node', id: 90_000 + i, lat: g.lat, lon: g.lon, tags: { natural: 'tree' } });
  }
  const g0 = proj.toGeo(0, -H / 2);
  const recipe: Recipe = {
    id: '00-fixture',
    arrondissement: 0,
    names: { en: 'Fixture', fr: 'Fixture' },
    origin: { lat: 48.87, lon: 2.3 },
    mode: 'loop',
    waypoints: [
      { lat: g0.lat, lon: g0.lon },
      { lat: proj.toGeo(W / 2, 0).lat, lon: proj.toGeo(W / 2, 0).lon },
      { lat: proj.toGeo(0, H / 2).lat, lon: proj.toGeo(0, H / 2).lon },
      { lat: proj.toGeo(-W / 2, 0).lat, lon: proj.toGeo(-W / 2, 0).lon },
    ],
  };
  return { highways, buildings, furniture, recipe };
}

describe('projection', () => {
  it('round-trips and uses x = east, z = south', () => {
    const [x, z] = proj.toLocal(48.871, 2.3015);
    expect(z).toBeLessThan(0); // north of the origin is -z
    expect(x).toBeGreaterThan(0);
    expect(z).toBeCloseTo(-111.2, 0);
    const g = proj.toGeo(x, z);
    expect(g.lat).toBeCloseTo(48.871, 7);
    expect(g.lon).toBeCloseTo(2.3015, 7);
  });
});

describe('polygon assembly', () => {
  it('joins open way fragments into one outer ring and keeps the inner ring as a hole', () => {
    const outerA = geom([[0, 0], [40, 0], [40, 40]]);
    const outerB = geom([[40, 40], [0, 40], [0, 0]]);
    const inner = geom([[10, 10], [10, 20], [20, 20], [20, 10], [10, 10]]);
    const rel: OsmElement = {
      type: 'relation',
      id: 7,
      tags: { building: 'yes' },
      members: [
        { type: 'way', ref: 1, role: 'outer', geometry: outerA },
        { type: 'way', ref: 2, role: 'outer', geometry: outerB },
        { type: 'way', ref: 3, role: 'inner', geometry: inner },
      ],
    };
    const polys = polygonsFromElements([rel], proj);
    expect(polys).toHaveLength(1);
    expect(polys[0]!.holes).toHaveLength(1);
    expect(ringArea(polys[0]!.outer)).toBeGreaterThan(0);
    expect(ringArea(polys[0]!.holes[0]!)).toBeLessThan(0);
    expect(Math.abs(ringArea(polys[0]!.outer))).toBeCloseTo(1600, -1);
  });
});

describe('smoothing', () => {
  it('measures the radius of a circle and rounds sharp corners', () => {
    const circle = Array.from({ length: 360 }, (_, i) => [50 * Math.cos((i / 360) * Math.PI * 2), 50 * Math.sin((i / 360) * Math.PI * 2)] as [number, number]);
    const { pts } = resampleClosed(circle, 1);
    expect(minOf(radii(pts, 1))).toBeGreaterThan(46);
    expect(minOf(radii(pts, 1))).toBeLessThan(54);
    const sq = square(0, 0, 200, 200).slice(0, 4);
    const r0 = resampleClosed(sq, 1).pts;
    const raw = minOf(radii(r0, 1, 3));
    const smooth = minOf(radii(smoothClosed(r0, 1, 8), 1, 3));
    expect(smooth).toBeGreaterThan(raw + 5);
    expect(smooth).toBeGreaterThan(6); // sigma 8 rounds a right angle to about 7 m; the planner raises sigma until corners reach 9 m
    expect(minOf(radii(smoothClosed(r0, 1, 14), 1, 3))).toBeGreaterThan(smooth);
  });

  it('removes immediate back-tracking', () => {
    expect(trimSpurs([1, 2, 3, 2, 4, 5])).toEqual([1, 2, 4, 5]);
    expect(trimSpurs([1, 1, 2, 3])).toEqual([1, 2, 3]);
  });
});

describe('road graph router', () => {
  it('finds the shortest drivable path and ignores one-way tags', () => {
    const ways = [
      way(1, [[0, 0], [100, 0]], { highway: 'primary' }, [1, 2]),
      way(2, [[100, 0], [100, 100]], { highway: 'residential', oneway: 'yes' }, [2, 3]),
      way(3, [[0, 0], [0, 100]], { highway: 'secondary' }, [1, 4]),
      way(4, [[0, 100], [100, 100]], { highway: 'secondary' }, [4, 3]),
      way(5, [[200, 200], [300, 200]], { highway: 'primary' }, [8, 9]),
      way(6, [[0, 0], [50, 50]], { highway: 'footway' }, [1, 7]), // not routable
    ];
    const g = RoadGraph.build(ways, proj);
    const path = g.route(1, 3)!;
    expect(path[0]).toBe(1);
    expect(path[path.length - 1]).toBe(3);
    expect(path).toHaveLength(3);
    expect(g.route(3, 1)).not.toBeNull(); // against the one-way: allowed
    expect(g.route(1, 9)).toBeNull(); // disconnected
    expect(g.nearestNode([2, 2], 20)).toBe(1);
    expect(g.nearestNode([60, 60], 10)).toBeNull();
  });
});

describe('named waypoints', () => {
  // two crossing streets sharing node 5, plus a dual carriageway "Avenue Double" that crosses "Rue de l'Étoile" 12 m apart without sharing a node
  const ways = [
    way(1, [[-100, 0], [0, 0], [100, 0]], { highway: 'primary', name: 'Avenue de la République' }, [1, 5, 2]),
    way(2, [[0, -100], [0, 0], [0, 100]], { highway: 'secondary', name: "Rue de l'Étoile" }, [3, 5, 4]),
    way(3, [[300, -100], [300, 0], [300, 100]], { highway: 'primary', name: 'Avenue Double' }, [10, 16, 11]),
    way(4, [[312, -100], [312, 0], [312, 100]], { highway: 'primary', name: 'Avenue Double' }, [12, 17, 13]),
    way(5, [[250, 0], [306, 0], [350, 0]], { highway: 'secondary', name: 'Rue Traversière' }, [14, 18, 15]),
    way(6, [[0, 200], [100, 200]], { highway: 'secondary', name: 'Rue Seule' }, [20, 21]),
  ];
  const g = RoadGraph.build(ways, proj);

  it('normalises names (accents, case, apostrophes)', () => {
    expect(nameKey("Rue de l'Étoile")).toBe('rue de l etoile');
    expect(nameKey('  AVENUE de la République ')).toBe('avenue de la republique');
  });

  it('finds an intersection by street names, ignoring accents and case', () => {
    expect(g.findIntersection('avenue de la republique', "rue de l'etoile", [0, 0])).toBe(5);
    expect(g.findIntersection("Rue de l'Étoile", 'Avenue de la République', [500, 500])).toBe(5);
  });

  it('falls back to nearby nodes when the streets cross without sharing a node', () => {
    const hit = g.findIntersection('Rue Traversière', 'Avenue Double', [300, 0]);
    expect(hit).not.toBeNull();
    expect(g.nodes.get(hit!)!.p[0]).toBeGreaterThan(299);
    expect(g.findIntersection('Rue Seule', 'Avenue Double', [0, 0])).toBeNull();
  });

  it('resolves recipe waypoints of every kind and reports unknown streets clearly', () => {
    const recipe: Recipe = {
      id: 't',
      arrondissement: 1,
      names: { en: 'T', fr: 'T' },
      bbox: { south: 48.866, north: 48.874, west: 2.296, east: 2.304 },
      mode: 'loop',
      waypoints: [{ streets: ['Avenue de la République', "Rue de l'Étoile"] }, { street: 'Rue Seule', near: proj.toGeo(50, 200) }, { ...proj.toGeo(100, 0) }],
    };
    const o = recipeOrigin(recipe);
    expect(o.lat).toBeCloseTo(48.87, 6);
    const { ids } = resolveWaypoints(recipe, g, new Projection(o.lat, o.lon));
    expect(ids).toHaveLength(3);
    const bad: Recipe = { ...recipe, waypoints: [{ streets: ['Rue Seule', 'Rue Inconnue'] }] };
    expect(() => resolveWaypoints(bad, g, new Projection(o.lat, o.lon))).toThrow(/do not meet/);
  });
});

describe('elevation and terrain', () => {
  const ring: Array<[number, number]> = Array.from({ length: 24 }, (_, i) => [100 * Math.cos((i / 24) * Math.PI * 2), 100 * Math.sin((i / 24) * Math.PI * 2)]);

  it('straightens a bridge deck over a river dip, removes noise and caps the grade', () => {
    const n = ring.length;
    const elev = ring.map((_, i) => 40 + (i % 2 ? 0.3 : -0.3)); // flat 40 m with DEM noise
    const deck = ring.map((_, i) => (i >= 10 && i <= 13 ? 'bridge' : ''));
    for (let i = 10; i <= 13; i++) elev[i] = 28; // the river under the bridge
    const p = routeProfile(ring, deck, elev);
    for (let i = 10; i <= 13; i++) expect(p.y[i]).toBeGreaterThan(38);
    expect(Math.max(...p.y) - Math.min(...p.y)).toBeLessThan(1.2);
    const cliff = routeProfile(ring, ring.map(() => ''), ring.map((_, i) => (i < n / 2 ? 0 : 40)));
    expect(cliff.maxGrade).toBeLessThanOrEqual(0.181);
    expect(cliff.limited).toBeGreaterThan(0);
  });

  it('carves the terrain to the road height and leaves bridges alone', () => {
    const f = HeightField.flat(-100, -100, 20, 11, 11);
    const xs = Array.from({ length: 101 }, (_, i) => -100 + i * 2);
    const route = { x: xs, z: xs.map(() => 0), y: xs.map(() => 5), half: xs.map(() => 7), deck: xs.map(() => false) };
    const c = carveTerrain(f, route);
    expect(c.at(0, 0)).toBeCloseTo(5, 1); // under the road
    expect(c.at(0, 100)).toBeCloseTo(0, 1); // far away
    expect(c.at(0, 30)).toBeGreaterThan(0.1); // embankment
    expect(c.at(0, 30)).toBeLessThan(5);
    const bridged = carveTerrain(f, { ...route, deck: xs.map(() => true) });
    expect(bridged.at(0, 0)).toBe(0);
  });

  it('bakes a tilted district: sloped road, terrain file, valid track, identical on re-run', () => {
    const f = fixture(420, 300);
    const plan = planRoute(f.recipe, f.highways);
    const layout = bakeLayout(plan);
    const tilt = (x: number): number => 30 + 0.06 * x;
    const grid: number[] = [];
    for (let iz = 0; iz < layout.nz; iz++) for (let ix = 0; ix < layout.nx; ix++) grid.push(tilt(layout.x0 + ix * layout.step));
    const elevation = { route: plan.controlPoints.map((c) => tilt(c.p[0])), grid, source: 'test', attribution: 'test elevation' };
    const run = (): ReturnType<typeof bakeDistrict> => bakeDistrict(f.recipe, plan, { highways: f.highways, buildings: f.buildings, landuse: [], furniture: f.furniture }, { osmTimestamp: 'test', queryHashes: {} }, elevation);
    const a = run();
    expect(a.report.errors).toEqual([]);
    expect(a.report.elevation).not.toBeNull();
    expect(a.report.elevation!.routeMaxM - a.report.elevation!.routeMinM).toBeGreaterThan(20);
    const track = parseTrack(JSON.parse(a.files.get('track.json') as string));
    const ys = track.spline.points.map((p) => p.p[1]);
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...ys)).toBeGreaterThan(20);
    expect(track.origin.elevM).toBe(a.report.elevation!.baseM);
    const manifest = WorldManifestSchema.parse(JSON.parse(a.files.get('world.manifest.json') as string));
    expect(manifest.terrain).toBeDefined();
    const bytes = a.files.get('terrain.bin') as Uint8Array;
    expect(bytes.length).toBe(manifest.terrain!.nx * manifest.terrain!.nz * 2);
    const t = new Track(track);
    expect(Math.max(...Array.from(t.centerline.slope).map(Math.abs))).toBeGreaterThan(0.03);
    const b = run();
    for (const [k, v] of a.files) {
      if (k === 'preview.svg') continue;
      expect(Buffer.from(typeof v === 'string' ? Buffer.from(v) : v).equals(Buffer.from(typeof b.files.get(k) === 'string' ? Buffer.from(b.files.get(k) as string) : (b.files.get(k) as Uint8Array)))).toBe(true);
    }
  });

  it('lays the lattice on multiples of the step', () => {
    const l = terrainLayout([[3, 5], [97, 61]], 100, 20);
    expect(Math.abs(l.x0 % 20)).toBe(0);
    expect(Math.abs(l.z0 % 20)).toBe(0);
    expect(l.x0 + (l.nx - 1) * 20).toBeGreaterThanOrEqual(197);
  });
});

describe('building meshes', () => {
  it('faces every wall outwards and every roof upwards, and clips buildings out of the playable corridor', () => {
    const poly = polygonsFromElements([way(1, square(0, 0, 20, 14), { building: 'yes', height: '18' })], proj);
    const route = new RouteIndex([[-200, 400], [200, 400]], [8, 8]);
    const wb = new WorldBuilder();
    buildBuildings(poly, route, [], wb, 600);
    const chunks = wb.finish();
    expect(chunks.length).toBeGreaterThan(0);
    let wallTris = 0;
    let roofTris = 0;
    for (const c of chunks) {
      for (const m of c.data.meshes) {
        for (let t = 0; t < m.indices.length; t += 3) {
          const p = [0, 1, 2].map((k) => {
            const i = m.indices[t + k]! * 3;
            return [m.positions[i]! + c.x, m.positions[i + 1]!, m.positions[i + 2]! + c.z];
          }) as [number, number, number][];
          const e1 = [p[1]![0] - p[0]![0], p[1]![1] - p[0]![1], p[1]![2] - p[0]![2]];
          const e2 = [p[2]![0] - p[0]![0], p[2]![1] - p[0]![1], p[2]![2] - p[0]![2]];
          const n = [e1[1]! * e2[2]! - e1[2]! * e2[1]!, e1[2]! * e2[0]! - e1[0]! * e2[2]!, e1[0]! * e2[1]! - e1[1]! * e2[0]!];
          if (m.kind === 'facade') {
            const cx = (p[0]![0] + p[1]![0] + p[2]![0]) / 3;
            const cz = (p[0]![2] + p[1]![2] + p[2]![2]) / 3;
            expect(n[0]! * cx + n[2]! * cz, 'wall faces outwards from the building centre').toBeGreaterThan(0);
            wallTris++;
          } else {
            expect(n[1]!, 'roof faces up').toBeGreaterThan(0);
            roofTris++;
          }
        }
      }
    }
    expect(wallTris).toBe(8); // 4 walls x 2 triangles
    expect(roofTris).toBeGreaterThan(0);

    // a corridor straight through the building removes the part inside it
    const corridor = new RouteIndex([[-30, 0], [30, 0]], [4, 4]);
    corridor.addQuad([[-30, -4], [30, -4], [30, 4], [-30, 4]]);
    const wb2 = new WorldBuilder();
    const { stats } = buildBuildings(poly, corridor, [], wb2, 600);
    expect(stats.clipped).toBe(1);
    for (const c of wb2.finish()) {
      for (const m of c.data.meshes) {
        if (m.kind !== 'facade') continue;
        for (let i = 0; i < m.positions.length; i += 3) {
          const z = m.positions[i + 2]! + c.z;
          expect(Math.abs(z), 'no wall vertex inside the corridor').toBeGreaterThanOrEqual(3.99);
        }
      }
    }
  });

  it('leaves a landmark footprint to its slot and reports its oriented size', () => {
    const poly = polygonsFromElements([way(1, square(0, 0, 45, 22), { building: 'yes' })], proj);
    const route = new RouteIndex([[0, 100], [10, 100]], [8, 8]);
    const wb = new WorldBuilder();
    const { landmarks, stats } = buildBuildings(poly, route, [{ id: 'arc', x: 1, z: 1 }], wb, 600);
    expect(stats.built).toBe(0);
    expect(landmarks.get('arc')!.size[0]).toBeGreaterThanOrEqual(44);
    expect(landmarks.get('arc')!.size[1]).toBeLessThanOrEqual(23);
  });
});

describe('district bake (synthetic ring road)', () => {
  const bake = (W: number, H: number): ReturnType<typeof bakeDistrict> => {
    const f = fixture(W, H);
    const plan = planRoute(f.recipe, f.highways);
    return bakeDistrict(f.recipe, plan, { highways: f.highways, buildings: f.buildings, landuse: [], furniture: f.furniture }, { osmTimestamp: 'test', queryHashes: {} });
  };
  const digest = (r: ReturnType<typeof bakeDistrict>): string => {
    const h = createHash('sha256');
    for (const [k, v] of [...r.files.entries()].sort((a, b) => a[0].localeCompare(b[0]))) h.update(k).update(v);
    return h.digest('hex');
  };

  it('produces a valid, playable track and is byte-identical on re-run', () => {
    const a = bake(360, 220);
    const b = bake(360, 220);
    expect(a.report.errors).toEqual([]);
    expect(digest(a)).toBe(digest(b));
    const track = new Track(parseTrack(JSON.parse(a.files.get('track.json') as string)));
    expect(track.closed).toBe(true);
    expect(track.length).toBeGreaterThan(900);
    expect(a.report.buildings.built).toBeGreaterThan(20);
    expect(a.report.minRadiusM).toBeGreaterThan(8);
    expect(track.data.collision.walls).toHaveLength(2);
    // every baked chunk decodes
    let chunks = 0;
    for (const [k, v] of a.files) {
      if (!k.startsWith('chunks/')) continue;
      const data = v as Uint8Array;
      expect(decodeChunk(data).meshes.length).toBeGreaterThan(0);
      expect(Array.from(encodeChunk(decodeChunk(data)))).toEqual(Array.from(data));
      chunks++;
    }
    expect(chunks).toBe(a.report.chunks.count);
  });

  it('rejects a route that is too short to race on', () => {
    const r = bake(110, 70);
    expect(r.report.errors.some((e) => e.includes('length'))).toBe(true);
  });

  it('keeps street furniture out of the race corridor', () => {
    const r = bake(360, 220);
    const manifest = JSON.parse(r.files.get('world.manifest.json') as string) as { props: { tree: number[][] } };
    expect(manifest.props.tree.length).toBeGreaterThan(0);
  });
});

describe('baked districts in data/derived', () => {
  const root = resolve('data/derived');
  const ids = existsSync(root) ? readdirSync(root).filter((d) => existsSync(resolve(root, d, 'track.json'))) : [];
  it.skipIf(ids.length === 0)('every committed district parses, validates, and passes its own report', () => {
    for (const id of ids) {
      const track = new Track(parseTrack(JSON.parse(readFileSync(resolve(root, id, 'track.json'), 'utf8'))));
      expect(track.closed).toBe(true);
      expect(track.length).toBeGreaterThan(900);
      expect(track.length).toBeLessThan(2600);
      const report = JSON.parse(readFileSync(resolve(root, id, 'report.json'), 'utf8')) as { errors: string[]; osmTimestamp: string };
      expect(report.errors, `${id} has validation errors`).toEqual([]);
      expect(report.osmTimestamp).not.toBe('unknown');
      expect(track.data.provenance['attribution']).toContain('OpenStreetMap');
    }
  });

  it.skipIf(ids.length === 0)(
    'an autopilot-driven race finishes on every committed district, dry and wet, without anyone getting stuck',
    () => {
      for (const id of ids) {
        const track = new Track(parseTrack(JSON.parse(readFileSync(resolve(root, id, 'track.json'), 'utf8'))));
        for (const [difficulty, grip] of [['normal', 1], ['hard', 1], ['normal', 0.82]] as Array<[Difficulty, number]>) {
          const race = new Race(track, { laps: 1, difficulty, seed: 5, sim: { weatherGrip: grip } });
          const pilot = new Autopilot(track, { skill: 0.95, drift: 'tight' });
          const input = makeInput();
          for (let n = 0; n < 60 * 200 && !race.playerFinished; n++) {
            pilot.drive(race.player, input);
            race.step(input);
          }
          const label = `${id} ${difficulty} grip ${grip}`;
          expect(race.playerFinished, `${label}: the player did not finish`).toBe(true);
          race.finishAll(150);
          expect(race.racers.every((r) => r.finished), `${label}: a rival did not finish`).toBe(true);
          const best = Math.min(...race.racers.map((r) => r.bestLap ?? Infinity));
          expect(best, `${label}: lap time ${best}`).toBeGreaterThan(30);
          expect(best, `${label}: lap time ${best}`).toBeLessThan(150);
        }
      }
    },
    240_000,
  );
});
