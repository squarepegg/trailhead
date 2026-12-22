import { expect, it } from 'vitest';
import { NO_INPUT, type Controls } from './bike.ts';
import { buildTrail } from './park.ts';
import { ROCK_LAB } from './rock-lab.ts';
import { Run } from './run.ts';
import { wildControls } from './wild.ts';

const course = buildTrail(ROCK_LAB, undefined, 'sport');
const pedal = { ...NO_INPUT, pedal: true };
const limit = (v: number) => Math.max(-1, Math.min(1, v));
/** Where each boulder ends, and the side left open past it. */
const GATES = [[231.2, -1], [240.2, 1], [249.2, -1], [258.2, 1]] as const;

/** Aim for the next gap, braking to a pace. */
function weave(r: Run, pace: number): Controls {
  const b = r.bike, h = r.rush!;
  const gate = GATES.find(([end]) => b.x + .5 < end);
  const target = gate && b.x > 214 ? gate[1] * 1.1 : 0;
  return { ...pedal, steer: limit((target - h.offset) * 1.2 - h.heading * 3), brake: b.speed > pace };
}

/** Ride the rock garden from the bench; report where it went wrong, if it did. */
function rocks(input: (r: Run) => Controls) {
  const r = Run.solo(course, 212, 7), b = r.bike;
  while (b.x < 266 && b.time < 30 && !r.crashes) r.step(input(r));
  return { crashed: r.crashes > 0, through: b.x >= 266, cause: r.lastCrash };
}

function bank(speed: number, aim?: number, load = false) {
  const r = Run.solo(course, 50, speed), b = r.bike, h = r.rush!;
  let height = 0, squash = 0;
  while (b.x < 132 && b.time < 15 && !r.crashes) {
    r.step({ ...pedal, pedal: false, brake: b.x < 76 && b.speed > speed, pump: load && b.x > 84 && b.x < 114,
      steer: aim === undefined || b.x < 74 ? 0 : limit((aim - h.offset) * .9 - h.heading * 2) });
    if (b.x > 78 && b.x < 120) {
      height = Math.max(height, -h.offset);
      squash = Math.max(squash, -b.ext);
    }
  }
  expect(r.crashes).toBe(0);
  return { height, squash, exit: b.speed };
}

it.each(['casual', 'sport', 'simulation'] as const)('can be ridden gate to finish without a crash in %s', mode => {
  const r = Run.solo(buildTrail(ROCK_LAB, undefined, mode));
  while (!r.over && r.bike.time < 90) r.step(r.bike.x < 200 ? wildControls(r, 10) : weave(r, r.bike.x < 266 ? 4 : 10));
  expect(r.crashes).toBe(0);
  expect(r.bike.x).toBeGreaterThanOrEqual(r.finishX);
});

it.each([3, 4, 5])('lets a rider who weaves at %i m/s through the rocks', pace => {
  expect(rocks(r => weave(r, pace))).toMatchObject({ crashed: false, through: true });
});

it('cannot be ridden by pointing straight, holding one side, or without braking', () => {
  for (const d of [-1.1, 0, 1.1]) {
    const hold = rocks(r => ({ ...pedal, steer: limit((d - r.rush!.offset) * 1.2 - r.rush!.heading * 3) }));
    expect(hold).toMatchObject({ crashed: true, cause: 'boulder' });
  }
  expect(rocks(r => weave(r, 99))).toMatchObject({ crashed: true, cause: 'boulder' });
});

it('carries a faster rider higher up the bank and squashes the bike without a button', () => {
  const slow = bank(9), medium = bank(12), fast = bank(14);
  expect(medium.height).toBeGreaterThan(slow.height + .3);
  expect(fast.height).toBeGreaterThan(medium.height + .2);
  expect(fast.squash).toBeGreaterThan(slow.squash + .03);
});

it('pays for the high line and for a timed release', () => {
  expect(bank(12, -2.4).exit).toBeGreaterThan(bank(12, -.5).exit + .2);
  expect(bank(12, -2, true).exit).toBeGreaterThan(bank(12, -2).exit + .4);
});
