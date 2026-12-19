import { expect, it } from 'vitest';
import { analyse, atDistance, splits } from './analysis-data.ts';
import { NO_INPUT, STEP } from './bike.ts';
import { factory } from './bikes.ts';
import { leagueCourse } from './league-course.ts';
import { entry, newBoard, stagger } from './league-grid.ts';
import { buildTrail } from './park.ts';
import { Recorder } from './replay.ts';
import { Run } from './run.ts';
import { A_LINE_RUSH, rushBot } from './rush.ts';
import { set, snapshot } from './tunables.ts';

const course = buildTrail(A_LINE_RUSH);
function recorder(at = 2, trail = A_LINE_RUSH.id) {
  return new Recorder({ build: 'test', rider: 'tester', source: 'park', at, course: { trail, now: 0, tune: {}, views: [] } });
}

it('keeps the pursuit grid lane and start delay before the rider rolls', () => {
  const board = newBoard();
  board.pursuit.push([1, 0, 2, 3, 4, 5]);
  const heat = entry(board, 'pursuit');
  const run = new Run(leagueCourse(heat)), rec = recorder(2, heat.trail);
  const lane = run.rush!.offset, hold = Math.round(stagger / STEP);
  for (let i = 0; i < hold + 10; i++) rec.step(run, { ...NO_INPUT, pedal: true });
  const { ride } = analyse(rec.recording(run));
  expect(ride.frames[hold]).toMatchObject({ x: 2, offset: lane });
  expect(ride.frames[hold + 1]!.x).toBeGreaterThan(2);
  expect(ride.frames.at(-1)!.x).toBe(run.bike.x);
});

it('rebuilds both riders with their own setup and controls and leaves the live tune alone', () => {
  const a = Run.solo(course), b = new Run(course, undefined, 2, 12, false, { setup: factory('hardtail') });
  const own = recorder(), other = recorder();
  for (let i = 0; i < 240; i++) {
    own.step(a, { ...NO_INPUT, front: i >= 4 && i < 20, pump: i >= 32 && i < 57 });
    other.step(b, { ...NO_INPUT, pedal: true, steer: i < 20 ? 1 : 0 });
  }
  const tape = own.recording(a);
  const before = snapshot();
  try {
    set({ TUNING: { gravity: 7.5 } });
    const { ride, ghost } = analyse(tape, { setup: b.setup, condition: b.condition, inputs: other.recording(b).inputs });
    expect(ride.markers.map(m => [m.action, m.at.tick])).toEqual([['Brake', 4], ['Compress', 32], ['Release', 57]]);
    expect(ghost!.frames.at(-1)).toMatchObject({ x: b.bike.x, y: b.bike.y, offset: b.rush!.offset });
    expect(ride.frames.at(-1)).toMatchObject({ x: a.bike.x, y: a.bike.y, offset: a.rush!.offset });
    const end = Math.min(a.bike.x, b.bike.x);
    const gap = atDistance(ride, end)!.time - atDistance(ghost!, end)!.time;
    expect(gap).toBeGreaterThan(0);
    expect(splits(ride, ghost!).reduce((sum, s) => sum + s.change, 0)).toBeCloseTo(gap, 10);
    expect(snapshot().TUNING!.gravity).toBe(7.5);
    expect(() => analyse({ ...tape, expect: { ...tape.expect!, time: 0 } })).toThrow(/no longer matches/);
    expect(snapshot().TUNING!.gravity).toBe(7.5);
  } finally {
    set({}, before);
  }
});

it('uses the true first crossing before and after a checkpoint retry, including the entire wipeout cost', () => {
  const run = Run.solo(course), rec = recorder(), bot = rushBot(15);
  while (!run.crashes && rec.ticks < 300) rec.step(run, { ...NO_INPUT, pedal: true, steer: 1 });
  const target = run.bike.x + 5;
  while (!run.over && run.bike.x < target && rec.ticks < 1200) rec.step(run, bot(run));
  expect(run.bike.x).toBeGreaterThanOrEqual(target);
  const { ride } = analyse(rec.recording(run));
  const crash = ride.incidents[0]!.at;
  expect(atDistance(ride, crash.x)!.tick).toBeLessThanOrEqual(crash.tick);
  expect(atDistance(ride, crash.x + 0.02)!.time).toBeGreaterThan(crash.time + 1);
  for (let x = 2.05; x < run.bike.x; x += 0.23) {
    const crossing = ride.frames.find(f => f.x >= x)!;
    const previous = ride.frames[crossing.tick - 1]!;
    const expected = previous.time + (x - previous.x) * STEP / (crossing.x - previous.x);
    expect(atDistance(ride, x)!.time).toBeCloseTo(expected, 9);
  }
  expect(atDistance(ride, run.bike.x + 1)).toBeUndefined();
});

it('locates a sketchy landing at first contact, not when the ride-away timer finally scores it', () => {
  const start = course.plan.turns[0]!.x1, bot = rushBot(15);
  const run = Run.solo(course, start, 14), rec = recorder(start);
  while (!run.bike.landings && !run.crashes && rec.ticks < 1200) rec.step(run, { ...bot(run), lean: 0 });
  const { ride } = analyse(rec.recording(run));
  const contact = ride.incidents[0]!;
  expect(contact.at.x).toBe(run.bike.last!.x);
  expect(contact.at.impact).toBeGreaterThan(0);
  expect(run.bike.time - contact.at.time).toBeCloseTo(0.4, 1);
});
