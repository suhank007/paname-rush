/**
 * Open Paris: constants shared by the city tools (docs/PHASE9_PLAN.md). Everything is built from open data:
 * IGN BD TOPO and BD ORTHO (Licence Ouverte 2.0), IGN RGE ALTI (Licence Ouverte 2.0), OpenStreetMap (ODbL). No Google data.
 */
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Projection } from '../osm/geo';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const DATA = join(ROOT, 'data/city');

/** Kilometre zero of France (Notre-Dame): x = east, z = south, metres. */
export const ORIGIN = { lat: 48.853, lon: 2.3499 };
export const proj = new Projection(ORIGIN.lat, ORIGIN.lon);

/** Edge of one model tile, metres. */
export const TILE = 500;
/** World y = altitude above sea level minus this, so Paris sits near y = 0..100. */
export const BASE_M = 25;

export interface Box {
  minLat: number;
  minLon: number;
  maxLat: number;
  maxLon: number;
}

/** Named study areas. `paris` is the bounding box of the 20 arrondissements (including the two woods) plus a small margin. */
export const AREAS: Record<string, Box> = {
  pilot: { minLat: 48.85, minLon: 2.305, maxLat: 48.876, maxLon: 2.36 }, // Concorde, Tuileries, Louvre, Opera, the Seine, west of the Ile de la Cite
  paris: { minLat: 48.8, minLon: 2.2, maxLat: 48.92, maxLon: 2.5 },
};

export const attribution = 'Buildings, roads, water and vegetation: IGN BD TOPO. Aerial photographs: IGN BD ORTHO. Elevation: IGN RGE ALTI. All © IGN under Licence Ouverte 2.0. Street furniture: © OpenStreetMap contributors (ODbL).';
