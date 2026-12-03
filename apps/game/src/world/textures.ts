import * as THREE from 'three';
import { FACADE_KIT, Rng } from '@paname/shared';

/** Procedural canvas textures, generated once at startup (no network, no asset licences to track). */

function makeCanvas(w: number, h: number): { c: HTMLCanvasElement; g: CanvasRenderingContext2D } {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (!g) throw new Error('2D canvas is not available');
  return { c, g };
}

function toTexture(c: HTMLCanvasElement, opts: { repeat?: boolean; srgb?: boolean; aniso?: number } = {}): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  if (opts.repeat !== false) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
  }
  t.colorSpace = opts.srgb === false ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  t.anisotropy = opts.aniso ?? 8;
  return t;
}

function speckle(g: CanvasRenderingContext2D, w: number, h: number, count: number, rng: Rng, alpha: number): void {
  for (let i = 0; i < count; i++) {
    const v = rng.int(0, 255);
    g.fillStyle = `rgba(${v},${v},${v},${rng.range(0.02, alpha)})`;
    const s = rng.int(1, 3);
    g.fillRect(rng.range(0, w), rng.range(0, h), s, s);
  }
}

/** Road: u across the carriageway, v along it (one tile = 16 m). */
export function asphaltTexture(aniso: number): THREE.CanvasTexture {
  const rng = new Rng(11);
  const { c, g } = makeCanvas(512, 512);
  g.fillStyle = '#3b3e43';
  g.fillRect(0, 0, 512, 512);
  speckle(g, 512, 512, 9000, rng, 0.22);
  g.fillStyle = 'rgba(0,0,0,0.08)';
  g.fillRect(140, 0, 44, 512);
  g.fillRect(328, 0, 44, 512);
  g.fillStyle = 'rgba(240,240,235,0.9)';
  g.fillRect(14, 0, 6, 512); // left edge line
  g.fillRect(492, 0, 6, 512); // right edge line
  g.fillStyle = 'rgba(245,222,120,0.9)';
  for (let y = 0; y < 512; y += 128) g.fillRect(253, y, 6, 64); // dashed centre line
  return toTexture(c, { aniso });
}

export function cobbleTexture(aniso: number): THREE.CanvasTexture {
  const rng = new Rng(23);
  const { c, g } = makeCanvas(256, 256);
  g.fillStyle = '#4a463f';
  g.fillRect(0, 0, 256, 256);
  const n = 8;
  const size = 256 / n;
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      const off = row % 2 ? size / 2 : 0;
      const v = rng.int(86, 132);
      g.fillStyle = `rgb(${v + 8},${v + 2},${v - 6})`;
      const x = col * size + off + 1.5;
      const y = row * size + 1.5;
      g.beginPath();
      g.roundRect(x, y, size - 3, size - 3, 5);
      g.fill();
    }
  }
  return toTexture(c, { aniso });
}

/**
 * The ground of the city: old Paris setts. One tile is 8 m (`terrain.ts` TILE); the stones are about 22 cm, laid in staggered courses, each with its own
 * tone, a pale edge catching the light on its top left, a dark joint, and slow patches of grime and moss between them. Wet weather darkens it
 * through the road shader, and the stones keep their relief because they are painted, not flat.
 */
export function paverTexture(aniso: number, size = 512): THREE.CanvasTexture {
  const rng = new Rng(31);
  const { c, g } = makeCanvas(size, size);
  g.fillStyle = '#4b4842';
  g.fillRect(0, 0, size, size);
  const rows = Math.round(size / 15);
  const rowH = size / rows;
  const tones = [[150, 146, 136], [138, 134, 126], [160, 152, 138], [128, 126, 122], [146, 138, 124], [118, 120, 118]];
  for (let r = 0; r < rows; r++) {
    const cols = Math.round(size / (rowH * 1.25));
    const w = size / cols;
    const off = (r % 2) * (w / 2) + rng.range(-1, 1);
    for (let k = -1; k < cols; k++) {
      const t = tones[rng.int(0, tones.length)]!;
      const j = rng.range(-9, 9);
      const x = k * w + off + 0.9;
      const y = r * rowH + 0.9;
      const sw = w - 1.8 - rng.range(0, 1.2);
      const sh = rowH - 1.8 - rng.range(0, 1);
      g.fillStyle = `rgb(${t[0]! + j},${t[1]! + j},${t[2]! + j})`;
      g.beginPath();
      g.roundRect(x, y, sw, sh, Math.min(sw, sh) * 0.32);
      g.fill();
      // a stone is a little domed: lighter on its top left, darker on its bottom right
      const grad = g.createLinearGradient(x, y, x + sw, y + sh);
      grad.addColorStop(0, 'rgba(255,250,235,0.16)');
      grad.addColorStop(0.5, 'rgba(255,250,235,0)');
      grad.addColorStop(1, 'rgba(20,18,14,0.2)');
      g.fillStyle = grad;
      g.beginPath();
      g.roundRect(x, y, sw, sh, Math.min(sw, sh) * 0.32);
      g.fill();
    }
  }
  speckle(g, size, size, Math.round(size * size * 0.018), rng, 0.16);
  // grime and moss gathering in the joints, in large soft blotches (drawn twice, shifted by a whole tile, so the tile still repeats)
  for (let i = 0; i < 26; i++) {
    const bx = rng.range(0, size);
    const by = rng.range(0, size);
    const rad = rng.range(size * 0.05, size * 0.16);
    const moss = rng.next() < 0.3;
    for (const [dx, dy] of [[0, 0], [size, 0], [0, size], [size, size], [-size, 0], [0, -size]] as const) {
      const gr = g.createRadialGradient(bx + dx, by + dy, 0, bx + dx, by + dy, rad);
      gr.addColorStop(0, moss ? 'rgba(70,86,48,0.2)' : 'rgba(30,28,24,0.2)');
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr;
      g.fillRect(bx + dx - rad, by + dy - rad, rad * 2, rad * 2);
    }
  }
  return toTexture(c, { aniso });
}

/** Alternating red/white kerb paint. u across, v along (one tile = 2 m). */
export function curbTexture(): THREE.CanvasTexture {
  const { c, g } = makeCanvas(16, 64);
  g.fillStyle = '#d6372f';
  g.fillRect(0, 0, 16, 32);
  g.fillStyle = '#f1efe8';
  g.fillRect(0, 32, 16, 32);
  return toTexture(c, { aniso: 4 });
}

/** Jersey-barrier stripes along the wall. */
export function barrierTexture(): THREE.CanvasTexture {
  const { c, g } = makeCanvas(128, 32);
  g.fillStyle = '#e9e6dc';
  g.fillRect(0, 0, 128, 32);
  g.fillStyle = '#cf3a2f';
  for (let x = -32; x < 160; x += 32) {
    g.beginPath();
    g.moveTo(x, 32);
    g.lineTo(x + 16, 32);
    g.lineTo(x + 32, 0);
    g.lineTo(x + 16, 0);
    g.closePath();
    g.fill();
  }
  g.fillStyle = 'rgba(0,0,0,0.12)';
  g.fillRect(0, 26, 128, 6);
  return toTexture(c, { aniso: 4 });
}

/**
 * Haussmann-style facade tile: one bay wide (3.6 m), two floors tall (6.4 m).
 * Returns the colour map and a matching emissive map (lit windows for night).
 */
export function facadeTextures(aniso: number): { map: THREE.CanvasTexture; emissive: THREE.CanvasTexture } {
  const rng = new Rng(47);
  const W = 144;
  const H = 256;
  const col = makeCanvas(W, H);
  const em = makeCanvas(W, H);
  const g = col.g;
  g.fillStyle = '#ece2cb';
  g.fillRect(0, 0, W, H);
  speckle(g, W, H, 1400, rng, 0.1);
  em.g.fillStyle = '#000';
  em.g.fillRect(0, 0, W, H);

  const floorH = H / 2;
  for (let f = 0; f < 2; f++) {
    const y0 = f * floorH;
    // cornice line at the top of each floor
    g.fillStyle = '#d9cdb1';
    g.fillRect(0, y0, W, 5);
    g.fillStyle = 'rgba(0,0,0,0.10)';
    g.fillRect(0, y0 + 5, W, 3);
    // window: 1.2 m wide, 2.3 m tall
    const wx = 48;
    const ww = 48;
    const wy = y0 + 22;
    const wh = 92;
    g.fillStyle = '#cbbf9f';
    g.fillRect(wx - 5, wy - 5, ww + 10, wh + 10); // frame
    const grad = g.createLinearGradient(0, wy, 0, wy + wh);
    grad.addColorStop(0, '#53657a');
    grad.addColorStop(1, '#2d3846');
    g.fillStyle = grad;
    g.fillRect(wx, wy, ww, wh);
    g.fillStyle = '#d9cfb6'; // mullions
    g.fillRect(wx + ww / 2 - 1.5, wy, 3, wh);
    g.fillRect(wx, wy + wh * 0.38, ww, 3);
    // lit window for the emissive map
    const lit = rng.next() < 0.55;
    if (lit) {
      em.g.fillStyle = rng.next() < 0.5 ? '#ffd27a' : '#ffe9b0';
      em.g.fillRect(wx + 2, wy + 2, ww / 2 - 4, wh - 4);
      if (rng.next() < 0.6) em.g.fillRect(wx + ww / 2 + 2, wy + 2, ww / 2 - 4, wh - 4);
    }
    if (f === 1) {
      // continuous wrought-iron balcony rail
      g.fillStyle = '#23272b';
      g.fillRect(0, wy + wh - 18, W, 3);
      g.fillRect(0, wy + wh + 14, W, 4);
      for (let x = 4; x < W; x += 9) g.fillRect(x, wy + wh - 15, 2, 29);
    }
  }
  return { map: toTexture(col.c, { aniso }), emissive: toTexture(em.c, { aniso }) };
}


/** Facade kit atlas layout (logical pixels, 40 px per metre; the real image may be a whole multiple of it). */
export const KIT = FACADE_KIT;

/** The facade kit atlas images built from the generated reference sheets (tools/art/slice-facade-kit.ts, served from public/textures/). */
export interface FacadeKitImages {
  map: ImageBitmap;
  emissive: ImageBitmap;
}

let kitImages: Promise<FacadeKitImages | null> | null = null;

/** Loads the kit atlas once. Resolves to null (and warns) when the files are missing, so the code-drawn atlas below takes over. */
export function loadFacadeKitImages(): Promise<FacadeKitImages | null> {
  kitImages ??= (async () => {
    try {
      const get = async (name: string): Promise<ImageBitmap> => {
        const res = await fetch(new URL(`textures/${name}`, document.baseURI).href);
        if (!res.ok) throw new Error(`textures/${name}: HTTP ${res.status}`);
        return createImageBitmap(await res.blob());
      };
      const [map, emissive] = await Promise.all([get('facade_kit.webp'), get('facade_kit_emissive.webp'), loadSignFont()]);
      if (map.width % KIT.W !== 0 || map.height * KIT.W !== map.width * KIT.H) throw new Error(`facade_kit.webp is ${map.width}x${map.height}, not a multiple of ${KIT.W}x${KIT.H}`);
      return { map, emissive };
    } catch (e) {
      console.warn('facade kit images not available, using the code-drawn atlas:', e);
      return null;
    }
  })();
  return kitImages;
}

/** The sign painter's face: the condensed capitals the game already ships for its HUD. Waits (briefly) for it, so the first atlas is painted with it. */
async function loadSignFont(): Promise<void> {
  try {
    await Promise.race([document.fonts.load("700 40px 'Teko'"), new Promise((r) => setTimeout(r, 1500))]);
  } catch {
    /* the fallback face is used */
  }
}

/**
 * The names above the shops. The generated atlas leaves each fascia board blank (a green, a yellow, a dark board with a gold rule); the lettering is
 * painted here, at load, in the same logical coordinates the shader reads, so it scales with the atlas and costs nothing at runtime. At night the
 * letters also go into the emissive atlas, so the signs glow.
 */
interface SignSpec {
  cell: number;
  text: string;
  /** Centre and size of the lettering box, in logical atlas pixels inside the cell. */
  cx: number;
  cy: number;
  w: number;
  h: number;
  color: string;
}

const SIGNS: readonly SignSpec[] = [
  { cell: 0, text: 'CAFÉ DU MARCHÉ', cx: 144.5, cy: 27.5, w: 168, h: 15, color: '#f4e7c3' },
  { cell: 1, text: 'BOULANGERIE', cx: 144.5, cy: 28.5, w: 184, h: 16, color: '#5a3317' },
  { cell: 3, text: 'FLEURISTE', cx: 143.5, cy: 30, w: 176, h: 16, color: '#f1e3b8' },
  { cell: 6, text: 'BRASSERIE', cx: 144.5, cy: 32, w: 150, h: 18, color: '#e8c778' },
  { cell: 7, text: 'FRUITS & LÉGUMES', cx: 146, cy: 31.5, w: 184, h: 15, color: '#efd98f' },
];

function paintShopSigns(colour: CanvasRenderingContext2D, glow: CanvasRenderingContext2D, scale: number): void {
  const face = "'Teko', 'Arial Narrow', 'Helvetica Neue', Impact, sans-serif";
  for (const sign of SIGNS) {
    const ox = (sign.cell % 4) * KIT.shopW;
    const oy = Math.floor(sign.cell / 4) * KIT.shopH;
    for (const g of [colour, glow]) {
      g.save();
      g.textAlign = 'center';
      g.textBaseline = 'alphabetic';
      // the biggest letters that fit the board's height and width (a condensed face, so most of the width is spare)
      let size = sign.h * 1.7 * scale;
      g.font = `700 ${size}px ${face}`;
      (g as unknown as { letterSpacing: string }).letterSpacing = `${(size * 0.07).toFixed(2)}px`;
      let m = g.measureText(sign.text);
      const fit = Math.min(1, (sign.w * scale) / m.width, (sign.h * scale) / Math.max(1, m.actualBoundingBoxAscent));
      if (fit < 1) {
        size *= fit;
        g.font = `700 ${size}px ${face}`;
        (g as unknown as { letterSpacing: string }).letterSpacing = `${(size * 0.07).toFixed(2)}px`;
        m = g.measureText(sign.text);
      }
      const x = (ox + sign.cx) * scale;
      const base = (oy + sign.cy) * scale + m.actualBoundingBoxAscent / 2;
      // the walls are baked wound so that the atlas runs right to left as seen from the street: the lettering is painted mirrored, to read true
      g.translate(x, 0);
      g.scale(-1, 1);
      if (g === colour) {
        // a hairline of shadow under the letters lifts them off the board
        g.fillStyle = 'rgba(0,0,0,0.38)';
        g.fillText(sign.text, -scale * 0.6, base + scale * 0.7);
        g.fillStyle = sign.color;
      } else {
        g.fillStyle = 'rgba(255,214,140,0.95)';
      }
      g.fillText(sign.text, 0, base);
      g.restore();
    }
  }
}

function facadeKitFromImages(aniso: number, images: FacadeKitImages, quality: 'high' | 'low'): { map: THREE.CanvasTexture; emissive: THREE.CanvasTexture } {
  // low quality (phones) uses half the resolution: a quarter of the texture memory
  const native = images.map.width / KIT.W;
  const scale = quality === 'high' ? native : Math.max(1, native / 2);
  const draw = (img: ImageBitmap): { c: HTMLCanvasElement; g: CanvasRenderingContext2D } => {
    const { c, g } = makeCanvas(KIT.W * scale, KIT.H * scale);
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, c.width, c.height);
    return { c, g };
  };
  const col = draw(images.map);
  const em = draw(images.emissive);
  paintShopSigns(col.g, em.g, scale);
  return { map: toTexture(col.c, { aniso, repeat: false }), emissive: toTexture(em.c, { aniso, repeat: false }) };
}

/**
 * The facade kit: ONE atlas with eight shopfronts (ground floor, 7.2 m x 4.2 m) and eight upper-floor cells (3.6 m x 3.2 m:
 * four plain windows, four with a wrought-iron balcony). The district shader picks cells from the wall UVs (the integer
 * part of v carries the building's variant), so walls stay one quad each: variety costs no triangles. Colour atlas and a
 * matching emissive atlas (every window lit; the shader switches random windows off).
 */
export function facadeKit(aniso: number, images: FacadeKitImages | null = null, quality: 'high' | 'low' = 'high'): { map: THREE.CanvasTexture; emissive: THREE.CanvasTexture } {
  if (images) return facadeKitFromImages(aniso, images, quality);
  const rng = new Rng(4711);
  const col = makeCanvas(KIT.W, KIT.H);
  const em = makeCanvas(KIT.W, KIT.H);
  const g = col.g;
  const e = em.g;
  g.fillStyle = '#ece2cb';
  g.fillRect(0, 0, KIT.W, KIT.H);
  e.fillStyle = '#000';
  e.fillRect(0, 0, KIT.W, KIT.H);

  const wall = (x: number, y: number, w: number, h: number): void => {
    g.fillStyle = '#ece2cb';
    g.fillRect(x, y, w, h);
    const sub = rng;
    for (let i = 0; i < w * h * 0.012; i++) {
      const v = sub.int(0, 255);
      g.fillStyle = `rgba(${v},${v},${v},${sub.range(0.02, 0.09)})`;
      g.fillRect(x + sub.range(0, w), y + sub.range(0, h), 2, 2);
    }
  };

  // ---- eight shopfronts: [awning, sign board, glass tint]
  const SHOPS: Array<[string, string, string]> = [
    ['#c8362b', '#2a2d34', '#e9c98a'], // cafe: red awning
    ['#e2b23a', '#7b3f1d', '#f3d9a3'], // bakery: golden awning
    ['#2f7a4a', '#f1efe6', '#bfe3c8'], // pharmacy: green
    ['#1f3a6e', '#e8dcc0', '#d7e3f2'], // brasserie: navy
    ['#7c1f35', '#d4b86a', '#e8c9a6'], // wine bar: burgundy and gold
    ['#3f8c5a', '#2e2f33', '#d0eadb'], // flowers: green
    ['#ece2cb', '#3a3d44', '#cfd8e0'], // stone arcade: no awning
    ['#d9c9a6', '#5b4a35', '#c8b998'], // residential doorway
  ];
  SHOPS.forEach(([awning, board, glass], i) => {
    const x = (i % 4) * KIT.shopW;
    const y = Math.floor(i / 4) * KIT.shopH;
    const W = KIT.shopW;
    const H = KIT.shopH;
    wall(x, y, W, H);
    // pilasters and a cornice under the first-floor line
    g.fillStyle = '#d9cdb1';
    g.fillRect(x, y, 10, H);
    g.fillRect(x + W - 10, y, 10, H);
    g.fillRect(x, y, W, 6);
    g.fillStyle = 'rgba(0,0,0,0.12)';
    g.fillRect(x, y + 6, W, 3);
    if (i === 7) {
      // residential: a tall double door and a transom, flanked by stone
      g.fillStyle = '#2f3a2c';
      g.fillRect(x + 100, y + 36, 88, 132);
      g.fillStyle = '#c9a85a';
      g.fillRect(x + 142, y + 36, 3, 132);
      g.fillStyle = '#35454f';
      g.fillRect(x + 108, y + 44, 30, 40);
      g.fillRect(x + 150, y + 44, 30, 40);
      e.fillStyle = '#6b5a3a';
      e.fillRect(x + 108, y + 44, 30, 40);
      e.fillRect(x + 150, y + 44, 30, 40);
      return;
    }
    // sign board
    g.fillStyle = board;
    g.fillRect(x + 14, y + 12, W - 28, 24);
    g.fillStyle = 'rgba(255,255,255,0.18)'; // blank lettering strip (no real names)
    g.fillRect(x + 40, y + 20, W - 80, 8);
    // awning with stripes
    if (awning !== '#ece2cb') {
      g.fillStyle = awning;
      g.fillRect(x + 14, y + 38, W - 28, 20);
      g.fillStyle = 'rgba(255,255,255,0.35)';
      for (let k = 0; k < W - 28; k += 20) g.fillRect(x + 14 + k, y + 38, 10, 20);
      g.fillStyle = 'rgba(0,0,0,0.22)';
      g.fillRect(x + 14, y + 56, W - 28, 3);
    }
    // glass front with a door on the right
    g.fillStyle = glass;
    g.fillRect(x + 18, y + 64, 170, 100);
    const grad = g.createLinearGradient(0, y + 64, 0, y + 164);
    grad.addColorStop(0, 'rgba(255,255,255,0.0)');
    grad.addColorStop(1, 'rgba(60,40,20,0.35)');
    g.fillStyle = grad;
    g.fillRect(x + 18, y + 64, 170, 100);
    g.fillStyle = '#23272b';
    g.fillRect(x + 100, y + 64, 3, 100); // mullion
    g.fillRect(x + 18, y + 64, 170, 3);
    g.fillStyle = glass;
    g.fillRect(x + 202, y + 64, 66, 104);
    g.fillStyle = '#23272b';
    g.fillRect(x + 202, y + 64, 66, 3);
    g.fillRect(x + 232, y + 64, 3, 104);
    // warm interior glow for the night map
    e.fillStyle = i === 6 ? '#4a3a22' : '#ffd9a0';
    e.fillRect(x + 20, y + 68, 78, 94);
    e.fillRect(x + 106, y + 68, 80, 94);
    e.fillRect(x + 206, y + 68, 28, 96);
    e.fillRect(x + 238, y + 68, 28, 96);
    e.fillStyle = '#7a5a2a';
    e.fillRect(x + 14, y + 12, W - 28, 24);
  });

  // ---- eight upper-floor cells: 0-3 plain, 4-7 balcony
  for (let i = 0; i < 8; i++) {
    const x = i * KIT.cellW;
    const y = KIT.upperTop;
    const W = KIT.cellW;
    const H = KIT.cellH;
    wall(x, y, W, H);
    g.fillStyle = '#d9cdb1';
    g.fillRect(x, y, W, 5);
    g.fillStyle = 'rgba(0,0,0,0.10)';
    g.fillRect(x, y + 5, W, 3);
    const balcony = i >= 4;
    const wx = x + 42;
    const ww = 60;
    const wy = y + 16;
    const wh = balcony ? 104 : 90;
    g.fillStyle = '#cbbf9f';
    g.fillRect(wx - 6, wy - 6, ww + 12, wh + 8); // stone surround
    const grad = g.createLinearGradient(0, wy, 0, wy + wh);
    grad.addColorStop(0, '#53657a');
    grad.addColorStop(1, '#2d3846');
    g.fillStyle = grad;
    g.fillRect(wx, wy, ww, wh);
    g.fillStyle = '#d9cfb6';
    g.fillRect(wx + ww / 2 - 1.5, wy, 3, wh);
    g.fillRect(wx, wy + wh * 0.36, ww, 3);
    e.fillStyle = i % 2 ? '#ffe9b0' : '#ffd27a';
    e.fillRect(wx + 2, wy + 2, ww / 2 - 4, wh - 4);
    e.fillRect(wx + ww / 2 + 2, wy + 2, ww / 2 - 4, wh - 4);
    if (i === 1 || i === 5) {
      // louvred shutters either side
      g.fillStyle = i === 1 ? '#6d7f6a' : '#59647a';
      for (const sx of [wx - 20, wx + ww + 6]) {
        g.fillRect(sx, wy - 2, 14, wh + 2);
        g.fillStyle = 'rgba(0,0,0,0.25)';
        for (let k = 0; k < wh; k += 6) g.fillRect(sx, wy + k, 14, 1.5);
        g.fillStyle = i === 1 ? '#6d7f6a' : '#59647a';
      }
    }
    if (i === 2) {
      // flower box
      g.fillStyle = '#5b3a24';
      g.fillRect(wx - 4, wy + wh - 6, ww + 8, 9);
      g.fillStyle = '#d9486a';
      for (let k = 0; k < ww; k += 7) g.fillRect(wx + k, wy + wh - 11, 5, 6);
      g.fillStyle = '#3d7a45';
      for (let k = 3; k < ww; k += 7) g.fillRect(wx + k, wy + wh - 8, 4, 4);
    }
    if (balcony) {
      // continuous wrought-iron balcony across the whole cell
      g.fillStyle = '#23272b';
      g.fillRect(x, wy + wh - 26, W, 3);
      g.fillRect(x, wy + wh + 8, W, 4);
      for (let k = 4; k < W; k += 9) g.fillRect(x + k, wy + wh - 23, 2, 31);
      g.fillStyle = '#b9ac8c';
      g.fillRect(x + 20, wy + wh + 12, 100, 6); // slab with corbels
      if (i === 5) {
        g.fillStyle = '#c8362b';
        g.fillRect(wx - 4, wy - 12, ww + 8, 8); // small awning
      }
    }
  }
  const map = toTexture(col.c, { aniso, repeat: false });
  const emissive = toTexture(em.c, { aniso, repeat: false });
  return { map, emissive };
}

export function checkerTexture(): THREE.CanvasTexture {
  const { c, g } = makeCanvas(256, 64);
  const n = 16;
  const s = 16;
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < n; x++) {
      g.fillStyle = (x + y) % 2 ? '#f5f2ea' : '#15191d';
      g.fillRect(x * s, y * s, s, s);
    }
  }
  return toTexture(c, { aniso: 4 });
}

export function softSpriteTexture(): THREE.CanvasTexture {
  const { c, g } = makeCanvas(64, 64);
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,0.9)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.35)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return toTexture(c, { repeat: false, aniso: 1 });
}
