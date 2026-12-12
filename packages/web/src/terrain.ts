// The hill itself: pure maths, no scene. Everything else (routes, scenery, riders) stands on `groundTop`.

/** How much bigger the course is than the first layout: terrain, trail, rider speeds and camera views all scale with it. */
export const COURSE = 4.5;
/** How much bigger the hill is than when the course was 1.8: heights, camera views and scenery counts grow with it, rider speeds do not. */
export const SCALE = COURSE / 1.8;
/** Rider speeds are tuned to this course size and do not grow with the hill, so a bigger hill is a longer ride. */
export const RIDER_SCALE = 1.8;
/** World extent: x in [-HALF_X, HALF_X], z in [-HALF_Z, HALF_Z]. Far beyond the trails, fog and distance hide the edge. */
export const HALF_X = 60 * COURSE;
export const HALF_Z = 40 * COURSE;
export const GROUND = 0.3;
/** Summit height above the valley floor: a big face, steeper than it is wide. */
export const PEAK = 10.5 * 1.45 * SCALE;

export interface XZ {
  x: number;
  z: number;
}

/** A point in the first layout's coordinates, in today's world. */
export const old = (x: number, z: number): XZ => ({ x: x * COURSE, z: z * COURSE });

/** The village at the foot of the hill: every route ends or starts at this hub, and the yard, the pub and the lift bases stand around it. */
export const VILLAGE = old(24.5, 9);
/** Where riders park to rest, east of the hub so the roads in and out stay clear of them. */
export const YARD: XZ = { x: VILLAGE.x + 9, z: VILLAGE.z + 3 };
/** Where the fire road starts climbing, at the far end of the valley road. */
export const TRAILHEAD = old(-29, 11.5);

/** A point in the pub's own layout (the original coordinates, with the old village at 24.5, 9) moved to where the pub now stands. */
export const atPub = (x: number, z: number): XZ => ({ x: VILLAGE.x + (x - 24.5) + 16.5, z: VILLAGE.z + (z - 9) + 3 });

/** Slot in the village yard where a rider parks to rest: a 6x7 grid between the hub and the pub, a bike's length plus some between neighbours. */
export function yardSlot(i: number): XZ {
  const col = i % 6;
  const row = Math.floor(i / 6) % 7;
  return { x: VILLAGE.x + 17 - col * 3.4, z: VILLAGE.z - 6 + row * 2.8 };
}

/** Where the `i`th rider stands with a beer, in the open in front of the pub's door (clear of the bikes, which park west of it). */
export function pubSpot(i: number): XZ {
  return atPub(25.4 + (i % 4) * 1.65, 3.2 + (Math.floor(i / 4) % 10) * 1.5);
}

/** The pub's door, which riders face while they drink. */
export const PUB_DOOR = atPub(31, 9);

const cellNoise = (ix: number, iz: number): number => {
  const s = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/** Smooth value noise in [0, 1]. */
export function vnoise(x: number, z: number): number {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const xf = x - xi;
  const zf = z - zi;
  const u = xf * xf * (3 - 2 * xf);
  const v = zf * zf * (3 - 2 * zf);
  const a = cellNoise(xi, zi);
  const b = cellNoise(xi + 1, zi);
  const c = cellNoise(xi, zi + 1);
  const d = cellNoise(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Mulberry32, so scenery lands in the same places every load. */
export function rng(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Smooth terrain height at world (x, z): a plateaued mountain with rolling ground, flattened at the trailhead and the village yard. */
export function groundTop(x: number, z: number): number {
  // The hill's shape is the original one, stretched.
  const u = x / COURSE;
  const w = z / COURSE;
  const body = Math.exp(-((u / 15) ** 2)) * Math.exp(-(((w + 1) / 13) ** 2));
  const shape = Math.tanh(1.7 * body);
  const rough = vnoise(u * 0.18, w * 0.18) * 0.6 + vnoise(u * 0.4, w * 0.4) * 0.3 + vnoise(u * 0.9, w * 0.9) * 0.1 - 0.5;
  const amp = 0.35 + 2.2 * smooth(0.05, 0.35, body) * (1 - smooth(0.75, 1, body));
  let h = GROUND + PEAK * shape + rough * amp * 1.4 * SCALE;
  h = Math.max(GROUND * 0.5, h);
  const yard = 1 - smooth(9, 18, Math.hypot(x - YARD.x, z - YARD.z));
  const head = 1 - smooth(2.5, 6, Math.hypot(x - TRAILHEAD.x, z - TRAILHEAD.z));
  return h + (GROUND - h) * Math.max(yard, head);
}
