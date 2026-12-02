import { describe, expect, it } from 'vitest';
import { pointInRing, type Pt } from '../osm/geo';
import type { Poly } from '../osm/rings';
import { WorldBuilder } from '../osm/world';
import { Obstacles, scatter, type RoadLine, type WallPiece } from './scatter';

const square = (x: number, z: number, s: number): Pt[] => [[x, z], [x + s, z], [x + s, z + s], [x, z + s]];
const building = (id: number, x: number, z: number, s: number): Poly => ({ id, tags: {}, outer: square(x, z, s), holes: [] });

/** A boulevard along x at z = 0 (14 m wide) with a cross street at x = 150, a block of buildings beside it and a park. */
function city(): { buildings: Poly[]; roads: RoadLine[]; parks: Poly[]; walls: WallPiece[] } {
  const buildings = [building(1, 20, 12, 40), building(2, 80, 12, 40), building(3, 20, -52, 40)];
  const roads: RoadLine[] = [
    { id: 1, width: 14, pts: [[-100, 0], [300, 0]] },
    { id: 2, width: 8, pts: [[150, -200], [150, 200]] },
  ];
  const parks: Poly[] = [{ id: 9, tags: { leisure: 'park' }, outer: square(180, 20, 70), holes: [] }];
  // a river wall along z = 140: the land is towards -z
  const walls: WallPiece[] = Array.from({ length: 20 }, (_, i): WallPiece => ({ mid: [i * 12, 140], land: [0, -1], along: [1, 0], river: true }));
  return { buildings, roads, parks, walls };
}

function run(): ReturnType<typeof scatter> {
  const c = city();
  return scatter({
    wb: new WorldBuilder(),
    ground: () => 0,
    obstacles: new Obstacles(c.buildings, c.roads),
    roads: c.roads,
    walls: c.walls,
    parks: c.parks,
    bridges: [{ mid: [60, 100], along: [1, 0], width: 12, y: 3 }],
    inside: () => true,
  });
}

describe('world dressing', () => {
  const c = city();
  const stats = run();

  it('plants trees, lamps and stalls, and puts people about', () => {
    expect(stats.trees).toBeGreaterThan(40);
    expect(stats.lamps).toBeGreaterThan(3);
    expect(stats.stalls).toBeGreaterThan(0);
    expect(stats.treeSpots.length).toBe(stats.trees);
  });

  it('never plants a tree inside a building', () => {
    for (const [x, z] of stats.treeSpots) for (const b of c.buildings) expect(pointInRing([x, z], b.outer), `tree at ${x.toFixed(1)}, ${z.toFixed(1)}`).toBe(false);
  });

  it('never plants a tree on a carriageway (each tree stands beside its own road)', () => {
    const obstacles = new Obstacles(c.buildings, c.roads);
    for (const [x, z] of stats.treeSpots) {
      expect(obstacles.onRoad(x, z, -1, -0.4), `tree at ${x.toFixed(1)}, ${z.toFixed(1)} is on a road`).toBe(false);
    }
  });

  it('is deterministic: the same city gives the same trees', () => {
    const again = run();
    expect(again.treeSpots).toEqual(stats.treeSpots);
    expect(again.stalls).toBe(stats.stalls);
  });

  it('draws what it plants into the chunk geometry', () => {
    const wb = new WorldBuilder();
    const cc = city();
    const s = scatter({ wb, ground: () => 0, obstacles: new Obstacles(cc.buildings, cc.roads), roads: cc.roads, walls: cc.walls, parks: cc.parks, bridges: [], inside: () => true });
    const chunks = wb.finish();
    const tris = chunks.reduce((n, ch) => n + ch.data.meshes.reduce((m, mesh) => m + mesh.indices.length / 3, 0), 0);
    // a tree is 34 triangles, a lamp 30, a stall about 80, a person 30
    expect(tris).toBeGreaterThan(s.trees * 30);
  });
});
