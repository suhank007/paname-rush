/**
 * Layout of the facade kit atlas, shared by the game (shader and texture loader) and the art tools that build the atlas.
 * Logical pixels at 40 px per metre; the real image may be a whole multiple of this (see `scale` in the slicer).
 *
 * Eight shopfront cells (7.2 m x 4.2 m, 4 x 2 grid from the top left, index = building variant) and eight upper-floor cells
 * (3.6 m x 3.2 m, one row below `upperTop`: 0-3 plain windows, 4-7 with a continuous wrought-iron balcony).
 */
export const FACADE_KIT = {
  W: 1152,
  H: 768,
  shopW: 288,
  shopH: 168,
  cellW: 144,
  cellH: 128,
  upperTop: 336,
  shopCount: 8,
  upperCount: 8,
} as const;
