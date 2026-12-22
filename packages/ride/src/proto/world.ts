/** The prototype's whole course. `s` is metres along the trail, `d` metres right of its centre.
 * The sim and the view both read this, so what you see is what you hit. */
export const LENGTH = 190;
export const HALF = 2.5;
/** Downhill rise over run. */
export const GRADE = .14;
/** A left-hander with a wall on the outside (right). */
export const BERM = { s0: 40, s1: 80, radius: 18, top: 3.2, rise: 2 } as const;
export const ROCKS = { s0: 106, s1: 146 } as const;
export const JUMP = { approach: 147, lip: 152, landing: 168, rise: 1.5 } as const;
export const CHECKPOINTS = [92, LENGTH] as const;
export const LAST_BANK = 145;
export const GAP = { from: 157, to: 169, edge: .5, bonus: 300 } as const;

/** The left lane rolls out on grade; the right lane has a marked lip and a recessed gap. */
export function stakesHeight(s: number, d: number): number {
  if (s < JUMP.approach) return height(s, d);
  if (d < GAP.edge) return 0;
  const gap = ramp((s - GAP.from) / 1.25) * ramp((GAP.to - s) / 1.25);
  return height(s, d) - 2.8 * gap;
}

export interface Boulder { s: number; d: number; r: number }
export const BOULDERS: readonly Boulder[] = [
  { s: 114, d: 0, r: .7 },   // splits the two lines
  { s: 124, d: -2.2, r: .7 },
  { s: 124, d: .25, r: .45 },
  { s: 134, d: -.3, r: .6 },
  { s: 134, d: .25, r: .3 },
  { s: 138, d: 2.35, r: .55 },
];
/** A rock step across the bold line: be in the air when you cross it. */
export const STEP_UP = { s: 127, d0: .7, d1: 2.6, height: .45 } as const;

/** Chalked suggestions, drawn on the ground. Not rails: the rider goes where they're put. */
export const LINES: readonly { name: 'safe' | 'bold'; points: readonly (readonly [s: number, d: number])[] }[] = [
  { name: 'safe', points: [[104, -1], [112, -1.4], [118, -1.3], [124, -.85], [129, -1.2], [134, -1.7], [142, -1.4], [150, -.5]] },
  { name: 'bold', points: [[104, .9], [112, 1.5], [127, 1.55], [133, 1.4], [138, 1.1], [146, .9], [150, .4]] },
];

const ramp = (v: number) => { const t = Math.max(0, Math.min(1, v)); return t * t * (3 - 2 * t); };
const bermBlend = (s: number) => ramp((s - BERM.s0) / 8) * ramp((BERM.s1 - s) / 8);

/** Positive bends left. */
export const curvature = (s: number): number => bermBlend(s) / BERM.radius;

/** How far right of centre the dirt goes: wider where the wall is. */
export const rightEdge = (s: number): number => HALF + (BERM.top - HALF) * bermBlend(s);

/** Surface height above the graded centreline (boulders are separate solids). */
export function height(s: number, d: number): number {
  const u = Math.max(0, Math.min(1, d / BERM.top));
  const rampHeight = s <= JUMP.lip
    ? JUMP.rise * ramp((s - JUMP.approach) / (JUMP.lip - JUMP.approach))
    : JUMP.rise * ramp((JUMP.landing - s) / (JUMP.landing - JUMP.lip));
  return BERM.rise * u * u * bermBlend(s) + rampHeight;
}
/** Sideways steepness of the wall under `d`. */
export const bankSlope = (s: number, d: number): number =>
  d <= 0 || d >= BERM.top ? 0 : 2 * BERM.rise * d / (BERM.top * BERM.top) * bermBlend(s);

export interface Pose { x: number; y: number; z: number; heading: number }
const STEP = .5;
const spine: Pose[] = [{ x: 0, y: 0, z: 0, heading: 0 }];
for (let i = 1; i <= (LENGTH + 80) / STEP; i++) {
  const p = spine[i - 1]!, heading = p.heading - curvature((i - .5) * STEP) * STEP;
  const mid = (p.heading + heading) / 2;
  spine.push({ x: p.x + Math.sin(mid) * STEP, y: p.y - GRADE * STEP, z: p.z - Math.cos(mid) * STEP, heading });
}
/** Centreline in three.js space: forward is (sin h, 0, -cos h), right is (cos h, 0, sin h). Runs from s=-20 to LENGTH+60. */
export function centre(s: number): Pose {
  if (s < 0) return { x: 0, y: -GRADE * s, z: -s, heading: 0 };
  const i = Math.min(spine.length - 2, Math.floor(s / STEP)), t = s / STEP - i;
  const a = spine[i]!, b = spine[i + 1]!;
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t, heading: a.heading + (b.heading - a.heading) * t };
}
/** World position of a point on the surface. */
export function place(s: number, d: number, lift = 0): { x: number; y: number; z: number } {
  const c = centre(s);
  return { x: c.x + Math.cos(c.heading) * d, y: c.y + height(s, d) + lift, z: c.z + Math.sin(c.heading) * d };
}
