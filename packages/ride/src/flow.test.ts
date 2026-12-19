import { expect, it } from 'vitest';
import { mix } from './audio.ts';
import { NO_INPUT } from './bike.ts';
import { buildTrail } from './park.ts';
import { Run } from './run.ts';
import { A_LINE_RUSH, Rush, rushBot, TROUGH } from './rush.ts';
import { ROLLERS } from './tread.ts';

const course = buildTrail(A_LINE_RUSH);
const turn = course.plan.turns[0]!;
const first = course.features.find(f => f.lip !== undefined)!;
const rider = rushBot(15);

it('links a driven pair of rollers once, never for taps, a hop or a held crouch', () => {
  for (const x of [ROLLERS[1], ROLLERS[2]]) {
    const ride = (pump: (dx: number, tick: number) => boolean) => {
      const run = Run.solo(course, x - 5, 14);
      for (let i = 0; i < 300 && run.bike.x < x + 13 && !run.crashes; i++) {
        run.step({ ...NO_INPUT, pump: pump(run.bike.x - x, i) });
      }
      expect(run.bike.x).toBeGreaterThanOrEqual(x + 13);
      return run.flow;
    };
    expect(ride(dx => dx < 4.2 || (dx > 6 && dx < 10.2))).toMatchObject({ links: 1, last: 'PUMP' });
    expect(ride((_, i) => i % 2 === 0).links).toBe(0);
    expect(ride(dx => dx < 1.5).links).toBe(0);
    expect(ride(() => true).links).toBe(0);
  }
});

it('only links a loaded bank when the release drives through the exit', () => {
  for (const speed of [14, 15, 16]) {
    for (const release of [81, 93]) {
      const run = Run.solo(course, turn.x0, speed);
      while (run.bike.x < 104 && !run.crashes && run.bike.time < 5) {
        const x = run.bike.x;
        run.step({ ...NO_INPUT, steer: x > 72 ? -1 : 0, pump: x > 74 && x < release });
      }
      expect(run.bike.x).toBeGreaterThanOrEqual(104);
      expect(run.flow.last).toBe(release === 93 ? 'BERM' : '');
    }
  }
});

it('waits for the landing verdict and pays a scrub or a clean pop once, not both', () => {
  for (const scrub of [true, false]) {
    const run = Run.solo(course, turn.x1, 14);
    const release = scrub ? first.lip! + 1.5 : first.x0 + TROUGH + 1;
    while (!run.bike.landings && !run.crashes && run.bike.time < 8) {
      if (run.bike.landingPending) expect(run.flow.links).toBe(0);
      run.step({ ...rider(run), pump: run.bike.x < release });
    }
    expect(run.bike.last?.clean).toBe(true);
    expect(run.flow).toMatchObject({ links: 1, last: scrub ? 'SCRUB' : 'CLEAN' });
  }
});

it('loses the roller link on a missed transfer, even if the rider stays upright', () => {
  const run = Run.solo(course, 229, 16);
  while (run.bike.x < 248 && run.bike.time < 3) {
    run.step({ ...NO_INPUT, pedal: true, pump: run.bike.x < 238.2 });
  }
  expect(run.flow.links).toBe(1);
  while (!run.bike.landings && !run.crashes && run.bike.time < 10) run.step(rider(run));
  expect(run.bike.last?.clean).toBe(false);
  expect(run.crashes).toBe(0);
  expect(run.flow).toMatchObject({ links: 0, last: '', level: 0 });
});

it('breaks the streak on a stop or a washout without waiting for the remount', () => {
  for (const brake of [true, false]) {
    const run = Run.solo(course, ROLLERS[0] - 5, 14);
    while (run.bike.x < ROLLERS[0] + 10 && run.bike.time < 3) {
      run.step({ ...NO_INPUT, pump: run.bike.x < ROLLERS[0] + 4.2 });
    }
    expect(run.flow.links).toBe(1);
    while (run.bike.speed >= 6 && !run.crashes && run.bike.time < 10) run.step({ ...NO_INPUT, brake });
    if (brake) expect(run.bike.speed).toBeLessThan(6);
    else expect(run.lastCrash).toBe('washout');
    expect(run.flow).toMatchObject({ links: 0, last: '', level: 0 });
  }
});

it('reaches full flow on the fifth feature but keeps counting the line', () => {
  const run = Run.solo(course);
  const ride = rushBot(17);
  for (let n = 1; n <= 6; n++) {
    while (run.flow.links < n && !run.over && run.bike.time < 70) run.step(ride(run));
    expect(run.flow.links).toBe(n);
    expect(run.flow.level).toBe(Math.min(1, n / 5));
  }
});

it('builds the score and wind together, then clears both boosts on the reused mix', () => {
  const rush = new Rush();
  for (const speed of [8, 17, 25]) {
    const state = { surface: 'dirt' as const, speed, brake: false, rush };
    const plain = mix(state);
    const out = mix(state);
    for (const flow of [0.2, 0.4, 0.6, 0.8, 1]) {
      const { music, wind: { gain, freq } } = out;
      mix({ ...state, flow }, undefined, out);
      expect(out.music).toBeGreaterThan(music);
      expect(out.wind.gain).toBeGreaterThan(gain);
      expect(out.wind.freq).toBeGreaterThan(freq);
    }
    expect(mix(state, undefined, out)).toEqual(plain);
    expect(mix({ ...state, flow: 1, speed: 0 })).toMatchObject({ music: 0, wind: { gain: 0 } });
    expect(mix({ ...state, flow: 1, rush: null })).toEqual(mix({ ...state, rush: null }));
  }
  rush.crash();
  expect(mix({ rush, surface: 'air', speed: 20, brake: false, flow: 1 })).toMatchObject({ music: 0, wind: { gain: 0 } });
});
