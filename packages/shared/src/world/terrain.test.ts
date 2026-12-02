import { describe, expect, it } from 'vitest';
import { HeightField } from './terrain';

describe('HeightField', () => {
  const f = new HeightField({ x0: -10, z0: -10, step: 10, nx: 3, nz: 3, baseM: 30 }, Float32Array.from([0, 1, 2, 10, 11, 12, 20, 21, 22]));

  it('returns the node values and interpolates bilinearly between them', () => {
    expect(f.at(-10, -10)).toBe(0);
    expect(f.at(10, 10)).toBe(22);
    expect(f.at(0, 0)).toBe(11);
    expect(f.at(-5, -10)).toBeCloseTo(0.5, 6);
    expect(f.at(-10, -5)).toBeCloseTo(5, 6);
    expect(f.at(5, 5)).toBeCloseTo(16.5, 6);
  });

  it('clamps to the edge outside the grid', () => {
    expect(f.at(-500, -500)).toBe(0);
    expect(f.at(500, 500)).toBe(22);
  });

  it('survives an encode/decode round trip within the quantisation step', () => {
    const bytes = f.encode();
    const copy = HeightField.decode(f.meta, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
    for (let i = 0; i < f.heights.length; i++) expect(copy.heights[i]).toBeCloseTo(f.heights[i]!, 1);
    expect(HeightField.quantise(1.23456)).toBeCloseTo(1.25, 6);
  });

  it('rejects a mismatched array', () => {
    expect(() => new HeightField({ x0: 0, z0: 0, step: 1, nx: 3, nz: 3, baseM: 0 }, new Float32Array(4))).toThrow();
  });
});
