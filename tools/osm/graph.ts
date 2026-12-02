import type { OsmElement } from './overpass';
import { dist, type Projection, type Pt } from './geo';

/** Road classes the racing route may use, with a routing cost multiplier (lower = preferred) and default half-width. */
export const ROUTE_CLASSES: Record<string, { cost: number; width: number }> = {
  motorway: { cost: 1.6, width: 14 },
  motorway_link: { cost: 1.6, width: 8 },
  trunk: { cost: 1.0, width: 14 },
  trunk_link: { cost: 1.2, width: 8 },
  primary: { cost: 1.0, width: 14 },
  primary_link: { cost: 1.2, width: 8 },
  secondary: { cost: 1.0, width: 12 },
  secondary_link: { cost: 1.2, width: 8 },
  tertiary: { cost: 1.05, width: 11 },
  tertiary_link: { cost: 1.2, width: 8 },
  unclassified: { cost: 1.2, width: 9 },
  residential: { cost: 1.2, width: 9 },
  living_street: { cost: 2.5, width: 7 },
};

/** Drawn road width (metres, full width) for classes not used by the router too. */
/** Lower-case, accent-free, punctuation-free street name for matching ("Rue de l'Étoile" -> "rue de l etoile"). */
export function nameKey(name: string): string {
  return name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/** `bridge` / `tunnel` / '' from OSM tags (a building passage is not a tunnel). */
export function deckOf(tags: Record<string, string>): string {
  const b = tags['bridge'];
  if (b && b !== 'no') return 'bridge';
  const t = tags['tunnel'];
  if (t && t !== 'no' && t !== 'building_passage' && t !== 'covered') return 'tunnel';
  return '';
}

export function drawnWidth(tags: Record<string, string>): number {
  const w = parseFloat(tags['width'] ?? '');
  if (Number.isFinite(w) && w > 2) return Math.min(w, 60);
  const lanes = parseFloat(tags['lanes'] ?? '');
  const base = ROUTE_CLASSES[tags['highway'] ?? '']?.width ?? (tags['highway'] === 'service' ? 5 : tags['highway'] === 'pedestrian' ? 6 : 3);
  if (Number.isFinite(lanes) && lanes > 0) return Math.max(5, Math.min(lanes * 3.3, 60));
  return base;
}

export interface GraphNode {
  id: number;
  p: Pt;
}

export interface WayInfo {
  id: number;
  name: string;
  /** Normalised name (lower case, no accents or punctuation) used for lookups. */
  key: string;
  highway: string;
  /** Full carriageway width in metres. */
  width: number;
  /** OSM `surface` tag, if any. */
  surface: string;
  /** `bridge` / `tunnel` for decked ways (the DEM is not the road surface there), else empty. */
  deck: string;
}

interface Edge {
  to: number;
  len: number;
  cost: number;
  way: number;
}

/** Undirected drivable road graph (one-way rules are ignored: this is a game, not a navigation app). */
export class RoadGraph {
  readonly nodes = new Map<number, GraphNode>();
  readonly adj = new Map<number, Edge[]>();
  readonly ways: WayInfo[] = [];

  static build(elements: OsmElement[], proj: Projection): RoadGraph {
    const g = new RoadGraph();
    const sorted = [...elements].filter((e) => e.type === 'way').sort((a, b) => a.id - b.id);
    for (const w of sorted) {
      const hw = w.tags?.['highway'];
      if (!hw || !ROUTE_CLASSES[hw] || !w.nodes || !w.geometry || w.nodes.length !== w.geometry.length) continue;
      if (w.tags?.['area'] === 'yes') continue;
      const cls = ROUTE_CLASSES[hw]!;
      const wayIdx = g.ways.push({ id: w.id, name: w.tags?.['name'] ?? hw, key: nameKey(w.tags?.['name'] ?? ''), highway: hw, width: drawnWidth(w.tags ?? {}), surface: w.tags?.['surface'] ?? '', deck: deckOf(w.tags ?? {}) }) - 1;
      for (let i = 0; i < w.nodes.length; i++) {
        const id = w.nodes[i]!;
        if (!g.nodes.has(id)) g.nodes.set(id, { id, p: proj.toLocal(w.geometry[i]!.lat, w.geometry[i]!.lon) });
      }
      for (let i = 0; i + 1 < w.nodes.length; i++) {
        const a = w.nodes[i]!;
        const b = w.nodes[i + 1]!;
        if (a === b) continue;
        const len = dist(g.nodes.get(a)!.p, g.nodes.get(b)!.p);
        g.link(a, b, len, len * cls.cost, wayIdx);
        g.link(b, a, len, len * cls.cost, wayIdx);
      }
    }
    return g;
  }

  private link(a: number, b: number, len: number, cost: number, way: number): void {
    const list = this.adj.get(a);
    if (list) list.push({ to: b, len, cost, way });
    else this.adj.set(a, [{ to: b, len, cost, way }]);
  }

  private nodesOfStreet(key: string): number[] {
    const out: number[] = [];
    for (const [id, edges] of this.adj) {
      if (edges.some((e) => this.ways[e.way]!.key === key)) out.push(id);
    }
    return out.sort((a, b) => a - b);
  }

  /** Node where streets A and B meet (nearest to `hint`). Falls back to the closest pair of nodes within 30 m. */
  findIntersection(a: string, b: string, hint: Pt): number | null {
    const ka = nameKey(a);
    const kb = nameKey(b);
    const na = this.nodesOfStreet(ka);
    const nb = new Set(this.nodesOfStreet(kb));
    const shared = na.filter((id) => nb.has(id));
    const best = (ids: number[]): number | null => {
      let pick: number | null = null;
      let bd = Infinity;
      for (const id of ids) {
        const d = dist(this.nodes.get(id)!.p, hint);
        if (d < bd) {
          bd = d;
          pick = id;
        }
      }
      return pick;
    };
    if (shared.length) return best(shared);
    // dual carriageways: A and B may cross without sharing a node
    let pair: number | null = null;
    let pd = 30;
    for (const x of na) {
      for (const y of nb) {
        const d = dist(this.nodes.get(x)!.p, this.nodes.get(y)!.p);
        if (d < pd) {
          pd = d;
          pair = x;
        }
      }
    }
    return pair;
  }

  /** Node on a named street nearest to `hint`. */
  nearestOnStreet(name: string, hint: Pt): number | null {
    let pick: number | null = null;
    let bd = Infinity;
    for (const id of this.nodesOfStreet(nameKey(name))) {
      const d = dist(this.nodes.get(id)!.p, hint);
      if (d < bd) {
        bd = d;
        pick = id;
      }
    }
    return pick;
  }

  nearestNode(p: Pt, maxDist = 80): number | null {
    let best: number | null = null;
    let bestD = maxDist;
    for (const n of this.nodes.values()) {
      if (!this.adj.has(n.id)) continue;
      const d = dist(n.p, p);
      if (d < bestD || (d === bestD && best !== null && n.id < best)) {
        bestD = d;
        best = n.id;
      }
    }
    return best;
  }

  /** A* shortest path between two graph nodes; returns node ids including both ends, or null. */
  route(from: number, to: number, extraCost?: (a: number, b: number) => number): number[] | null {
    const goal = this.nodes.get(to)!;
    const open = new MinHeap();
    const g = new Map<number, number>([[from, 0]]);
    const prev = new Map<number, number>();
    open.push(from, dist(this.nodes.get(from)!.p, goal.p));
    const closed = new Set<number>();
    while (open.size > 0) {
      const cur = open.pop()!;
      if (cur === to) {
        const path = [to];
        let c = to;
        while (c !== from) {
          c = prev.get(c)!;
          path.push(c);
        }
        return path.reverse();
      }
      if (closed.has(cur)) continue;
      closed.add(cur);
      const gc = g.get(cur)!;
      for (const e of this.adj.get(cur) ?? []) {
        const ng = gc + e.cost + (extraCost ? extraCost(cur, e.to) : 0);
        if (ng < (g.get(e.to) ?? Infinity)) {
          g.set(e.to, ng);
          prev.set(e.to, cur);
          open.push(e.to, ng + dist(this.nodes.get(e.to)!.p, goal.p));
        }
      }
    }
    return null;
  }

  /** The way (street) connecting two adjacent nodes. */
  wayBetween(a: number, b: number): WayInfo | null {
    const e = this.adj.get(a)?.find((x) => x.to === b);
    return e ? this.ways[e.way]! : null;
  }
}

class MinHeap {
  private readonly items: Array<{ id: number; key: number }> = [];

  get size(): number {
    return this.items.length;
  }

  push(id: number, key: number): void {
    const a = this.items;
    a.push({ id, key });
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p]!.key <= a[i]!.key) break;
      [a[p], a[i]] = [a[i]!, a[p]!];
      i = p;
    }
  }

  pop(): number | undefined {
    const a = this.items;
    if (a.length === 0) return undefined;
    const top = a[0]!;
    const last = a.pop()!;
    if (a.length > 0) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && a[l]!.key < a[m]!.key) m = l;
        if (r < a.length && a[r]!.key < a[m]!.key) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i]!, a[m]!];
        i = m;
      }
    }
    return top.id;
  }
}
