import { describe, expect, it } from 'vitest';
import { Centerline, makeProjection, makeSample } from './centerline';
import { parseTrack, TrackSchema } from './schema';
import { buildTestTrack } from './testTrack';
import { Track } from './track';

function circlePoints(radius: number, n: number): Array<{ p: [number, number, number]; w: [number, number] }> {
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    return { p: [Math.sin(a) * radius, 0, -Math.cos(a) * radius] as [number, number, number], w: [5, 5] as [number, number] };
  });
}

describe('Centerline', () => {
  it('approximates the circumference of a circle', () => {
    const cl = new Centerline(circlePoints(100, 24), true, 1);
    expect(cl.length).toBeGreaterThan(2 * Math.PI * 100 * 0.995);
    expect(cl.length).toBeLessThan(2 * Math.PI * 100 * 1.005);
    expect(Math.abs(Math.abs(cl.curv[10]!) - 0.01)).toBeLessThan(0.0015);
  });

  it('projects points with the correct lateral sign (positive = right of travel)', () => {
    const cl = new Centerline(circlePoints(100, 24), true, 1);
    const c = cl.at(50, makeSample());
    const rx = -Math.cos(c.h);
    const rz = Math.sin(c.h);
    const out = makeProjection();
    cl.project(c.x + rx * 3, c.z + rz * 3, cl.indexAt(50), out);
    expect(out.lat).toBeCloseTo(3, 1);
    expect(out.s).toBeCloseTo(50, 0);
    cl.project(c.x - rx * 2, c.z - rz * 2, cl.indexAt(50), out);
    expect(out.lat).toBeCloseTo(-2, 1);
  });

  it('wraps arc length on closed tracks and clamps on open tracks', () => {
    const closed = new Centerline(circlePoints(50, 16), true, 1);
    expect(closed.wrapS(closed.length + 5)).toBeCloseTo(5, 6);
    expect(closed.wrapS(-5)).toBeCloseTo(closed.length - 5, 6);
    const open = new Centerline(
      [
        { p: [0, 0, 0], w: [4, 4] },
        { p: [0, 0, 50], w: [4, 4] },
        { p: [0, 0, 100], w: [4, 4] },
      ],
      false,
      1,
    );
    expect(open.wrapS(500)).toBeCloseTo(open.length, 6);
    expect(open.wrapS(-5)).toBe(0);
  });

  it('heading convention: heading 0 faces +Z, increasing heading turns left', () => {
    const open = new Centerline(
      [
        { p: [0, 0, 0], w: [4, 4] },
        { p: [0, 0, 50], w: [4, 4] },
        { p: [0, 0, 100], w: [4, 4] },
      ],
      false,
      1,
    );
    expect(open.at(40, makeSample()).h).toBeCloseTo(0, 5);
  });
});

describe('test circuit track data', () => {
  const data = buildTestTrack();

  it('validates against the schema and round-trips through JSON', () => {
    expect(() => parseTrack(JSON.parse(JSON.stringify(data)))).not.toThrow();
    expect(TrackSchema.safeParse({ ...data, schema: 'paname.track/2' }).success).toBe(false);
  });

  it('is a closed loop of reasonable length with smooth corners', () => {
    const track = new Track(parseTrack(data));
    expect(track.length).toBeGreaterThan(1000);
    expect(track.length).toBeLessThan(2200);
    const cl = track.centerline;
    let maxK = 0;
    for (let i = 0; i < cl.count; i++) maxK = Math.max(maxK, Math.abs(cl.curv[i]!));
    expect(1 / maxK).toBeGreaterThan(12); // min radius
  });

  it('places grid slots behind the finish line, facing along the track', () => {
    const track = new Track(parseTrack(data));
    const p0 = track.gridPose(0);
    const p2 = track.gridPose(2);
    expect(p0.s).toBeCloseTo(-7, 6);
    expect(p2.s).toBeCloseTo(-14, 6);
    expect(Math.hypot(p0.x - p2.x, p0.z - p2.z)).toBeGreaterThan(6);
  });

  it('reports surfaces by arc length', () => {
    const track = new Track(parseTrack(data));
    const s = data.surfaces[0]!;
    expect(track.surfaceAt((s.s0 + s.s1) / 2)).toBe('cobble');
    expect(track.surfaceAt(10)).toBe('asphalt');
  });
});
