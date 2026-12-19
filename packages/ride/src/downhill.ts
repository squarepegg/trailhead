import type { PathBuilder } from './ground.ts';
import type { Trail, TrailBuilder } from './park.ts';
import { hit, TROUGH } from './rush.ts';

/** Survey stations along the profile. Blend into the next pitch before a
 * feature, keeping its coordinates fixed even when the pitch changes. */
function pitch(t: TrailBuilder, end: number, grade: number, blend = 10): void {
  const p = t.p;
  if (grade !== t.m) p.blendTo(Math.min(blend, end - p.x), grade, t.m);
  p.line(end, p.y + (end - p.x) * grade);
  t.m = grade;
}

function bank(t: TrailBuilder, x0: number, length: number): void {
  pitch(t, x0, -0.12, 14);
  t.go(-0.12, length);
  t.p.features.push({ kind: 'berm', x0, x1: t.p.x });
}

/** A pair of pumpable backsides on a constant grade. */
function rollers(t: TrailBuilder, x0: number, grade: number, height: number): void {
  pitch(t, x0, grade);
  const p = t.p;
  const y = p.y;
  p.spline([
    [x0, y, grade], [x0 + 3, y + 3 * grade + height, grade], [x0 + 6, y + 6 * grade, grade],
    [x0 + 9, y + 9 * grade + 0.8 * height, grade], [x0 + 12, y + 12 * grade, grade],
  ], 0.15);
  p.features.push({ kind: 'swell', x0, x1: p.x });
}

/** A low table with a solid deck and a long, shallow landing. Even a rider
 * who rolls over the lip without leaving the dirt can take this line. */
function tabletop(p: PathBuilder): void {
  const x0 = p.x, foot = x0 + TROUGH, lip = foot + 6;
  const low = p.y + p.slope * TROUGH / 2, y = low + 2.4;
  p.spline([
    [x0, p.y, p.slope], [foot, low, 0], [lip, y, 0.78],
    [lip + 1.6, y + 0.5, 0], [lip + 5, y, -0.26],
    [lip + 11, y - 2.6, -0.52], [lip + 21, y - 7, p.slope],
  ]);
  p.cases.push({ x0: lip + 1, x1: lip + 5 });
  p.features.push({ kind: 'table', x0, lip, x1: p.x, zone: { x0: lip + 5, x1: p.x } });
}

const meadowRolls = [38, 66, 142, 177, 262, 339] as const;
const crankRolls = [34, 249, 408] as const;
const bRolls = [36, 125, 315, 450] as const;

export const MEADOW_RUN: Trail = {
  id: 'meadow-run', name: 'Meadow Run', grade: 'green', hue: 132,
  about: 'Wide sweepers and soft rollers. Release on a backside to pick up speed.',
  downhill: true, real: null, line: {}, brake: false,
  track: { width: 2.3, shoulder: 1.35, swing: 0.22, rollers: meadowRolls },
  secret: { name: 'Wildflower spur', side: 1, offset: 2.1, x0: 159, x1: 175 },
  build(t) {
    t.section('drop-in', 'Open pasture', () => {
      rollers(t, meadowRolls[0], -0.1, 0.12);
      rollers(t, meadowRolls[1], -0.1, 0.13);
      bank(t, 90, 38);
    });
    t.section('pump', 'Foxgloves', () => {
      rollers(t, meadowRolls[2], -0.12, 0.15);
      rollers(t, meadowRolls[3], -0.12, 0.15);
      bank(t, 206, 42);
    });
    t.section('flow', 'Home bend', () => {
      rollers(t, meadowRolls[4], -0.14, 0.16);
      bank(t, 289, 36);
      rollers(t, meadowRolls[5], -0.1, 0.14);
    });
  },
};

export const CRANK_IT_UP: Trail = {
  id: 'crank-it-up-rush', name: 'Crank It Up', grade: 'blue', hue: 204,
  about: 'Five small tables. Roll the tops or pop off the face and match the landing.',
  downhill: true, real: null, line: {}, brake: false,
  track: { width: 1.8, shoulder: 1.05, swing: 0.33, rollers: crankRolls },
  secret: { name: 'Clover cut', side: -1, offset: 1.65, x0: 47, x1: 61 },
  build(t) {
    t.section('drop-in', 'First flight', () => {
      rollers(t, crankRolls[0], -0.16, 0.18);
      bank(t, 83, 38);
      pitch(t, 144, -0.36, 18);
      t.chunk(tabletop);
    });
    t.section('send', 'Two for one', () => {
      bank(t, 193, 38);
      rollers(t, crankRolls[1], -0.22, 0.18);
      pitch(t, 277, -0.36);
      t.chunk(tabletop);
      t.chunk(tabletop);
    });
    t.section('send', 'The doubles', () => {
      bank(t, 360, 34);
      rollers(t, crankRolls[2], -0.2, 0.19);
      pitch(t, 438, -0.36);
      t.chunk(tabletop);
      t.chunk(tabletop);
      pitch(t, 528, -0.14);
    });
  },
};

export const B_LINE: Trail = {
  id: 'b-line-rush', name: 'B-Line', grade: 'blue', hue: 218,
  about: 'Link seven banks. Brake early, ride up the wall and drive through the exit.',
  downhill: true, real: null, line: {}, brake: true,
  track: {
    width: 1.55, shoulder: 0.95, swing: 0.47, rollers: bRolls,
    blown: [{ x0: 166, x1: 178 }, { x0: 348, x1: 363 }, { x0: 486, x1: 501 }],
    ruts: [{ x0: 244, x1: 263 }, { x0: 431, x1: 447 }],
  },
  secret: { name: 'The inside track', side: 1, offset: 1.5, x0: 250, x1: 264 },
  build(t) {
    t.section('drop-in', 'First tracks', () => {
      rollers(t, bRolls[0], -0.27, 0.19);
      bank(t, 65, 38);
      rollers(t, bRolls[1], -0.28, 0.21);
      bank(t, 153, 31);
    });
    t.section('flow', 'Switchbacks', () => {
      bank(t, 200, 29);
      bank(t, 277, 29);
      rollers(t, bRolls[2], -0.3, 0.2);
      bank(t, 339, 30);
    });
    t.section('flow', 'Last orders', () => {
      bank(t, 390, 33);
      rollers(t, bRolls[3], -0.28, 0.2);
      bank(t, 477, 29);
    });
  },
};

export const DIRT_MERCHANT: Trail = {
  id: 'dirt-merchant-rush', name: 'Dirt Merchant', grade: 'double-black', hue: 12,
  about: 'Five open gaps. Carry speed out of the banks and pop up each ramp.',
  downhill: true, real: null, line: {}, brake: true,
  track: { width: 1, shoulder: 0.6, swing: 0.51, cuts: [116, 286, 435, 592], ruts: [{ x0: 191, x1: 210 }] },
  secret: { name: 'Quarry ledge', side: -1, offset: 1, x0: 198, x1: 212 },
  build(t) {
    t.section('drop-in', 'Quarry', () => {
      pitch(t, 46, -0.64, 18);
      bank(t, 66, 34);
      pitch(t, 130, -1, 26);
      t.chunk(p => hit(p, 1.45, true, 7, 9));
    });
    t.section('send', 'Road crossing', () => {
      pitch(t, 191, -0.14, 16);
      bank(t, 226, 36);
      pitch(t, 292, -1, 26);
      t.chunk(p => hit(p, 1.45, true, 7, 10));
    });
    t.section('send', 'Back to back', () => {
      bank(t, 367, 34);
      pitch(t, 431, -1, 26);
      t.chunk(p => hit(p, 1.45, true, 7, 10));
      t.chunk(p => hit(p, 1.4, true, 7, 10));
    });
    t.section('send', 'The canyon', () => {
      bank(t, 542, 35);
      pitch(t, 607, -1, 26);
      t.chunk(p => hit(p, 1.5, true, 7, 11));
      pitch(t, 681, -0.15, 22);
    });
  },
};

/** Oblique roots kick the bars. The following slab uses rock contact under
 * both wheels, so the rider needs to shed speed before the roll-over. */
function chute(t: TrailBuilder, end: number, grade: number): void {
  const x0 = t.p.x;
  pitch(t, end, grade, 18);
  t.p.features.push({ kind: 'chute', x0, x1: end });
}

export const DEADFALL: Trail = {
  id: 'deadfall', name: 'Deadfall', grade: 'double-black', hue: 162,
  about: 'Cross the roots square. Brake on dirt before the steep granite chutes.',
  downhill: true, real: null, line: {}, brake: true,
  track: {
    width: 0.94, shoulder: 0.56, swing: 0.52, cuts: [76, 188, 302, 413, 515],
    roots: [
      { x: 52, skew: 1.2 }, { x: 55, skew: -0.7 }, { x: 59, skew: 1.25 }, { x: 62, skew: -0.9 },
      { x: 155, skew: -1.2 }, { x: 158, skew: -0.75 }, { x: 162, skew: 0.85 }, { x: 165, skew: 1.3 },
      { x: 268, skew: 0.75 }, { x: 271, skew: 1.3 }, { x: 275, skew: -1.3 }, { x: 279, skew: 1.1 },
      { x: 378, skew: -1.3 }, { x: 382, skew: 0.75 }, { x: 386, skew: 0.9 }, { x: 389, skew: -1 },
      { x: 485, skew: 1.1 }, { x: 488, skew: -0.95 }, { x: 491, skew: -1.3 }, { x: 494, skew: 1.15 },
    ],
    slabs: [{ x0: 68, x1: 84 }, { x0: 177, x1: 198 }, { x0: 289, x1: 309 }, { x0: 401, x1: 422 }, { x0: 508, x1: 524 }],
    ruts: [{ x0: 202, x1: 217 }, { x0: 424, x1: 439 }],
  },
  secret: { name: 'Moss shelf', side: -1, offset: 0.99, x0: 48, x1: 63 },
  build(t) {
    t.section('drop-in', 'Windthrow', () => {
      pitch(t, 62, -0.25);
      chute(t, 84, -0.85);
      bank(t, 111, 34);
    });
    t.section('tech', 'Split cedar', () => {
      pitch(t, 172, -0.29);
      chute(t, 198, -1.05);
      bank(t, 224, 34);
    });
    t.section('tech', 'The spine', () => {
      pitch(t, 283, -0.32);
      chute(t, 309, -0.9);
      bank(t, 335, 33);
    });
    t.section('tech', 'Granite falls', () => {
      pitch(t, 395, -0.35);
      chute(t, 422, -1.12);
      bank(t, 445, 32);
      pitch(t, 501, -0.27);
      chute(t, 524, -1);
      pitch(t, 560, -0.16, 20);
    });
  },
};

export const GAUNTLET: Trail = {
  id: 'the-gauntlet', name: 'The Gauntlet', grade: 'pro', hue: 334,
  about: 'Narrow rock cuts, late switchbacks and linked gaps. No room for a save.',
  downhill: true, real: null, line: {}, brake: true,
  track: {
    width: 0.81, shoulder: 0.45, swing: 0.56, cuts: [78, 154, 287, 371, 506, 592, 748],
    roots: [
      { x: 50, skew: -1.2 }, { x: 54, skew: 1.15 }, { x: 57, skew: -1.3 }, { x: 61, skew: 0.9 },
      { x: 263, skew: 1.3 }, { x: 266, skew: 1.1 }, { x: 270, skew: -0.8 },
      { x: 484, skew: -1.15 }, { x: 487, skew: 1.3 }, { x: 490, skew: -1.3 },
      { x: 674, skew: 1.2 }, { x: 678, skew: -1.2 }, { x: 681, skew: -0.65 },
    ],
    slabs: [{ x0: 68, x1: 85 }, { x0: 282, x1: 298 }, { x0: 499, x1: 517 }],
    blown: [{ x0: 124, x1: 134 }, { x0: 337, x1: 349 }, { x0: 553, x1: 564 }],
  },
  secret: { name: 'Raven’s perch', side: -1, offset: 0.92, x0: 49, x1: 63 },
  build(t) {
    t.section('drop-in', 'The needle', () => {
      pitch(t, 62, -0.37);
      chute(t, 85, -1);
      bank(t, 110, 32);
      pitch(t, 172, -1, 26);
      t.chunk(p => hit(p, 1.45, true, 7, 10));
      t.chunk(p => hit(p, 1.4, false));
    });
    t.section('tech', 'Razorback', () => {
      pitch(t, 274, -0.24, 14);
      chute(t, 298, -1.08);
      bank(t, 323, 33);
      pitch(t, 386, -1, 26);
      t.chunk(p => hit(p, 1.45, true, 7, 11));
      t.chunk(p => hit(p, 1.4, false));
    });
    t.section('send', 'Knife edge', () => {
      pitch(t, 493, -0.3, 15);
      chute(t, 517, -1.15);
      bank(t, 541, 32);
      pitch(t, 603, -1, 26);
      t.chunk(p => hit(p, 1.45, true, 7, 11));
    });
    t.section('send', 'Last breath', () => {
      pitch(t, 684, -0.26, 18);
      bank(t, 692, 32);
      pitch(t, 754, -1, 26);
      t.chunk(p => hit(p, 1.45, true, 7, 11));
      t.chunk(p => hit(p, 1.4, false));
      pitch(t, 863, -0.14, 22);
    });
  },
};
