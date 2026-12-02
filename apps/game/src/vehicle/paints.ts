/** Paint colours of the toy racers (the body swatch is white in the atlas; the paint is the material colour). */
export const TOY_PAINTS: Record<string, string> = {
  sunny: '#ffcf33',
  mint: '#5fd6a5',
  coral: '#ff6f61',
  plum: '#8e4a9e',
  flame: '#ff4b1f',
  ice: '#7fd8ff',
  lime: '#a6e22e',
  violet: '#7a4dff',
  graphite: '#3b3f47',
  racing: '#0b8f4d',
  bordeaux: '#7c1f35',
  gold: '#e0b54a',
  pearl: '#f2efe6',
  azure: '#2a74d6',
  sunset: '#ff9a3c',
  jade: '#12a88a',
};

export const toyPaintHex = (id: string): string => TOY_PAINTS[id] ?? '#ffffff';
