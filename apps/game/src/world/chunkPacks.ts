/**
 * Reads chunks out of packs. A build for a host that caps the number of files bundles the map's chunk files into a few dozen packs (a pack is
 * the chunk files of one square of the map, one after the other); the manifest then gives each chunk its pack, its offset and its length.
 *
 * A pack is fetched whole, once: the chunks of that square that are asked for while it travels wait on the same request, and the ones asked
 * for later find it here. Only the last few packs are kept, so the memory stays at a few MB however far the car goes. A pack that failed is
 * not kept, so the next try fetches it again.
 */
export class PackCache {
  private readonly packs = new Map<string, Promise<ArrayBuffer>>();

  constructor(
    private readonly load: (url: string) => Promise<ArrayBuffer>,
    /** How many packs stay in memory (a pack is up to about half a MB). */
    private readonly keep = 24,
  ) {}

  /** The `len` bytes of the pack at `url` that start at `off`. */
  async slice(url: string, off: number, len: number): Promise<ArrayBuffer> {
    const pack = await this.get(url);
    if (off < 0 || len <= 0 || off + len > pack.byteLength) throw new Error(`${url}: bytes ${off} to ${off + len} are not in this pack (${pack.byteLength} bytes)`);
    return pack.slice(off, off + len);
  }

  private get(url: string): Promise<ArrayBuffer> {
    let p = this.packs.get(url);
    if (p) {
      // the most recently used one goes to the back of the line
      this.packs.delete(url);
      this.packs.set(url, p);
      return p;
    }
    const fresh: Promise<ArrayBuffer> = this.load(url);
    p = fresh;
    this.packs.set(url, p);
    fresh.catch(() => {
      if (this.packs.get(url) === fresh) this.packs.delete(url);
    });
    while (this.packs.size > this.keep) this.packs.delete(this.packs.keys().next().value as string);
    return p;
  }
}
