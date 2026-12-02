import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FACADE_KIT as K } from '@paname/shared';
import { blank, crop, decodePng, encodePng, paste, resizeArea, type Image } from './png';
import { findCells, glowImage, inkRuns, isGlass } from './slice-facade-kit';

const solid = (w: number, h: number, rgb: [number, number, number]): Image => blank(w, h, [rgb[0], rgb[1], rgb[2], 255]);

describe('png codec', () => {
  it('round-trips an opaque image through the RGB encoding', () => {
    const img = blank(37, 23);
    for (let i = 0; i < 37 * 23; i++) img.data.set([i % 251, (i * 7) % 256, (i * 13) % 256, 255], i * 4);
    const back = decodePng(encodePng(img));
    expect([back.w, back.h]).toEqual([37, 23]);
    expect(Array.from(back.data)).toEqual(Array.from(img.data));
  });

  it('round-trips transparency through the RGBA encoding', () => {
    const img = blank(8, 8, [10, 20, 30, 128]);
    img.data.set([200, 100, 50, 255], 0);
    const back = decodePng(encodePng(img));
    expect(Array.from(back.data)).toEqual(Array.from(img.data));
  });

  it('rejects something that is not a PNG', () => {
    expect(() => decodePng(Buffer.from('not a png at all'))).toThrow('not a PNG');
  });
});

describe('resizeArea', () => {
  it('keeps a flat colour flat at any ratio', () => {
    const out = resizeArea(solid(101, 67, [200, 120, 40]), 29, 17);
    for (let i = 0; i < 29 * 17; i++) expect(Array.from(out.data.subarray(i * 4, i * 4 + 4))).toEqual([200, 120, 40, 255]);
  });

  it('averages a 2x shrink exactly', () => {
    const img = blank(4, 2);
    img.data.set([0, 0, 0, 255, 100, 100, 100, 255, 200, 200, 200, 255, 100, 100, 100, 255], 0); // row 0
    img.data.set([100, 100, 100, 255, 100, 100, 100, 255, 100, 100, 100, 255, 100, 100, 100, 255], 16); // row 1
    const out = resizeArea(img, 2, 1);
    expect(Array.from(out.data)).toEqual([75, 75, 75, 255, 125, 125, 125, 255]);
  });
});

describe('finding cells on a sheet', () => {
  it('merges ink runs split by tiny gaps and drops specks', () => {
    const profile = [0, 5, 5, 0, 5, 5, 5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 0];
    expect(inkRuns(profile, 1, 4)).toEqual([[30, 66]]);
  });

  it('finds a 2 x 2 grid of cells of slightly different sizes, row-major', () => {
    const sheet = solid(500, 400, [255, 255, 255]);
    const rects = [
      { x: 10, y: 10, w: 200, h: 150, c: [230, 220, 200] },
      { x: 270, y: 14, w: 210, h: 146, c: [200, 60, 50] },
      { x: 10, y: 220, w: 200, h: 160, c: [50, 90, 60] },
      { x: 270, y: 224, w: 210, h: 150, c: [40, 50, 120] },
    ] as const;
    for (const r of rects) paste(sheet, solid(r.w, r.h, [r.c[0], r.c[1], r.c[2]]), r.x, r.y);
    const cells = findCells(sheet, 2, 2);
    expect(cells).toEqual([
      { x0: 10, y0: 10, x1: 210, y1: 160 },
      { x0: 270, y0: 14, x1: 480, y1: 160 },
      { x0: 10, y0: 220, x1: 210, y1: 380 },
      { x0: 270, y0: 224, x1: 480, y1: 374 },
    ]);
  });

  it('refuses a sheet whose grid is not what was asked for', () => {
    const sheet = solid(300, 100, [255, 255, 255]);
    paste(sheet, solid(100, 80, [100, 100, 100]), 10, 10);
    paste(sheet, solid(100, 80, [100, 100, 100]), 180, 10);
    expect(() => findCells(sheet, 3, 1)).toThrow('expected 3 columns');
  });
});

describe('night glow', () => {
  it('recognises cool window glass but not walls, shutters in warm colours or ironwork', () => {
    expect(isGlass(110, 125, 150)).toBe(true); // blue-grey pane
    expect(isGlass(60, 75, 95)).toBe(true); // dark shop glass
    expect(isGlass(233, 223, 198)).toBe(false); // limestone
    expect(isGlass(47, 79, 62)).toBe(false); // dark green timber
    expect(isGlass(31, 32, 36)).toBe(false); // black ironwork
  });

  it('lights only the glass inside the rect, and nothing for an "off" cell', () => {
    const cell = solid(40, 40, [233, 223, 198]);
    paste(cell, solid(10, 20, [110, 125, 150]), 15, 10);
    const lit = glowImage(cell, { colour: [255, 200, 100], rect: [0, 0, 1, 1] });
    expect(Array.from(lit.data.subarray((20 * 40 + 20) * 4, (20 * 40 + 20) * 4 + 4))).toEqual([255, 200, 100, 255]);
    expect(Array.from(lit.data.subarray((2 * 40 + 2) * 4, (2 * 40 + 2) * 4 + 4))).toEqual([0, 0, 0, 255]);
    const off = glowImage(cell, { colour: [255, 200, 100], off: true });
    expect(off.data.every((v, i) => i % 4 === 3 || v === 0)).toBe(true);
  });
});

describe('the shipped facade kit atlas', () => {
  const dir = resolve(__dirname, '../../assets/generated/facade_kit');
  const have = existsSync(resolve(dir, 'facade_kit.png'));

  it.skipIf(!have)('matches the layout the shader samples (a whole multiple of the logical atlas) and the emissive atlas has the same size', () => {
    const colour = decodePng(readFileSync(resolve(dir, 'facade_kit.png')));
    const emissive = decodePng(readFileSync(resolve(dir, 'facade_kit_emissive.png')));
    expect(colour.w % K.W).toBe(0);
    expect(colour.w * K.H).toBe(colour.h * K.W);
    expect([emissive.w, emissive.h]).toEqual([colour.w, colour.h]);
  });

  it.skipIf(!have)('has a lit window in every upper-floor cell that has open glass, and none in the closed-shutter cells', () => {
    const emissive = decodePng(readFileSync(resolve(dir, 'facade_kit_emissive.png')));
    const s = emissive.w / K.W;
    const litPixels = (i: number): number => {
      const cell = crop(emissive, i * K.cellW * s, K.upperTop * s, K.cellW * s, K.cellH * s);
      let n = 0;
      for (let p = 0; p < cell.w * cell.h; p++) if (cell.data[p * 4]! > 40) n++;
      return n;
    };
    for (const i of [0, 2, 3, 5, 6, 7]) expect(litPixels(i), `cell ${i}`).toBeGreaterThan(500);
    for (const i of [1, 4]) expect(litPixels(i), `cell ${i}`).toBe(0);
  });
});
