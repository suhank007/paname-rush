import { describe, expect, it } from 'vitest';
import { PackCache } from './chunkPacks';

const bytes = (...n: number[]): ArrayBuffer => new Uint8Array(n).buffer;
const view = (b: ArrayBuffer): number[] => [...new Uint8Array(b)];

describe('PackCache', () => {
  it('hands out the bytes of a chunk from its pack', async () => {
    const cache = new PackCache(async () => bytes(0, 1, 2, 3, 4, 5, 6, 7));
    expect(view(await cache.slice('p', 2, 3))).toEqual([2, 3, 4]);
    expect(view(await cache.slice('p', 0, 2))).toEqual([0, 1]);
  });

  it('fetches a pack once, however many of its chunks are asked for, at once or later', async () => {
    const asked: string[] = [];
    const cache = new PackCache(async (url) => {
      asked.push(url);
      return bytes(1, 2, 3, 4);
    });
    await Promise.all([cache.slice('a', 0, 1), cache.slice('a', 1, 1), cache.slice('a', 2, 2)]);
    await cache.slice('a', 0, 4);
    expect(asked).toEqual(['a']);
  });

  it('does not keep a pack that failed: the next ask fetches it again', async () => {
    let n = 0;
    const cache = new PackCache(async () => {
      if (++n === 1) throw new Error('network down');
      return bytes(9, 8, 7);
    });
    await expect(cache.slice('a', 0, 1)).rejects.toThrow('network down');
    expect(view(await cache.slice('a', 1, 2))).toEqual([8, 7]);
    expect(n).toBe(2);
  });

  it('keeps only the most recently used packs', async () => {
    const asked: string[] = [];
    const cache = new PackCache(async (url) => {
      asked.push(url);
      return bytes(1, 2);
    }, 2);
    await cache.slice('a', 0, 1);
    await cache.slice('b', 0, 1);
    await cache.slice('a', 0, 1); // a is used again, so b is the oldest
    await cache.slice('c', 0, 1); // pushes b out
    await cache.slice('a', 0, 1); // still here
    await cache.slice('b', 0, 1); // fetched again
    expect(asked).toEqual(['a', 'b', 'c', 'b']);
  });

  it('refuses a chunk that is not inside its pack (a cut-short download must not become a half-read chunk)', async () => {
    const cache = new PackCache(async () => bytes(1, 2, 3));
    await expect(cache.slice('a', 2, 5)).rejects.toThrow('not in this pack');
    await expect(cache.slice('a', -1, 2)).rejects.toThrow('not in this pack');
  });

  it('gives each caller its own copy', async () => {
    const cache = new PackCache(async () => bytes(1, 2, 3, 4));
    const first = await cache.slice('a', 0, 2);
    new Uint8Array(first)[0] = 99;
    expect(view(await cache.slice('a', 0, 2))).toEqual([1, 2]);
  });
});
