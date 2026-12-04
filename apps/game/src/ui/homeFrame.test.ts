import { describe, expect, it } from 'vitest';
import { homeDistance, homeFrame } from './homeFrame';

const box = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom });

describe('home screen framing', () => {
  it('on a wide screen the free part is between the left column and the controls card', () => {
    const f = homeFrame(1366, 768, box(18, 126, 414, 520), box(1050, 366, 1350, 752), box(840, 14, 1350, 66));
    expect(f.cx).toBeCloseTo((430 + 1034) / 2 / 1366, 3);
    expect(f.fh).toBe(1);
    expect(f.fw).toBeGreaterThan(0.4);
    expect(f.fw).toBeLessThan(0.5);
  });
  it('with no controls card (touch) the free part runs to the right edge', () => {
    const f = homeFrame(844, 390, box(18, 60, 414, 270), box(0, 0, 0, 0), box(440, 14, 828, 100));
    expect(f.cx).toBeCloseTo((430 + 828) / 2 / 844, 3);
  });
  it('on a phone held upright the free part is the band between the points row and the sheet', () => {
    const f = homeFrame(390, 844, box(12, 262, 378, 590), null, box(12, 44, 378, 134));
    expect(f.cx).toBe(0.5);
    expect(f.cy).toBeCloseTo((142 + 254) / 2 / 844, 3);
    expect(f.fh).toBeCloseTo((254 - 142) / 844, 3);
  });
  it('falls back to the whole screen when nothing is measured yet', () => {
    expect(homeFrame(1366, 768, null, null, null)).toEqual({ cx: 0.5, cy: 0.5, fw: 1, fh: 1 });
    expect(homeFrame(1366, 768, box(0, 0, 0, 0), null, null)).toEqual({ cx: 0.5, cy: 0.5, fw: 1, fh: 1 });
  });
  it('stands back further when the free part is narrow or short, never closer than 6.8 m or further than 16 m', () => {
    const tan = Math.tan((55 * Math.PI) / 360);
    expect(homeDistance({ cx: 0.5, cy: 0.5, fw: 1, fh: 1 }, 1.78, tan)).toBe(6.8);
    expect(homeDistance({ cx: 0.5, cy: 0.5, fw: 0.45, fh: 1 }, 1.78, tan)).toBeGreaterThan(7.2);
    expect(homeDistance({ cx: 0.5, cy: 0.2, fw: 1, fh: 0.13 }, 0.46, tan)).toBe(16);
  });
});
