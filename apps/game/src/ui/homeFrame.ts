export interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** The part of the screen the home screen's panels leave free, as fractions of the screen. The car is framed inside it. */
export interface HomeFrame {
  /** Centre of the free part, 0..1 across and 0..1 down. */
  cx: number;
  cy: number;
  /** Its width and height as a share of the screen. */
  fw: number;
  fh: number;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/**
 * `room` is the showroom card, `keys` the controls card in the corner (null or empty when hidden, as on a touch device) and `pills` the
 * points row at the top. On a wide screen the free part is the space between the left column and the controls card; on a phone held
 * upright the showroom is a sheet along the bottom, so it is the band between the points row and that sheet.
 */
export function homeFrame(w: number, h: number, room: Box | null, keys: Box | null, pills: Box | null): HomeFrame {
  const whole: HomeFrame = { cx: 0.5, cy: 0.5, fw: 1, fh: 1 };
  if (w <= 0 || h <= 0 || !room || room.right - room.left < 1) return whole;
  let x0 = 0;
  let x1 = w;
  let y0 = 0;
  let y1 = h;
  if (room.right - room.left > w * 0.8) {
    y0 = pills ? pills.bottom + 8 : 0;
    y1 = room.top - 8;
  } else {
    x0 = room.right + 16;
    x1 = keys && keys.right - keys.left > 1 ? keys.left - 16 : w - 16;
  }
  return {
    cx: clamp((x0 + x1) / 2 / w, 0, 1),
    cy: clamp((y0 + y1) / 2 / h, 0, 1),
    fw: clamp((x1 - x0) / w, 0.15, 1),
    fh: clamp((y1 - y0) / h, 0.1, 1),
  };
}

/** How far back the camera stands so a car about 6.4 m wide (turning) and 2.8 m tall fits in the free part. */
export function homeDistance(frame: HomeFrame, aspect: number, tanHalfFov: number): number {
  const byWidth = 6.4 / (frame.fw * 2 * tanHalfFov * aspect);
  const byHeight = 2.8 / (frame.fh * 2 * tanHalfFov);
  return clamp(Math.max(6.8, byWidth, byHeight), 6.8, 16);
}
