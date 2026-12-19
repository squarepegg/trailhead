import { expect, it } from 'vitest';
import { DAY_MS } from '@viz/core';
import { runIn, ticket } from './agenda.ts';
import { EVENTS } from './mountain.ts';
import { buildTrail, DOWNHILL } from './park.ts';
import { Recorder, replay } from './replay.ts';
import { Run } from './run.ts';
import { A_LINE_RUSH, rushBot } from './rush.ts';
import { Lap } from './passport.ts';
import { NO_INPUT } from './bike.ts';

it('gives every rider the same assignments up to the last millisecond of each UTC day', () => {
  const trails = new Set(), events = new Set();
  for (let d = 0; d < 21; d++) {
    const utc = Date.UTC(2026, 11, 26) + d * DAY_MS;
    for (const kind of ['daily', 'event'] as const) {
      const a = ticket(kind, utc), b = ticket(kind, utc + DAY_MS - 1);
      expect([a.day, a.trail, a.condition, a.event, a.goal]).toEqual([b.day, b.trail, b.condition, b.event, b.goal]);
      expect(ticket(kind, utc + DAY_MS).trail).not.toBe(a.trail);
      if (kind === 'daily') trails.add(a.trail);
      else events.add(a.event);
    }
  }
  expect(trails).toEqual(new Set(DOWNHILL));
  expect(events).toEqual(new Set(EVENTS));
});

const record = (at: number) => new Recorder({ at, build: 'test', rider: 'test', source: 'park',
  course: { trail: A_LINE_RUSH.id, views: [], tune: {}, now: 0 } });

it('replays the recorded field and event instead of consulting today’s trail calendar', () => {
  for (const mode of [{ party: true }, ...EVENTS.map(event => ({ event }))]) {
    const run = new Run(buildTrail(A_LINE_RUSH), undefined, 2, 12, true, mode);
    const rec = record(2), ride = rushBot(15);
    while (rec.ticks < 600 && !run.over) rec.step(run, ride(run));
    const tape = rec.recording(run);
    expect(replay(tape).outcome).toEqual(tape.expect);
    expect(() => replay({ ...tape, run: { ...tape.run, practice: true, party: true } })).toThrow(/party/);
  }
});

it('regroups the party after each wipeout, even beyond the normal race life limit', () => {
  const run = new Run(buildTrail(A_LINE_RUSH), undefined, 2, 12, true, { party: true });
  for (let i = 0; i < 4; i++) {
    while (run.crashes === i && !run.over && run.bike.time < 35) run.step({ ...NO_INPUT, pedal: true, steer: 1 });
    while (run.rush!.wipeout && !run.over) run.step();
    expect(run.crashes).toBe(i + 1);
    expect(run.over).toBe(false);
    expect(run.rank).toBe(0);
    for (const r of run.rivals) expect(Math.abs(r.x - run.bike.x)).toBeLessThanOrEqual(20);
  }
});

it('times just the chosen section and stops there, including after rewinding across its entry', () => {
  const hill = buildTrail(A_LINE_RUSH);
  const sections = hill.stretches[0]!.sections;
  for (const [index, target] of sections.entries()) {
    const at = runIn(hill, index);
    const ride = rushBot(15);
    let run = new Run(hill, undefined, at, 12, true, { practice: true, section: index });
    let rec = record(at), lap = new Lap(hill, at);
    while (!run.over && run.bike.x < target.x0 + 3 && rec.ticks < 1200) rec.step(run, ride(run));
    ({ run, recorder: rec } = rec.rewind(run, rec.ticks, r => lap.tick(r)));
    let started = 0;
    while (!run.over && rec.ticks < 3600) {
      const x = run.bike.x, time = run.bike.time;
      rec.step(run, ride(run));
      lap.tick(run);
      if (index && x < target.x0 && run.bike.x >= target.x0) {
        started = time + (run.bike.time - time) * (target.x0 - x) / (run.bike.x - x);
      }
    }
    expect(run.over, target.label).toBe(true);
    expect(run.bike.x).toBeCloseTo(Math.min(target.x1, hill.ground.length - 5), 0);
    const split = lap.splits.find(s => s.index === index);
    expect(split?.time, target.label).toBeCloseTo(run.bike.time - started, 6);
    const tape = rec.recording(run);
    expect(replay(tape).outcome).toEqual(tape.expect);
  }
});
