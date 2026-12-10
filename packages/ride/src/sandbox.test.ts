import { describe, expect, it } from 'vitest';
import { Bike, NO_INPUT, STEP, type Controls } from './bike.ts';
import { Run } from './run.ts';
import { buildSandbox, SANDBOX } from './sandbox.ts';
import { extremumNear, Telemetry, timingCurve } from './telemetry.ts';
import { S0 } from './chunks.ts';

const course = buildSandbox();
const A0 = SANDBOX.leadIn;
const A1 = A0 + SANDBOX.aRolls * SANDBOX.aRoll;

describe('stroke pedalling', () => {
  const dv = (speed: number, strength: number) => {
    const g = buildSandbox().ground;
    const b = new Bike(g, undefined, 2, speed);
    // Same bike, same terrain, with and without one stroke: the difference is the stroke.
    const twin = new Bike(g, undefined, 2, speed);
    for (let i = 0; i < 120; i++) {
      b.step({ ...NO_INPUT, stroke: i === 0 ? strength : 0 });
      twin.step(NO_INPUT);
    }
    return b.speed - twin.speed;
  };

  it('a stroke speeds you up, in proportion to its strength', () => {
    expect(dv(6, 1)).toBeGreaterThan(0.2);
    expect(dv(6, 0)).toBe(0);
    expect(dv(6, 0.5)).toBeGreaterThan(dv(6, 0.25));
    expect(dv(6, 0.5)).toBeLessThan(dv(6, 1));
  });

  it('a stroke is worth less the faster you already go', () => {
    expect(dv(5, 1)).toBeGreaterThan(dv(10, 1));
    expect(dv(10, 1)).toBeGreaterThan(dv(14, 1));
  });
});

describe('the pump-track course', () => {
  it('is one lap of rollers with no stretches, so no rivals or billboards', () => {
    expect(course.stretches).toEqual([]);
    expect(course.checkpoints).toEqual([0]);
    expect(course.features.filter((f) => f.kind === 'rollers')).toHaveLength(2);
    expect(course.ground.length).toBeGreaterThan(SANDBOX.leadIn + 150);
  });

  it('can be finished by rolling, so a first-time rider is never stuck', () => {
    const r = new Run(course, undefined, 2, SANDBOX.startSpeed);
    for (let i = 0; i < 120 * 60 && !r.over && r.crashes === 0; i++) r.step(NO_INPUT);
    expect(r.crashes).toBe(0);
    expect(r.over).toBe(true);
  });
});

/** Run a lap holding pump for `[from, to)` metres of each 14 m roller of section A, pedalling by hold. */
function lap(window: [number, number] | null, tel?: Telemetry): { time: number; run: Run } {
  const run = new Run(course, undefined, 2, SANDBOX.startSpeed);
  tel?.beginLap('hold', 0);
  let t = 0;
  while (!run.over && run.crashes === 0 && t < 120 * 90) {
    const b = run.bike;
    const ph = (b.x - A0) % SANDBOX.aRoll;
    const c: Controls = { ...NO_INPUT, pedal: true, pump: window !== null && b.x >= A0 && b.x < A1 && ph >= window[0] && ph < window[1] };
    run.step(c);
    t++;
    tel?.tick(run, c, t * STEP);
  }
  return { time: t * STEP, run };
}

describe('timing is the skill', () => {
  const none = lap(null).time;

  it('loading over the crest and pushing into the trough beats not pumping by over a second', () => {
    expect(none - lap([4, 12]).time).toBeGreaterThan(1);
  });

  it('pumping at the wrong moment is worse than not pumping at all', () => {
    expect(lap([0, 3]).time).toBeGreaterThan(none + 0.5);
  });
});

describe('telemetry', () => {
  it('finds the nearest trough and crest relative to the baseline slope', () => {
    const g = course.ground;
    // Section A rollers: crest 7 m and trough 14 m into each 14 m roller.
    expect(extremumNear(g, A0 + 13, 'min', -8, 12, S0)).toBeCloseTo(1, 0);
    expect(extremumNear(g, A0 + 6, 'max', -8, 12, S0)).toBeCloseTo(1, 0);
  });

  it('records one pump cycle per press, with where the release fell relative to the trough', () => {
    const good = new Telemetry();
    lap([4, 12], good);
    const bad = new Telemetry();
    lap([0, 3], bad);
    expect(good.cycles.length).toBeGreaterThan(4);
    for (const c of [...good.cycles, ...bad.cycles]) expect(Number.isFinite(c.gain)).toBe(true);
    // The good laps release shortly before the trough (it is ahead), the bad ones just after one (it is behind).
    const med = (t: Telemetry) => [...t.cycles].map((c) => c.release ?? 99).sort((a, b) => a - b)[Math.floor(t.cycles.length / 2)]!;
    expect(med(good)).toBeGreaterThan(0);
    expect(med(good)).toBeLessThan(3.5);
    expect(med(bad)).toBeLessThan(0);
  });

  it('counts strokes, pumps and presses per lap and reports the first input time', () => {
    const tel = new Telemetry();
    const run = new Run(course, undefined, 2, SANDBOX.startSpeed);
    tel.beginLap('tap', 10);
    const script: Controls[] = [NO_INPUT, { ...NO_INPUT, stroke: 1 }, NO_INPUT, { ...NO_INPUT, pump: true }, { ...NO_INPUT, pump: true }, NO_INPUT, { ...NO_INPUT, stroke: 0.5 }];
    script.forEach((c, i) => {
      run.step(c);
      tel.tick(run, c, 10 + (i + 1) * STEP);
    });
    const lap1 = tel.endLap('restart', run, 10 + script.length * STEP);
    expect(lap1.strokes).toBe(2);
    expect(lap1.pumps).toBe(1);
    expect(lap1.presses).toBe(3);
    expect(lap1.firstInput).toBeCloseTo(2 * STEP, 6);
    expect(tel.summary().modes.tap?.restarts).toBe(1);
  });

  it('bins the timing curve by release distance', () => {
    const bins = timingCurve([
      { mode: 'hold', t: 0, hold: 0.3, release: 0.5, load: 0, airborne: false, gain: 1 },
      { mode: 'hold', t: 1, hold: 0.3, release: 0.9, load: 0, airborne: false, gain: 3 },
      { mode: 'hold', t: 2, hold: 0.3, release: -5, load: 0, airborne: false, gain: -1 },
      { mode: 'hold', t: 3, hold: 0.3, release: null, load: 0, airborne: false, gain: 9 },
    ]);
    expect(bins).toEqual([
      { at: -5, n: 1, meanGain: -1 },
      { at: 1, n: 2, meanGain: 2 },
    ]);
  });
});
