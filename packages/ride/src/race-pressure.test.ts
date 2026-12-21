import { expect, it } from 'vitest';
import { MEADOW_RUN } from './downhill.ts';
import { buildTrail } from './park.ts';
import { Run } from './run.ts';
import { RacePressure } from './race-pressure.ts';

const course = buildTrail(MEADOW_RUN);

it('offers a measured shortcut comparison only after both routes, excluding crashes and other courses', () => {
  const race = new RacePressure();
  const branch = MEADOW_RUN.secret!;
  function attempt(shortcut: boolean, duration: number, crash = false) {
    const rider = Run.solo(course);
    race.reset();
    race.tick(at(rider, branch.x0 - 10, 10));
    const approach = race.cue;
    race.tick(at(rider, branch.x0, 11));
    rider.rush!.secret = shortcut;
    if (crash) rider.crashes++;
    race.tick(at(rider, branch.x1, 11 + duration));
    return approach;
  }
  expect(attempt(false, 1.6)).not.toContain('vs main');
  expect(attempt(true, 1.1, true)).not.toContain('vs main');
  expect(attempt(true, 1.4)).not.toContain('vs main');
  expect(attempt(false, 1.7)).toContain('-0.20 s vs main');
  const changed = Run.solo(buildTrail(MEADOW_RUN));
  race.tick(at(changed, branch.x0 - 10, 10));
  expect(race.cue).not.toContain('vs main');
});
function at(run: Run, x: number, time: number) {
  run.bike.x = x;
  run.bike.time = time;
  return run;
}

it('waits for both bikes and keeps first crossings through checkpoint retries', () => {
  const gate = course.stretches[0]!.sections[1]!.x0;
  for (const sign of [-1, 1]) {
    const p = new RacePressure(), rider = Run.solo(course), ghost = Run.solo(course);
    const first = sign < 0 ? rider : ghost, last = sign < 0 ? ghost : rider;
    p.tick(rider, ghost);
    at(first, gate, 1);
    at(last, gate - 2, 1);
    p.tick(rider, ghost);
    expect(p.split).toBeUndefined();
    at(first, gate - 4, 1.5);
    at(last, gate, 1.5);
    p.tick(rider, ghost);
    expect(p.split).toBe(sign * .5);
    expect(p.pass).toBe(sign);
    at(first, gate, 2);
    p.tick(rider, ghost);
    expect(p.split).toBe(sign * .5);
  }
});

it('times the Timber drop sector, not the overall gap, and clears comparisons without a matching ghost', () => {
  const p = new RacePressure(), rider = Run.solo(course), ghost = Run.solo(course);
  p.tick(at(rider, 30, 2), undefined);
  expect(p.cue).toMatch(/right.*22 m/i);
  expect(p.split).toBeUndefined();
  p.tick(at(rider, 40, 3), at(ghost, 52, 3));
  p.tick(at(rider, 52, 4), at(ghost, 60, 4));
  p.tick(at(rider, 72, 5), at(ghost, 76, 5));
  expect(p.sector).toBeUndefined();
  p.tick(at(rider, 76, 5.5), at(ghost, 81, 5.5));
  expect(p.sector).toBe(-.5);
  for (const other of [undefined, Run.solo(buildTrail(MEADOW_RUN))]) {
    p.tick(rider, other);
    expect(p.sector).toBeUndefined();
    expect(p.split).toBeUndefined();
  }
});
