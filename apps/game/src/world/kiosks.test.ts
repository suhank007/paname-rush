import { buildTestTrack, makeProjection, makeSample, Track } from '@paname/shared';
import { describe, expect, it } from 'vitest';
import { KIOSK_GAP, placeKiosks, type PropSpot } from './kiosks';

const cl = new Track(buildTestTrack()).centerline;

/** A Metro entrance 14 m to the left or right of the centreline at arc length s. */
function entrance(s: number, lat: number): PropSpot {
  const p = cl.at(s, makeSample());
  return [p.x - lat * Math.cos(p.h), p.z + lat * Math.sin(p.h), 1, 0];
}

describe('kiosk placement', () => {
  it('stands a kiosk beside every second entrance', () => {
    const metro = [entrance(60, 14), entrance(120, -14), entrance(180, 14), entrance(240, -14), entrance(300, 14)];
    expect(placeKiosks(metro, cl)).toHaveLength(3);
  });

  it('puts it a few metres along the street, no nearer the road than the entrance, facing the road', () => {
    const proj = makeProjection();
    for (const lat of [14, -14]) {
      const e = entrance(100, lat);
      const k = placeKiosks([e], cl)[0]!;
      expect(Math.hypot(k[0] - e[0], k[1] - e[1])).toBeCloseTo(KIOSK_GAP, 6);
      cl.project(e[0], e[1], 0, proj, 10);
      const entranceDist = proj.dist;
      cl.project(k[0], k[1], 0, proj, 10);
      expect(proj.dist).toBeGreaterThan(entranceDist - 0.5); // never nearer the road
      // facing: stepping 1 m in the facing direction gets closer to the road
      const ahead = [k[0] + Math.sin(k[3]), k[1] + Math.cos(k[3])];
      cl.project(ahead[0]!, ahead[1]!, 0, proj, 10);
      const aheadDist = proj.dist;
      cl.project(k[0], k[1], 0, proj, 10);
      expect(aheadDist).toBeLessThan(proj.dist);
    }
  });

  it('is deterministic and finds nothing without entrances', () => {
    const metro = [entrance(80, 14), entrance(150, -14)];
    expect(placeKiosks(metro, cl)).toEqual(placeKiosks(metro, cl));
    expect(placeKiosks([], cl)).toEqual([]);
  });
});
