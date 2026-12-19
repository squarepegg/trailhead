import { describe, expect, it } from 'vitest';
import { NO_INPUT } from './bike.ts';
import type { Condition } from './mountain.ts';
import { buildTrail, DOWNHILL, trailById } from './park.ts';
import { Run } from './run.ts';
import { ridingWidth, rushBot } from './rush.ts';
import { rootsFor } from './tread.ts';

const rider = rushBot(15);
const racer = rushBot(17);

/** Approach the fork on the indicated shoulder, follow the widening tread,
 * then point back down the main line. Only uses keyboard inputs. */
function branch(run: Run, abandon = false) {
  const r = run.rush!, b = run.bike;
  const s = r.trail.secret!;
  const c = rider(run);
  if (b.x <= s.x0 - 28 || b.x >= s.x1 + 23) return c;
  const edge = ridingWidth(0, s.side, b.x + 3, r.trail);
  const aim = b.x < (abandon ? s.x0 : s.x1 - 1) ? s.side * Math.min(s.offset + 0.38, edge) : 0;
  const steer = aim - r.offset - r.heading * 3;
  c.steer = steer < -0.07 ? -1 : steer > 0.07 ? 1 : 0;
  if (b.x < s.x0 && b.speed > 12) c.brake = true;
  return c;
}

for (const trail of DOWNHILL) describe(trail.name, () => {
  const course = buildTrail(trailById(trail.id)!);

  it('lets a rider win from the back and the entire field finish', () => {
    const run = new Run(course);
    expect(run.rank).toBeGreaterThan(1);
    while (!run.over && run.bike.time < 90) run.step(racer(run));
    expect(run.over && !run.dead, run.lastCrash ?? '').toBe(true);
    expect(run.crashes).toBe(0);
    expect(run.rank).toBe(1);
    expect(run.rush!.secret).toBe(false);
    for (const { run: rival, bot } of run.rivals) {
      while (!rival.over && rival.bike.time < 100) rival.step(bot(rival));
      expect(rival.over && !rival.dead, rival.lastCrash ?? '').toBe(true);
    }
  });

  it('has enough run-in to restart at every checkpoint even after rain', () => {
    for (const [i, x] of course.checkpoints.entries()) {
      const end = course.checkpoints[i + 1] ?? course.ground.length - 5;
      const run = new Run(course, undefined, x, course.respawn![i], false, { condition: 'rain' });
      while (run.bike.x < end && !run.crashes && run.bike.time < 25) run.step(rider(run));
      expect(run.bike.x, `${x}: ${run.lastCrash}`).toBeGreaterThanOrEqual(end);
      expect(run.crashes).toBe(0);
    }
  });

  it('can take the hidden line from the last checkpoint and rejoin without washing out', () => {
    const s = trail.secret!;
    const i = course.checkpoints.findLastIndex(x => x < s.x0);
    const run = Run.solo(course, course.checkpoints[i], course.respawn![i]);
    while (run.bike.x < s.x1 + 26 && !run.crashes && run.bike.time < 20) run.step(branch(run));
    expect(run.rush!.secret, s.name).toBe(true);
    expect(run.bike.x, run.lastCrash ?? '').toBeGreaterThanOrEqual(s.x1 + 26);
    expect(run.crashes).toBe(0);
  });
});

it('lets a first-time rider pedal all the way through Meadow without assists, braking or jump timing', () => {
  const run = Run.solo(buildTrail(trailById('meadow-run')!));
  const pedal = { ...NO_INPUT, pedal: true };
  while (!run.over && run.bike.time < 60) run.step(pedal);
  expect(run.over && !run.dead).toBe(true);
  expect(run.crashes).toBe(0);
});

it('retains a finished discovery across retries but does not award a half-ridden branch', () => {
  const trail = trailById('meadow-run')!, s = trail.secret!;
  const run = new Run(buildTrail(trail), undefined, 2, 12, false, { practice: true });
  for (const abandon of [true, false]) {
    const crashes = run.crashes;
    while (run.bike.x < s.x0 && run.bike.time < 50) run.step(branch(run));
    expect(run.rush!.offset * s.side).toBeGreaterThanOrEqual(s.offset);
    while (run.bike.x < s.x1 && run.bike.time < 50) run.step(branch(run, abandon));
    // Stall before the next checkpoint. Riding across the wide meadow to
    // wash out on the opposite shoulder can reach the following gate.
    while (run.crashes === crashes && run.bike.time < 50) run.step({ ...NO_INPUT, brake: true });
    expect(run.crashes).toBe(crashes + 1);
    expect(run.bike.x).toBeLessThan(s.x0);
    expect(run.rush!.secret).toBe(!abandon);
  }
});

it('lets a rider roll Crank’s tables but punishes that same approach on the open gaps', () => {
  const roll = (id: string) => {
    const run = Run.solo(buildTrail(trailById(id)!));
    while (!run.over && !run.crashes && run.bike.time < 80) run.step({ ...rider(run), pump: false, tricks: NO_INPUT.tricks });
    return run;
  };
  const blue = roll('crank-it-up-rush');
  expect(blue.over && !blue.crashes).toBe(true);
  const gap = roll('dirt-merchant-rush');
  expect(gap.course.ground.casedAt(gap.bike.x)).toBe(true);
  expect(gap.crashes).toBe(1);
});

it('brakes harder on overcast dirt and gets kicked farther sideways by a wet root', () => {
  const trail = trailById('deadfall')!, course = buildTrail(trail);
  function cross(x: number, brake: boolean, condition: Condition) {
    const run = new Run(course, undefined, x, 16, false, { condition });
    while (run.bike.x < x + 4 && run.bike.time < 1) run.step({ ...NO_INPUT, brake });
    return run;
  }
  const dry = cross(2, true, 'bluebird').bike.speed;
  expect(cross(2, true, 'overcast').bike.speed).toBeLessThan(dry);
  expect(cross(2, true, 'rain').bike.speed).toBeGreaterThan(dry);
  const root = rootsFor(trail)[0]!.x;
  const wetKick = Math.abs(cross(root - 2, false, 'rain').rush!.offset);
  expect(wetKick).toBeGreaterThan(Math.abs(cross(root - 2, false, 'bluebird').rush!.offset));
});
