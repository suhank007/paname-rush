import type { OsmElement, OsmGeomPoint, OsmTags } from './overpass';
import { pointInRing, ringArea, type Projection, type Pt } from './geo';

export interface Poly {
  id: number;
  tags: OsmTags;
  /** Positive signed area (see `ringArea`). */
  outer: Pt[];
  /** Negative signed area. */
  holes: Pt[][];
}

const key = (p: OsmGeomPoint): string => `${p.lat.toFixed(7)},${p.lon.toFixed(7)}`;

function cleanRing(pts: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const p of pts) {
    const last = out[out.length - 1];
    if (!last || Math.abs(last[0] - p[0]) > 0.01 || Math.abs(last[1] - p[1]) > 0.01) out.push(p);
  }
  if (out.length > 1) {
    const a = out[0]!;
    const b = out[out.length - 1]!;
    if (Math.abs(a[0] - b[0]) <= 0.01 && Math.abs(a[1] - b[1]) <= 0.01) out.pop();
  }
  return out;
}

/** Joins open way fragments end-to-end into closed rings. Fragments that cannot be closed are dropped. */
function assembleRings(fragments: OsmGeomPoint[][]): OsmGeomPoint[][] {
  const rings: OsmGeomPoint[][] = [];
  const pool = fragments.filter((f) => f.length >= 2).map((f) => f.slice());
  while (pool.length > 0) {
    let cur = pool.shift()!;
    let guard = 0;
    while (key(cur[0]!) !== key(cur[cur.length - 1]!) && guard++ < 10_000) {
      const end = key(cur[cur.length - 1]!);
      const idx = pool.findIndex((f) => key(f[0]!) === end || key(f[f.length - 1]!) === end);
      if (idx < 0) break;
      const next = pool.splice(idx, 1)[0]!;
      cur = key(next[0]!) === end ? cur.concat(next.slice(1)) : cur.concat(next.slice(0, -1).reverse());
    }
    if (cur.length >= 4 && key(cur[0]!) === key(cur[cur.length - 1]!)) rings.push(cur);
  }
  return rings;
}

/** Turns closed ways and multipolygon relations into polygons with holes, in local metres, sorted by OSM id. */
export function polygonsFromElements(elements: OsmElement[], proj: Projection): Poly[] {
  const out: Poly[] = [];
  const sorted = [...elements].sort((a, b) => a.id - b.id || a.type.localeCompare(b.type));
  const toLocal = (g: OsmGeomPoint[]): Pt[] => cleanRing(g.map((p) => proj.toLocal(p.lat, p.lon)));
  for (const el of sorted) {
    if (el.type === 'way' && el.geometry && el.geometry.length >= 4) {
      const first = el.geometry[0]!;
      const last = el.geometry[el.geometry.length - 1]!;
      if (key(first) !== key(last)) continue;
      const ring = toLocal(el.geometry);
      if (ring.length < 3) continue;
      if (ringArea(ring) < 0) ring.reverse();
      out.push({ id: el.id, tags: el.tags ?? {}, outer: ring, holes: [] });
    } else if (el.type === 'relation' && el.members) {
      const outerFrags: OsmGeomPoint[][] = [];
      const innerFrags: OsmGeomPoint[][] = [];
      for (const m of el.members) {
        if (m.type !== 'way' || !m.geometry) continue;
        if (m.role === 'inner') innerFrags.push(m.geometry);
        else if (m.role === 'outer' || m.role === '') outerFrags.push(m.geometry);
      }
      const outers = assembleRings(outerFrags).map(toLocal).filter((r) => r.length >= 3);
      const inners = assembleRings(innerFrags).map(toLocal).filter((r) => r.length >= 3);
      outers.forEach((o, i) => {
        if (ringArea(o) < 0) o.reverse();
        const holes = inners.filter((h) => pointInRing(h[0]!, o)).map((h) => (ringArea(h) > 0 ? h.slice().reverse() : h));
        out.push({ id: el.id * 16 + i, tags: el.tags ?? {}, outer: o, holes });
      });
    }
  }
  return out;
}
