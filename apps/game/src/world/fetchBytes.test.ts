import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchBytes } from './fetchBytes';

const bytes = (n: number): ArrayBuffer => new Uint8Array(n).fill(7).buffer;

/** A response whose headers came but whose body never does, unless the request is aborted. */
function stalledBody(signal: AbortSignal | null | undefined): Response {
  return {
    ok: true,
    status: 200,
    arrayBuffer: () =>
      new Promise<ArrayBuffer>((_, reject) => {
        signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      }),
  } as unknown as Response;
}

describe('reading a file with a deadline', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('returns the bytes of a file that arrives, and leaves no timer behind', async () => {
    const f = vi.fn(async () => ({ ok: true, status: 200, arrayBuffer: async () => bytes(5) }) as unknown as Response);
    const out = await fetchBytes('a.bin', 8000, f as unknown as typeof fetch);
    expect(out.byteLength).toBe(5);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('fails on an HTTP error with the status in the message', async () => {
    const f = vi.fn(async () => ({ ok: false, status: 503, arrayBuffer: async () => bytes(0) }) as unknown as Response);
    await expect(fetchBytes('b.bin', 8000, f as unknown as typeof fetch)).rejects.toThrow(/HTTP 503/);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('gives up on a request that never answers, and aborts it', async () => {
    let seen: AbortSignal | undefined;
    const f = vi.fn((_u: string, init?: RequestInit) => {
      seen = init?.signal ?? undefined;
      return new Promise<Response>(() => undefined); // a socket that hangs
    });
    const p = fetchBytes('c.bin', 8000, f as unknown as typeof fetch);
    const settled = expect(p).rejects.toThrow(/no answer in 8 s/);
    await vi.advanceTimersByTimeAsync(7999);
    expect(seen?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(2);
    await settled;
    expect(seen?.aborted).toBe(true);
  });

  it('gives up on a body that stalls after the headers came', async () => {
    const f = vi.fn(async (_u: string, init?: RequestInit) => stalledBody(init?.signal));
    const p = fetchBytes('d.bin', 5000, f as unknown as typeof fetch);
    const settled = expect(p).rejects.toThrow(/no answer in 5 s/);
    await vi.advanceTimersByTimeAsync(5001);
    await settled;
  });

  it('still gives up when the fetch ignores the abort signal altogether', async () => {
    const f = vi.fn(() => new Promise<Response>(() => undefined));
    const p = fetchBytes('e.bin', 1000, f as unknown as typeof fetch);
    const settled = expect(p).rejects.toThrow(/no answer/);
    await vi.advanceTimersByTimeAsync(1001);
    await settled;
  });

  it('does not report an unhandled rejection when the aborted request fails after the deadline', async () => {
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    const f = vi.fn(
      (_u: string, init?: RequestInit) =>
        new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))),
    );
    const p = fetchBytes('f.bin', 1000, f as unknown as typeof fetch);
    const settled = expect(p).rejects.toThrow(/no answer/);
    await vi.advanceTimersByTimeAsync(1001);
    await settled;
    vi.useRealTimers();
    await new Promise((r) => setTimeout(r, 20));
    process.off('unhandledRejection', unhandled);
    expect(unhandled).not.toHaveBeenCalled();
  });
});
