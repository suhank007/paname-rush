import { makeProjection, makeSample, type Centerline } from '@paname/shared';

export type PropSpot = [number, number, number, number]; // x, z, scale, rotation about Y

/** How far along the street a kiosk stands from the Metro entrance it is placed beside, metres. */
export const KIOSK_GAP = 4.5;

/**
 * Newspaper kiosks. The district bake has no data source for them (OpenStreetMap does not map them consistently and the
 * cached data does not carry them), so they are placed, not found: beside every second Metro entrance, a few metres along the
 * pavement, which is where Paris puts them. The pavement side and distance from the road stay the same as the entrance's, so a
 * kiosk is never nearer the race road than the entrance beside it. Each kiosk faces the road; alternate ones sit on the other side
 * of their entrance. Pure and deterministic (same entrances, same kiosks).
 */
export function placeKiosks(metro: readonly PropSpot[], cl: Centerline): PropSpot[] {
  const proj = makeProjection();
  const tmp = makeSample();
  const out: PropSpot[] = [];
  metro.forEach(([x, z], i) => {
    if (i % 2 !== 0) return;
    cl.project(x, z, 0, proj, 10);
    cl.at(proj.s, tmp);
    const fx = Math.sin(tmp.h); // forward along the street
    const fz = Math.cos(tmp.h);
    const side = i % 4 === 0 ? 1 : -1;
    // right of travel = (-cos h, sin h); the road lies on the other side of the pavement from where the entrance is
    const toRoadX = (proj.lat >= 0 ? -1 : 1) * -Math.cos(tmp.h);
    const toRoadZ = (proj.lat >= 0 ? -1 : 1) * Math.sin(tmp.h);
    out.push([x + fx * KIOSK_GAP * side, z + fz * KIOSK_GAP * side, 1, Math.atan2(toRoadX, toRoadZ)]);
  });
  return out;
}
