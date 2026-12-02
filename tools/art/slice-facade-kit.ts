/**
 * Builds the facade kit atlas from the AI-generated reference sheets (docs/CITY_KIT_PROMPTS.md, jobs in docs/ASSET_LOG.md).
 *   npx tsx tools/art/slice-facade-kit.ts [--scale 2] [--debug]
 * Finds the eight shopfront cells and the eight upper-floor cells on each sheet by their white gaps, crops and resizes them
 * into the atlas layout (packages/shared/src/world/facadeKit.ts), and derives the night emissive atlas from the glass
 * pixels. Output goes to assets/generated/facade_kit/ and `npm run assets:sync` copies it into the game.
 * Deterministic: the same sheets give byte-identical output.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FACADE_KIT as K } from '@paname/shared';
import { blank, crop, decodePng, encodePng, paste, resizeArea, type Image } from './png';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const opt = (name: string, d: string): string => (args.includes(name) ? args[args.indexOf(name) + 1]! : d);
const scale = Number(opt('--scale', '2'));
const debug = args.includes('--debug');
const outDir = join(root, 'assets/generated/facade_kit');

const SHEETS = {
  shop1: 'assets/incoming/higgsfield/facades/kit_shopfronts_v1.png',
  shop2: 'assets/incoming/higgsfield/facades/kit_shopfronts_v2.png',
  upper: 'assets/incoming/higgsfield/facades/kit_upper_floors.png',
} as const;

export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Background = near-white and colourless. */
const isBackground = (d: Uint8ClampedArray, o: number): boolean => {
  const r = d[o]!;
  const g = d[o + 1]!;
  const b = d[o + 2]!;
  return Math.min(r, g, b) >= 238 && Math.max(r, g, b) - Math.min(r, g, b) <= 14;
};

/** Runs of "ink" indices in a profile, merging runs separated by gaps shorter than `minGap`. */
export function inkRuns(profile: ArrayLike<number>, threshold: number, minGap: number): Array<[number, number]> {
  const runs: Array<[number, number]> = [];
  let start = -1;
  for (let i = 0; i <= profile.length; i++) {
    const on = i < profile.length && profile[i]! > threshold;
    if (on && start < 0) start = i;
    if (!on && start >= 0) {
      const last = runs[runs.length - 1];
      if (last && start - last[1] < minGap) last[1] = i;
      else runs.push([start, i]);
      start = -1;
    }
  }
  return runs.filter(([a, b]) => b - a >= 24);
}

/** Cells of a sheet laid out as `cols` x `rows` separated by white gaps, in row-major order. Each column is split into rows on its own, so cells of slightly different height still crop cleanly. */
export function findCells(img: Image, cols: number, rows: number): Rect[] {
  const colInk = new Float64Array(img.w);
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) if (!isBackground(img.data, (y * img.w + x) * 4)) colInk[x]!++;
  const colRuns = inkRuns(colInk, img.h * 0.04, 8);
  if (colRuns.length !== cols) throw new Error(`expected ${cols} columns, found ${colRuns.length}: ${JSON.stringify(colRuns)}`);
  const perCol: Rect[][] = colRuns.map(([x0, x1]) => {
    const rowInk = new Float64Array(img.h);
    for (let y = 0; y < img.h; y++) for (let x = x0; x < x1; x++) if (!isBackground(img.data, (y * img.w + x) * 4)) rowInk[y]!++;
    const rowRuns = inkRuns(rowInk, (x1 - x0) * 0.04, 8);
    if (rowRuns.length !== rows) throw new Error(`expected ${rows} rows in column ${x0}-${x1}, found ${rowRuns.length}: ${JSON.stringify(rowRuns)}`);
    return rowRuns.map(([y0, y1]) => ({ x0, y0, x1, y1 }));
  });
  const out: Rect[] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) out.push(perCol[c]![r]!);
  return out;
}

/** Trims the anti-aliased white fringe at a cell's border. */
const inset = (r: Rect, n: number): Rect => ({ x0: r.x0 + n, y0: r.y0 + n, x1: r.x1 - n, y1: r.y1 - n });

/** Glass: a cool (blue-ish) mid-to-dark colour, as drawn on all the sheets' windows. */
export function isGlass(r: number, g: number, b: number): boolean {
  const luma = 0.3 * r + 0.59 * g + 0.11 * b;
  return b >= r + 10 && b >= g - 6 && luma >= 26 && luma <= 205;
}

interface Glow {
  /** Lit colour (sRGB). */
  colour: [number, number, number];
  /** Region of the cell (fractions x0, y0, x1, y1) where glass counts. Default: the whole cell. */
  rect?: [number, number, number, number];
  /** Regions (fractions) never lit: awnings, doors, shutters. */
  exclude?: Array<[number, number, number, number]>;
  /** Light up the whole rect (curtained windows) instead of only the glass-coloured pixels. */
  fill?: boolean;
  /** Window rectangles (fractions) lit in full whatever is behind the glass (shop goods, curtains, lamps); shaded by the picture. */
  windows?: Array<[number, number, number, number]>;
  /** Nothing lit at all (closed shutters, plain stone). */
  off?: boolean;
}

const WARM: [number, number, number] = [255, 204, 138];
const WARM_UPPER: [number, number, number] = [255, 206, 118];
const DIM: [number, number, number] = [92, 72, 44];

interface ShopSpec {
  name: string;
  sheet: 'shop1' | 'shop2';
  /** Index of the cell on that sheet (row-major, 2 columns x 4 rows). */
  cell: number;
  glow: Glow;
}

/** Atlas variant i = SHOPS[i]. The choice of take per cell is mine (see docs/CITY_KIT_PROMPTS.md "Results"). */
const SHOPS: ShopSpec[] = [
  { name: 'cafe', sheet: 'shop2', cell: 0, glow: { colour: WARM, windows: [[0.13, 0.46, 0.38, 0.85], [0.42, 0.46, 0.58, 0.85], [0.625, 0.46, 0.88, 0.85]] } },
  { name: 'bakery', sheet: 'shop1', cell: 1, glow: { colour: WARM, windows: [[0.31, 0.46, 0.89, 0.81], [0.13, 0.45, 0.24, 0.8]] } },
  { name: 'pharmacy', sheet: 'shop2', cell: 2, glow: { colour: [175, 212, 192], windows: [[0.14, 0.35, 0.375, 0.82], [0.405, 0.4, 0.6, 0.82], [0.64, 0.35, 0.865, 0.82]] } },
  { name: 'florist', sheet: 'shop2', cell: 3, glow: { colour: WARM, windows: [[0.15, 0.3, 0.41, 0.72], [0.46, 0.4, 0.55, 0.72], [0.6, 0.3, 0.86, 0.72]] } },
  { name: 'arcade', sheet: 'shop2', cell: 4, glow: { colour: DIM, rect: [0.05, 0.3, 0.95, 0.95] } },
  { name: 'residential', sheet: 'shop1', cell: 5, glow: { colour: DIM, off: true } },
  { name: 'bistro', sheet: 'shop2', cell: 6, glow: { colour: WARM, windows: [[0.16, 0.36, 0.375, 0.8], [0.42, 0.4, 0.575, 0.8], [0.63, 0.36, 0.85, 0.8]] } },
  { name: 'greengrocer', sheet: 'shop1', cell: 7, glow: { colour: WARM, windows: [[0.115, 0.52, 0.175, 0.9], [0.2, 0.52, 0.9, 0.78]] } },
];

interface UpperSpec {
  name: string;
  glow: Glow;
}

/** Sheet cells 0-3 are plain bays, 4-7 balcony bays, in the atlas order. */
const UPPER: UpperSpec[] = [
  { name: 'plain-green-shutters-open', glow: { colour: WARM_UPPER, rect: [0.34, 0.12, 0.66, 0.95] } },
  { name: 'plain-shutters-closed', glow: { colour: WARM_UPPER, off: true } },
  { name: 'plain-navy-shutters-open', glow: { colour: WARM_UPPER, rect: [0.34, 0.12, 0.66, 0.95] } },
  { name: 'plain-flower-box', glow: { colour: WARM_UPPER, rect: [0.34, 0.12, 0.66, 0.85] } },
  { name: 'balcony-shutters-closed', glow: { colour: WARM_UPPER, off: true } },
  { name: 'balcony-shutters-open', glow: { colour: WARM_UPPER, rect: [0.34, 0.12, 0.66, 0.8] } },
  { name: 'balcony-curtains', glow: { colour: WARM_UPPER, rect: [0.33, 0.17, 0.67, 0.78], fill: true } },
  { name: 'balcony-plants', glow: { colour: WARM_UPPER, rect: [0.34, 0.12, 0.66, 0.8] } },
];

/** Max then min filter with a square window: closes the small holes mullions and shop goods leave in a window. */
function close(mask: Uint8Array, w: number, h: number, rad: number): Uint8Array {
  const pass = (src: Uint8Array, dst: Uint8Array, horizontal: boolean, takeMax: boolean): void => {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let v = takeMax ? 0 : 1;
        for (let k = -rad; k <= rad; k++) {
          const xx = horizontal ? Math.min(w - 1, Math.max(0, x + k)) : x;
          const yy = horizontal ? y : Math.min(h - 1, Math.max(0, y + k));
          const s = src[yy * w + xx]!;
          v = takeMax ? Math.max(v, s) : Math.min(v, s);
        }
        dst[y * w + x] = v;
      }
    }
  };
  const a = new Uint8Array(mask.length);
  const b = new Uint8Array(mask.length);
  pass(mask, a, true, true);
  pass(a, b, false, true);
  pass(b, a, true, false);
  pass(a, b, false, false);
  return b;
}

/** Emissive image (same size as the cell): the lit colour on window glass, black elsewhere. */
export function glowImage(cell: Image, glow: Glow): Image {
  const out = blank(cell.w, cell.h, [0, 0, 0, 255]);
  if (glow.off) return out;
  const inside = (x: number, y: number, r: readonly [number, number, number, number]): boolean => x >= r[0] * cell.w && x < r[2] * cell.w && y >= r[1] * cell.h && y < r[3] * cell.h;
  const mask = new Uint8Array(cell.w * cell.h);
  const shade = new Float32Array(cell.w * cell.h).fill(1);
  const lumaAt = (o: number): number => 0.3 * cell.data[o]! + 0.59 * cell.data[o + 1]! + 0.11 * cell.data[o + 2]!;
  if (glow.windows) {
    // whole windows are lit; the picture behind (goods, curtains, lamps) only modulates the brightness
    for (let y = 0; y < cell.h; y++) {
      for (let x = 0; x < cell.w; x++) {
        if (!glow.windows.some((r) => inside(x, y, r))) continue;
        mask[y * cell.w + x] = 1;
        shade[y * cell.w + x] = 0.7 + 0.3 * Math.min(1, lumaAt((y * cell.w + x) * 4) / 170);
      }
    }
  }
  if (glow.rect) {
    for (let y = 0; y < cell.h; y++) {
      for (let x = 0; x < cell.w; x++) {
        if (!inside(x, y, glow.rect)) continue;
        if (glow.exclude?.some((r) => inside(x, y, r))) continue;
        const o = (y * cell.w + x) * 4;
        if (glow.fill || isGlass(cell.data[o]!, cell.data[o + 1]!, cell.data[o + 2]!)) mask[y * cell.w + x] = 1;
      }
    }
  }
  const closed = glow.fill || glow.windows ? mask : close(mask, cell.w, cell.h, Math.max(3, Math.round(cell.h * 0.012)));
  for (let i = 0; i < closed.length; i++) {
    if (!closed[i]) continue;
    const k = shade[i]!;
    out.data.set([glow.colour[0] * k, glow.colour[1] * k, glow.colour[2] * k, 255], i * 4);
  }
  return out;
}

const load = (rel: string): Image => decodePng(readFileSync(join(root, rel)));

function main(): void {
  const sheets = { shop1: load(SHEETS.shop1), shop2: load(SHEETS.shop2), upper: load(SHEETS.upper) };
  const cells = {
    shop1: findCells(sheets.shop1, 2, 4),
    shop2: findCells(sheets.shop2, 2, 4),
    upper: findCells(sheets.upper, 4, 2),
  };
  for (const [k, v] of Object.entries(cells)) console.log(`${k}: ${v.map((r) => `${r.x1 - r.x0}x${r.y1 - r.y0}`).join(' ')}`);

  const W = K.W * scale;
  const H = K.H * scale;
  const colour = blank(W, H, [236, 226, 203, 255]);
  const emissive = blank(W, H, [0, 0, 0, 255]);

  SHOPS.forEach((s, i) => {
    const r = inset(cells[s.sheet][s.cell]!, 4);
    const src = crop(sheets[s.sheet], r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
    const dw = K.shopW * scale;
    const dh = K.shopH * scale;
    const x = (i % 4) * dw;
    const y = Math.floor(i / 4) * dh;
    paste(colour, resizeArea(src, dw, dh), x, y);
    paste(emissive, resizeArea(glowImage(src, s.glow), dw, dh), x, y);
  });

  UPPER.forEach((u, i) => {
    const r = inset(cells.upper[i]!, 4);
    let src = crop(sheets.upper, r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
    // the sheet's cells are wider than 3.6 m x 3.2 m: keep the full height and crop the plain wall at both sides
    const want = Math.round((src.h * K.cellW) / K.cellH);
    if (src.w > want) src = crop(src, Math.floor((src.w - want) / 2), 0, want, src.h);
    const dw = K.cellW * scale;
    const dh = K.cellH * scale;
    const x = i * dw;
    const y = K.upperTop * scale;
    paste(colour, resizeArea(src, dw, dh), x, y);
    paste(emissive, resizeArea(glowImage(src, u.glow), dw, dh), x, y);
  });

  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'facade_kit.png'), encodePng(colour));
  writeFileSync(join(outDir, 'facade_kit_emissive.png'), encodePng(emissive));
  writeFileSync(
    join(outDir, 'facade_kit.json'),
    JSON.stringify({ scale, layout: K, sources: SHEETS, shops: SHOPS.map((s) => ({ name: s.name, sheet: s.sheet, cell: s.cell })), upper: UPPER.map((u) => u.name) }, null, 2),
  );
  console.log(`wrote ${outDir.replace(root + '/', '')} (${W}x${H})`);

  if (debug) {
    // colour on top, emissive below, for a quick look
    const both = blank(W, H * 2);
    paste(both, colour, 0, 0);
    paste(both, emissive, 0, H);
    writeFileSync(join(outDir, 'debug.png'), encodePng(both));
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
