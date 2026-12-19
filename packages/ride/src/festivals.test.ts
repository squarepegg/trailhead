import { expect, it } from 'vitest';
import type { Contest } from './activity.ts';
import { NO_INPUT, type Controls } from './bike.ts';
import { contestCourse, Festival } from './festivals.ts';
import { Run } from './run.ts';
import type { TrickId } from './tricks.ts';

/** A rider rolling the lip, tapping early in flight and pointing the front
 * wheel down as the bike falls. No score injection or forced finishes. */
function ride(kind: Contest, routine: readonly TrickId[][], stopAfterLanding = false): Run {
  const run = Run.solo(contestCourse(kind));
  const b = run.bike;
  const controls: Controls = { ...NO_INPUT, pedal: true };
  while (!run.over && b.time < 60 && !(stopAfterLanding && run.freestyle.seq)) {
    controls.lean = b.vy < 0 && b.airTime > 0.2 && b.angle > -0.32 ? 1 : 0;
    const move = routine[b.landings];
    const tap = b.airTime > 0.17 && b.airTime < 0.2 ? move?.[0]
      : b.airTime > 0.66 && b.airTime < 0.69 ? move?.[1] : undefined;
    controls.tricks = tap ? { ...NO_INPUT.tricks, [tap]: true } : NO_INPUT.tricks;
    run.step(controls);
  }
  expect(run.crashes).toBe(0);
  expect(run.over).toBe(!stopAfterLanding);
  expect(run.freestyle.banks.map(bank => bank.names.length)).toEqual(routine.map(move => move.length));
  return run;
}

it('keeps the best of five, rejecting a higher-scoring jump forfeited before the finish', () => {
  const contest = new Festival('best-trick');
  const whip = ride('best-trick', [['whip']]);
  const aborted = ride('best-trick', [['whip', 'barspin']], true);
  expect(aborted.freestyle.total).toBeGreaterThan(whip.freestyle.total);
  contest.finish(whip);
  contest.finish(aborted);
  for (let i = 0; i < 2; i++) contest.finish(Run.solo(contestCourse('best-trick')));
  expect(contest.done).toBe(false);
  const result = contest.finish(ride('best-trick', [['kick']]));
  expect(contest.done).toBe(true);
  expect(result).toContain(`Best: WHIP · ${whip.freestyle.total} pts`);
  expect(contest.finish(aborted)).toBe(result);
});

it('scores a more varied slopestyle line higher and keeps it over a weaker second run', () => {
  const contest = new Festival('slopestyle');
  const varied = ride('slopestyle', [['barspin'], ['kick'], ['whip']]);
  const repeated = ride('slopestyle', [['barspin'], ['barspin'], ['barspin']]);
  const best = Number(contest.finish(varied).match(/Best (\d+)\/100/)![1]);
  const low = Number(new Festival('slopestyle').finish(repeated).match(/Best (\d+)\/100/)![1]);
  expect(best).toBeGreaterThan(low);
  expect(contest.done).toBe(false);
  expect(contest.finish(repeated)).toContain(`Best ${best}/100`);
  expect(contest.done).toBe(true);
});

it('counts distinct moves in Style Jam rather than laps, repeats or elapsed seconds', () => {
  const lap = ride('jam', [['kick'], ['kick'], ['barspin'], ['kick']]);
  const result = new Festival('jam').finish(lap);
  expect(result).toContain('2 distinct moves');
  expect(result).toContain(`${Math.max(...lap.freestyle.banks.map(b => b.points))} pts`);
});

it('keeps the same BIKE call after a miss, and allows a win with three letters', () => {
  const contest = new Festival('bike');
  const can = ride('bike', [['kick']]);
  contest.finish(can);
  expect(contest.objective).toContain('BARSPIN');
  contest.finish(ride('bike', [['barspin']]));
  contest.finish(can);
  const whip = ride('bike', [['whip']]);
  contest.finish(whip);
  // Neither a partial match nor a reversed sequence copies the call.
  contest.finish(can);
  contest.finish(ride('bike', [['barspin', 'kick']]));
  expect(contest.objective).toContain('BIK');
  expect(contest.objective).toContain('CAN-CAN + BARSPIN');
  contest.finish(ride('bike', [['kick', 'barspin']]));
  expect(contest.done).toBe(false);
  expect(contest.finish(ride('bike', [['whip', 'barspin']]))).toContain('You win');
  expect(contest.done).toBe(true);
});

it('spells BIKE on four restarts, even if the rider landed the call before quitting', () => {
  const contest = new Festival('bike');
  for (let i = 0; i < 3; i++) contest.finish(Run.solo(contestCourse('bike')));
  expect(contest.done).toBe(false);
  expect(contest.finish(ride('bike', [['barspin']], true))).toContain('0/5 copied · BIKE');
  expect(contest.done).toBe(true);
});
