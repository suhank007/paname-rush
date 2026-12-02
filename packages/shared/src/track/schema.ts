import { z } from 'zod';

/**
 * `track.json` schema, major version 1. Source of truth for the gameplay data format
 * documented in docs/PHASE0_PLAN.md §4. The OSM pipeline output and every load is validated against it.
 */
const Vec2 = z.tuple([z.number(), z.number()]);
const Vec3 = z.tuple([z.number(), z.number(), z.number()]);

export const SurfaceType = z.enum(['asphalt', 'cobble', 'tram', 'paint']);
export type SurfaceType = z.infer<typeof SurfaceType>;

export const TRACK_SCHEMA_ID = 'paname.track/1' as const;

export const TrackSchema = z.object({
  schema: z.literal(TRACK_SCHEMA_ID),
  id: z.string().min(1),
  /** 0 = non-arrondissement test track. */
  arrondissement: z.number().int().min(0).max(20),
  name: z.string(),
  /** Display names in each UI language. */
  names: z.object({ en: z.string(), fr: z.string() }).optional(),
  mode: z.enum(['loop', 'p2p']),
  lengthM: z.number().positive(),
  origin: z.object({ lat: z.number(), lon: z.number(), elevM: z.number().default(0) }),

  spline: z.object({
    type: z.literal('catmull-rom-centripetal'),
    closed: z.boolean(),
    points: z.array(z.object({ p: Vec3, w: Vec2 })).min(3),
  }),
  surfaces: z.array(z.object({ s0: z.number(), s1: z.number(), type: SurfaceType })).default([]),

  finish: z.object({ s: z.number() }),
  grid: z.object({
    slots: z.number().int().min(1).max(16),
    rowSpacingM: z.number().positive(),
    lateralOffsetsM: z.array(z.number()).min(1),
  }),
  checkpoints: z.array(z.object({ s: z.number() })),
  pickups: z.array(z.object({ kind: z.enum(['nitro']), s: z.number(), lat: z.number() })).default([]),

  collision: z
    .object({
      walls: z.array(z.object({ pts: z.array(Vec2).min(2), closed: z.boolean() })).default([]),
      circles: z.array(z.object({ x: z.number(), z: z.number(), r: z.number().positive() })).default([]),
    })
    .default({ walls: [], circles: [] }),

  ai: z
    .object({ hints: z.array(z.object({ s0: z.number(), s1: z.number(), speedCap: z.number().positive() })).default([]) })
    .default({ hints: [] }),

  landmarks: z
    .array(
      z.object({
        id: z.string(),
        model: z.string(),
        pos: Vec3,
        rotY: z.number().default(0),
        scale: z.number().default(1),
        hero: z.boolean().default(false),
        /** Footprint width, depth and height in metres (placeholder shape until a model arrives). */
        size: z.tuple([z.number(), z.number(), z.number()]).optional(),
      }),
    )
    .default([]),

  environment: z
    .object({
      weather: z.array(z.enum(['clear', 'rain'])).default(['clear']),
      time: z.array(z.enum(['morning', 'sunset', 'night'])).default(['morning']),
    })
    .default({ weather: ['clear'], time: ['morning'] }),

  assets: z.object({ world: z.string().optional(), minimap: z.string().optional() }).default({}),

  provenance: z.object({ generator: z.string(), attribution: z.string() }).catchall(z.unknown()),
});

export type TrackData = z.infer<typeof TrackSchema>;
export type TrackInput = z.input<typeof TrackSchema>;

/** Validates JSON and returns typed track data, or throws an Error with a readable message. */
export function parseTrack(json: unknown): TrackData {
  const res = TrackSchema.safeParse(json);
  if (!res.success) {
    const first = res.error.issues
      .slice(0, 5)
      .map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('; ');
    throw new Error(`Invalid track.json: ${first}`);
  }
  return res.data;
}
