import { expect, it } from 'vitest';
import { NO_INPUT, type Controls } from './bike.ts';
import { buildTrail } from './park.ts';
import { ROCK_LAB } from './rock-lab.ts';
import { Run } from './run.ts';
import { wildControls } from './wild.ts';

const course = buildTrail(ROCK_LAB, undefined, 'sport');
const pedal = { ...NO_INPUT, pedal: true };
const HOLES = [233, 243, 253], SLAB = 1.95, MIDDLE = .05, LEDGES = -1.75;
const limit = (v: number) => Math.max(-1, Math.min(1, v));

/** Hold one line down the rock, braking to a pace. */
function roll(d: number, pace: number, extra: (r: Run) => Partial<Controls> = () => ({})) {
  const r = Run.solo(course, 205, Math.min(pace, 9)), b = r.bike, h = r.rush!;
  h.offset = d;
  let slowest = Infinity;
  while (b.x < 266 && b.time < 25 && !r.crashes) {
    const target = d === SLAB ? SLAB - .6 * Math.max(0, Math.min(1, (b.x - 226) / 34)) : d;
    r.step({ ...pedal, steer: limit((target - h.offset) * 1.2 - h.heading * 3), brake: b.speed > pace, ...extra(r) });
    if (b.x > 222) slowest = Math.min(slowest, b.speed);
  }
  expect(r.crashes).toBe(0);
  return { time: b.time, slowest };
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
  while (!r.over && r.bike.time < 90) r.step(wildControls(r, 10));
  expect(r.crashes).toBe(0);
  expect(r.bike.x).toBeGreaterThanOrEqual(r.finishX);
});

it.each([7, 9, 12])('makes line choice matter down the rock at %i m/s', pace => {
  const slab = roll(SLAB, pace), ledges = roll(LEDGES, pace), holes = roll(MIDDLE, pace);
  expect(slab.time).toBeLessThan(ledges.time);
  expect(holes.time).toBeGreaterThan(ledges.time + 1);
  expect(holes.slowest).toBeLessThan(slab.slowest * .6);
});

it('rewards popping or lifting the front over the holes', () => {
  const rolled = roll(MIDDLE, 9);
  const popped = roll(MIDDLE, 9, r => ({ pump: HOLES.some(x => r.bike.x > x - 5 && r.bike.x < x - .9) }));
  const lifted = roll(MIDDLE, 9, r => ({ lean: HOLES.some(x => r.bike.x > x - .5 && r.bike.x < x + 2.6) ? -1 : 0 }));
  expect(popped.time).toBeLessThan(rolled.time - 1);
  expect(lifted.time).toBeLessThan(rolled.time - 1);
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
