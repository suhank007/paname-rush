/**
 * Reads one file whole and gives up when it takes too long. A request that never answers (a connection dropped on a phone, a CDN socket that stalls)
 * would otherwise keep its place in the loader's queue for ever, and four of those stop the map from filling in at all.
 *
 * The deadline covers the headers and the body. The abort signal ends a request that listens to it; the race ends one that does not.
 */
export async function fetchBytes(url: string, timeoutMs: number, fetchFn: typeof fetch = fetch): Promise<ArrayBuffer> {
  const ctl = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const work = (async (): Promise<ArrayBuffer> => {
    const r = await fetchFn(url, { signal: ctl.signal });
    if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
    return r.arrayBuffer();
  })();
  // if the deadline wins, the aborted request fails later on its own: nobody is waiting for it any more
  work.catch(() => undefined);
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      ctl.abort();
      reject(new Error(`${url}: no answer in ${Math.round(timeoutMs / 1000)} s`));
    }, timeoutMs);
  });
  try {
    return await Promise.race([work, deadline]);
  } finally {
    clearTimeout(timer);
  }
}
