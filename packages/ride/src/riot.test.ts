import { expect, it } from 'vitest';
import { buildTrail, trailById } from './park.ts';
import { Run } from './run.ts';
import { wildControls } from './wild.ts';

const course = buildTrail(trailById('riot')!, undefined, 'sport');

function ride(run: Run, until: number, right: boolean) {
  const limit = run.bike.time + 50;
  while (run.bike.x < until && !run.crashes && run.bike.time < limit) run.step(wildControls(run, 15, 0, right));
  expect(run.bike.x).toBeGreaterThanOrEqual(until);
  expect(run.crashes).toBe(0);
}

it.each([[12, 110, 236], [814, 1000, 1105], [1635, 1844, 1984]])('splits riders independently at %i and rejoins on the same surface', (start, middle, end) => {
  const main = Run.solo(course, start), bypass = Run.solo(course, start);
  ride(bypass, middle, true);
  ride(main, middle, false);
  const side = bypass.line.plan.at(middle), direct = main.line.plan.at(middle);
  expect(Math.hypot(direct.x - side.x, direct.z - side.z)).toBeGreaterThan(10);
  expect(Math.abs(main.bike.ground.height(middle) - bypass.bike.ground.height(middle))).toBeGreaterThan(1);
  if (middle === 1844) {
    expect(main.bike.grounded).toBe(false);
    expect(bypass.bike.surface).toBe('wood');
  }
  ride(main, end, false);
  ride(bypass, end, true);
  expect(bypass.bike.ground).toBe(main.bike.ground);
  expect(bypass.bike.time).toBeGreaterThan(main.bike.time);
  if (middle === 1844) {
    const landing = main.bike.last!;
    expect(landing.clean).toBe(true);
    expect(landing.x - 1830).toBeGreaterThanOrEqual(50);
    expect(landing.x - 1830).toBeLessThanOrEqual(65);
  }
});

it('puts a fallen rider back before the fork with the direct line available', () => {
  const run = Run.solo(course, 1635);
  ride(run, 1730, true);
  while (!run.crashes && run.bike.time < 23) run.step({ ...wildControls(run, 15), steer: 1 });
  expect(run.crashes).toBe(1);
  while (run.rush!.wipeout && run.bike.time < 30) run.step(wildControls(run, 15));
  expect(run.bike.x).toBeLessThan(1670);
  expect(run.bike.ground).toBe(course.ground);
});
