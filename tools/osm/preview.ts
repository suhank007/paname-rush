import type { TrackData } from '@paname/shared';
import type { DistrictReport } from './district';
import { Projection, round, type Pt } from './geo';
import type { OsmElement } from './overpass';
import type { Poly } from './rings';
import type { Recipe, RoutePlan } from './route';

export interface PreviewInput {
  recipe: Recipe;
  plan: RoutePlan;
  route: Pt[];
  half: number[];
  roads: OsmElement[];
  buildings: Poly[];
  areas: Poly[];
  landmarks: TrackData['landmarks'];
  report: DistrictReport;
  box: { minX: number; minZ: number; maxX: number; maxZ: number };
  leftWall: Pt[];
  rightWall: Pt[];
}

const esc = (t: string): string => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const path = (pts: Pt[], close: boolean): string => `M${pts.map((p) => `${round(p[0], 1)} ${round(p[1], 1)}`).join('L')}${close ? 'Z' : ''}`;

/** Top-down SVG of the baked district: streets, buildings, parks, water, the route and its barriers, landmarks. */
export function renderPreview(inp: PreviewInput): string {
  const proj: Projection = inp.plan.proj;
  const xs = inp.route.map((p) => p[0]);
  const zs = inp.route.map((p) => p[1]);
  const pad = 140;
  const minX = Math.min(...xs) - pad;
  const maxX = Math.max(...xs) + pad;
  const minZ = Math.min(...zs) - pad;
  const maxZ = Math.max(...zs) + pad;
  const W = maxX - minX;
  const H = maxZ - minZ;
  const inView = (pts: Pt[]): boolean => pts.some((p) => p[0] > minX && p[0] < maxX && p[1] > minZ && p[1] < maxZ);
  const out: string[] = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${round(minX)} ${round(minZ)} ${round(W)} ${round(H + 60)}" width="1600" height="${Math.round((1600 * (H + 60)) / W)}" font-family="Helvetica, Arial, sans-serif">`);
  out.push(`<rect x="${minX}" y="${minZ}" width="${W}" height="${H + 60}" fill="#eceae3"/>`);
  for (const a of inp.areas) {
    if (!inView(a.outer)) continue;
    const water = a.tags['natural'] === 'water' || a.tags['waterway'] === 'riverbank';
    out.push(`<path d="${path(a.outer, true)}" fill="${water ? '#9cc4dc' : '#bcd8a6'}"/>`);
  }
  const widths: Record<string, number> = { primary: 14, secondary: 11, tertiary: 9, residential: 7, unclassified: 7, service: 4, living_street: 5, pedestrian: 5, trunk: 14 };
  for (const r of inp.roads) {
    if (!r.geometry || !r.tags?.['highway'] || r.tags['highway'] === 'footway') continue;
    const pts = r.geometry.map((g) => proj.toLocal(g.lat, g.lon));
    if (!inView(pts)) continue;
    out.push(`<path d="${path(pts, false)}" fill="none" stroke="#c9c5b8" stroke-width="${widths[r.tags['highway']] ?? 4}" stroke-linejoin="round"/>`);
  }
  for (const b of inp.buildings) {
    if (!inView(b.outer)) continue;
    out.push(`<path d="${path(b.outer, true)}" fill="#d8cfb4" stroke="#bdb293" stroke-width="0.4"/>`);
  }
  // the playable corridor, barriers and centre line
  out.push(`<path d="${path(inp.route, true)}" fill="none" stroke="#e8423a" stroke-opacity="0.35" stroke-width="${round(Math.max(...inp.half) * 2, 1)}" stroke-linejoin="round"/>`);
  out.push(`<path d="${path(inp.leftWall, true)}" fill="none" stroke="#b02a22" stroke-width="1.2"/>`);
  out.push(`<path d="${path(inp.rightWall, true)}" fill="none" stroke="#b02a22" stroke-width="1.2"/>`);
  out.push(`<path d="${path(inp.route, true)}" fill="none" stroke="#fff" stroke-width="1.4" stroke-dasharray="6 5"/>`);
  // start/finish with an arrow along the direction of travel
  const s0 = inp.route[0]!;
  const s1 = inp.route[2] ?? inp.route[1]!;
  const ang = (Math.atan2(s1[1] - s0[1], s1[0] - s0[0]) * 180) / Math.PI;
  out.push(`<g transform="translate(${round(s0[0])} ${round(s0[1])}) rotate(${round(ang)})"><circle r="9" fill="#2fb36b" stroke="#fff" stroke-width="2"/><path d="M-4 -5L6 0L-4 5Z" fill="#fff"/></g>`);
  out.push(`<text x="${round(s0[0] + 12)}" y="${round(s0[1] - 12)}" font-size="16" font-weight="700" fill="#1a7a47">START / FINISH</text>`);
  for (const lm of inp.landmarks) {
    out.push(`<g transform="translate(${lm.pos[0]} ${lm.pos[2]}) rotate(45)"><rect x="-7" y="-7" width="14" height="14" fill="#f2c230" stroke="#6b5200" stroke-width="1.5"/></g>`);
    out.push(`<text x="${lm.pos[0] + 12}" y="${lm.pos[2] + 5}" font-size="14" font-weight="700" fill="#6b5200">${esc(lm.id)}</text>`);
  }
  const tx = minX + 14;
  out.push(`<rect x="${tx - 8}" y="${minZ + H + 4}" width="${round(W - 12)}" height="50" fill="#141a1f" opacity="0.9"/>`);
  out.push(`<text x="${tx}" y="${minZ + H + 28}" font-size="20" font-weight="700" fill="#efe6d2">${esc(inp.recipe.id)}: ${esc(inp.recipe.names.en)} / ${esc(inp.recipe.names.fr)}</text>`);
  out.push(`<text x="${tx}" y="${minZ + H + 48}" font-size="14" fill="#cfc7b2">${inp.report.lengthM} m · min radius ${inp.report.minRadiusM} m · ${inp.report.buildings.built} buildings · ${inp.report.chunks.count} chunks · ${(inp.report.chunks.totalBytes / 1e6).toFixed(2)} MB · © OpenStreetMap contributors (ODbL)</text>`);
  out.push(`<g transform="translate(${round(maxX - 160)} ${round(minZ + H - 20)})"><rect width="100" height="6" fill="#141a1f"/><text y="-6" font-size="13" fill="#141a1f">100 m</text></g>`);
  out.push('</svg>');
  return out.join('\n');
}
