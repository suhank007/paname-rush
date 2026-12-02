/**
 * Minimal PNG codec for the art tools (no dependencies): decodes 8-bit grey / grey+alpha / RGB / RGBA / palette images
 * (non-interlaced) to RGBA, and encodes RGBA or RGB. Enough for generated texture sheets; not a general-purpose library.
 */
import { deflateSync, inflateSync } from 'node:zlib';

export interface Image {
  w: number;
  h: number;
  /** RGBA, 4 bytes per pixel, row-major. */
  data: Uint8ClampedArray;
}

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const CRC_TABLE = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, body: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length, 0);
  head.write(type, 4, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])), 0);
  return Buffer.concat([head, body, crc]);
}

const paeth = (a: number, b: number, c: number): number => {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
};

export function decodePng(file: Buffer): Image {
  if (!file.subarray(0, 8).equals(SIGNATURE)) throw new Error('not a PNG file');
  let pos = 8;
  let w = 0;
  let h = 0;
  let depth = 0;
  let color = 0;
  let interlace = 0;
  let palette: Buffer | null = null;
  let trns: Buffer | null = null;
  const idat: Buffer[] = [];
  while (pos < file.length) {
    const len = file.readUInt32BE(pos);
    const type = file.toString('ascii', pos + 4, pos + 8);
    const body = file.subarray(pos + 8, pos + 8 + len);
    pos += 12 + len;
    if (type === 'IHDR') {
      w = body.readUInt32BE(0);
      h = body.readUInt32BE(4);
      depth = body[8]!;
      color = body[9]!;
      interlace = body[12]!;
    } else if (type === 'PLTE') palette = Buffer.from(body);
    else if (type === 'tRNS') trns = Buffer.from(body);
    else if (type === 'IDAT') idat.push(Buffer.from(body));
    else if (type === 'IEND') break;
  }
  if (depth !== 8) throw new Error(`unsupported PNG bit depth ${depth} (need 8)`);
  if (interlace !== 0) throw new Error('interlaced PNG is not supported');
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[color];
  if (!channels) throw new Error(`unsupported PNG colour type ${color}`);
  if (color === 3 && !palette) throw new Error('palette PNG without PLTE');
  const raw = inflateSync(Buffer.concat(idat));
  const stride = w * channels;
  if (raw.length < (stride + 1) * h) throw new Error('PNG data is truncated');
  const px = new Uint8Array(stride * h);
  for (let y = 0; y < h; y++) {
    const ft = raw[y * (stride + 1)]!;
    const src = y * (stride + 1) + 1;
    const dst = y * stride;
    for (let x = 0; x < stride; x++) {
      const v = raw[src + x]!;
      const a = x >= channels ? px[dst + x - channels]! : 0;
      const b = y > 0 ? px[dst - stride + x]! : 0;
      const c = x >= channels && y > 0 ? px[dst - stride + x - channels]! : 0;
      let out = v;
      if (ft === 1) out = v + a;
      else if (ft === 2) out = v + b;
      else if (ft === 3) out = v + ((a + b) >> 1);
      else if (ft === 4) out = v + paeth(a, b, c);
      else if (ft !== 0) throw new Error(`bad PNG filter ${ft}`);
      px[dst + x] = out & 255;
    }
  }
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    const s = i * channels;
    if (color === 0) {
      data[o] = data[o + 1] = data[o + 2] = px[s]!;
      data[o + 3] = 255;
    } else if (color === 4) {
      data[o] = data[o + 1] = data[o + 2] = px[s]!;
      data[o + 3] = px[s + 1]!;
    } else if (color === 2) {
      data[o] = px[s]!;
      data[o + 1] = px[s + 1]!;
      data[o + 2] = px[s + 2]!;
      data[o + 3] = 255;
    } else if (color === 6) {
      data[o] = px[s]!;
      data[o + 1] = px[s + 1]!;
      data[o + 2] = px[s + 2]!;
      data[o + 3] = px[s + 3]!;
    } else {
      const k = px[s]!;
      data[o] = palette![k * 3]!;
      data[o + 1] = palette![k * 3 + 1]!;
      data[o + 2] = palette![k * 3 + 2]!;
      data[o + 3] = trns && k < trns.length ? trns[k]! : 255;
    }
  }
  return { w, h, data };
}

/** Encodes RGBA as an 8-bit PNG (RGB when every pixel is opaque). Rows use the Paeth filter, which suits flat artwork. */
export function encodePng(img: Image): Buffer {
  const { w, h, data } = img;
  let opaque = true;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] !== 255) {
      opaque = false;
      break;
    }
  }
  const ch = opaque ? 3 : 4;
  const stride = w * ch;
  const rows = new Uint8Array(stride * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) for (let k = 0; k < ch; k++) rows[y * stride + x * ch + k] = data[(y * w + x) * 4 + k]!;
  }
  const raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (stride + 1)] = 4;
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? rows[y * stride + x - ch]! : 0;
      const b = y > 0 ? rows[(y - 1) * stride + x]! : 0;
      const c = x >= ch && y > 0 ? rows[(y - 1) * stride + x - ch]! : 0;
      raw[y * (stride + 1) + 1 + x] = (rows[y * stride + x]! - paeth(a, b, c)) & 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = opaque ? 2 : 6;
  return Buffer.concat([SIGNATURE, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

export function blank(w: number, h: number, rgba: [number, number, number, number] = [0, 0, 0, 255]): Image {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set(rgba, i * 4);
  return { w, h, data };
}

/** Copies a rectangle out of an image. */
export function crop(img: Image, x: number, y: number, w: number, h: number): Image {
  const out = blank(w, h);
  for (let j = 0; j < h; j++) {
    const sy = Math.min(img.h - 1, Math.max(0, y + j));
    for (let i = 0; i < w; i++) {
      const sx = Math.min(img.w - 1, Math.max(0, x + i));
      out.data.set(img.data.subarray((sy * img.w + sx) * 4, (sy * img.w + sx) * 4 + 4), (j * w + i) * 4);
    }
  }
  return out;
}

/** Area-average resize (exact box filter with fractional coverage): the right choice for shrinking line art. */
export function resizeArea(img: Image, dw: number, dh: number): Image {
  const out = blank(dw, dh);
  const sx = img.w / dw;
  const sy = img.h / dh;
  const tmp = new Float64Array(dw * img.h * 4);
  // horizontal pass
  for (let y = 0; y < img.h; y++) {
    for (let x = 0; x < dw; x++) {
      const x0 = x * sx;
      const x1 = x0 + sx;
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let wsum = 0;
      for (let i = Math.floor(x0); i < Math.min(img.w, Math.ceil(x1)); i++) {
        const wgt = Math.min(i + 1, x1) - Math.max(i, x0);
        const o = (y * img.w + i) * 4;
        const al = img.data[o + 3]! / 255;
        r += img.data[o]! * wgt * al;
        g += img.data[o + 1]! * wgt * al;
        b += img.data[o + 2]! * wgt * al;
        a += img.data[o + 3]! * wgt;
        wsum += wgt;
      }
      const t = (y * dw + x) * 4;
      tmp[t] = r / wsum;
      tmp[t + 1] = g / wsum;
      tmp[t + 2] = b / wsum;
      tmp[t + 3] = a / wsum;
    }
  }
  // vertical pass
  for (let x = 0; x < dw; x++) {
    for (let y = 0; y < dh; y++) {
      const y0 = y * sy;
      const y1 = y0 + sy;
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let wsum = 0;
      for (let j = Math.floor(y0); j < Math.min(img.h, Math.ceil(y1)); j++) {
        const wgt = Math.min(j + 1, y1) - Math.max(j, y0);
        const t = (j * dw + x) * 4;
        r += tmp[t]! * wgt;
        g += tmp[t + 1]! * wgt;
        b += tmp[t + 2]! * wgt;
        a += tmp[t + 3]! * wgt;
        wsum += wgt;
      }
      const o = (y * dw + x) * 4;
      const alpha = a / wsum;
      // the horizontal pass stored colour premultiplied by alpha; un-premultiply
      const un = alpha > 0 ? 255 / alpha : 0;
      out.data[o] = (r / wsum) * un;
      out.data[o + 1] = (g / wsum) * un;
      out.data[o + 2] = (b / wsum) * un;
      out.data[o + 3] = alpha;
    }
  }
  return out;
}

/** Pastes `src` into `dst` at (x, y). */
export function paste(dst: Image, src: Image, x: number, y: number): void {
  for (let j = 0; j < src.h; j++) {
    if (y + j < 0 || y + j >= dst.h) continue;
    for (let i = 0; i < src.w; i++) {
      if (x + i < 0 || x + i >= dst.w) continue;
      dst.data.set(src.data.subarray((j * src.w + i) * 4, (j * src.w + i) * 4 + 4), ((y + j) * dst.w + x + i) * 4);
    }
  }
}
