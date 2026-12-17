import { DAY_MS, Demo, hash32, type ProjectView } from '@viz/core';
import { describe, expect, it } from 'vitest';
import { NO_INPUT } from './bike.ts';
import { coastBot, expertBot, pedalBot, type Bot } from './bots.ts';
import { buildCourse, DEMO_NOW } from './course.ts';
import { Run } from './run.ts';

const course = buildCourse(new Demo(DEMO_NOW).snapshot(DEMO_NOW), DEMO_NOW);

/** Ride a bot for at most `seconds` of sim time. */
function ride(bot: Bot, seconds: number): Run {
  const r = Run.solo(course);
  for (let i = 0; i < 120 * seconds && !r.over; i++) r.step(bot(r));
  return r;
}

describe('what skill is worth on a whole course', () => {
  // Every rider who stays on the bike takes about 413 s on the demo course (the fall line sets the pace): about 9% headroom.
  const T = 450;
  const finished = (r: Run) => r.over && !r.dead;
  const coast = ride(coastBot, T);
  const pedal = ride(pedalBot, T);
  const steady = ride(expertBot({ pumpTerrain: false, pop: false }), T);
  const pump = ride(expertBot({ pumpTerrain: true, pop: false }), T);
  const expert = ride(expertBot(), T);
  const trickster = ride(expertBot({ pumpTerrain: true, pop: true, tricks: true }), T);

  it('the whole course is one rideable line: a rider who does nothing gets down it without a crash', () => {
    // Every run is a line down its fall line with jumps sized for the rider who rolls in (`aline.ts`), so no input is the floor,
    // not a crash. The old send doubles that took the pedal rider out are gone.
    for (const r of [coast, pedal, steady]) expect([finished(r), r.crashes]).toEqual([true, 0]);
  });

  it('pumping and popping finish clean, and cost little on a line ridden at the speed it was built for', () => {
    // Every lip is ridden at its built speed, so pumping and popping add almost no air: on the demo course they come out within
    // about 5% of the safe rider, the expert a little under (it brakes before lips it would reach fast). Scoring them is open work.
    for (const r of [pump, expert]) expect([finished(r), r.crashes]).toEqual([true, 0]);
    expect(pump.score).toBeGreaterThan(steady.score * 0.95);
    expect(expert.score).toBeGreaterThan(steady.score * 0.9);
  });

  it('air tricks are where the score is: the trickster finishes clean and scores at least 4x the pedal-only rider', () => {
    // About 5.8x on the demo course.
    expect([finished(trickster), trickster.crashes]).toEqual([true, 0]);
    expect(trickster.score).toBeGreaterThanOrEqual(4 * pedal.score);
    expect(trickster.score).toBeGreaterThan(expert.score * 4);
  });
});

describe('every style of run, at its own grade, is rideable, and tricks are what score', () => {
  const now = 1_800_000_000_000;
  const view = (name: string, ageDays: number, idleDays: number, heat: number, events: number): ProjectView => ({
    path: `/${name}`, name, url: '', stage: 'climb', progress: 0, heat,
    firstSeen: now - ageDays * DAY_MS, lastTouched: now - idleDays * DAY_MS, hue: 100, size: 1, events,
  });
  const STYLES = ['flow', 'tech', 'send', 'woods'];
  /** The k-th repo name whose path hashes to this style. */
  const named = (style: string, k: number): string => {
    for (let i = 0, n = 0; ; i++) if (STYLES[hash32(`/r${i}`) % 4] === style && n++ === k) return `r${i}`;
  };

  const go = (c: ReturnType<typeof buildCourse>, bot: Bot) => {
    const r = Run.solo(c);
    for (let i = 0; i < 120 * 200 && !r.over; i++) r.step(bot(r));
    return r;
  };

  it('two dormant runs (the gentlest fall line, 10%): the safe rider, the expert and the trickster finish without a crash', () => {
    const c = buildCourse([view(named('tech', 2), 400, 200, 0, 1), view(named('flow', 2), 300, 120, 0, 1)], now);
    expect(c.stretches.every((s) => s.dormant)).toBe(true);
    const steady = go(c, expertBot({ pumpTerrain: false, pop: false }));
    const expert = go(c, expertBot());
    const trickster = go(c, expertBot({ pumpTerrain: true, pop: true, tricks: true }));
    expect([finishedClean(steady), finishedClean(expert), finishedClean(trickster)]).toEqual([true, true, true]);
    expect(trickster.score).toBeGreaterThan(steady.score * 3);
  });

  for (const style of STYLES) {
    it(`two ${style} runs, hot and fresh: the safe rider, the expert and the trickster finish without a crash, and tricks score 3x`, () => {
      const c = buildCourse([view(named(style, 0), 90, 1, 9, 40), view(named(style, 1), 60, 3, 2, 5)], now);
      const steady = go(c, expertBot({ pumpTerrain: false, pop: false }));
      const expert = go(c, expertBot());
      const trickster = go(c, expertBot({ pumpTerrain: true, pop: true, tricks: true }));
      expect([finishedClean(steady), finishedClean(expert), finishedClean(trickster)]).toEqual([true, true, true]);
      // Pumping and popping are worth little on a line built for its speed (the expert comes out at 0.96x to 1.02x the safe rider);
      // tricks are worth about 5.4x to 6x.
      expect(expert.score).toBeGreaterThan(steady.score * 0.85);
      expect(trickster.score).toBeGreaterThan(steady.score * 3);
    });
  }
});

function finishedClean(r: Run): boolean {
  return r.over && !r.dead && r.crashes === 0;
}

describe('run consequences', () => {
  it('a crash costs a life and respawns; the third crash ends the run with no respawn', () => {
    const r = Run.solo(course);
    const crash = () => {
      r.bike.flow = 1;
      r.bike.crashed = true;
      r.step(NO_INPUT);
      expect(r.bike.flow).toBe(0);
    };
    crash();
    expect(r.lives).toBe(2);
    expect(r.over).toBe(false);
    expect(r.bike.crashed).toBe(false);
    crash();
    expect(r.lives).toBe(1);
    crash();
    expect(r.lives).toBe(0);
    expect(r.over).toBe(true);
    expect(r.dead).toBe(true);
    const x = r.bike.x;
    r.step(NO_INPUT);
    expect(r.bike.x).toBe(x);
  });

  it.each([1, 2])('falling into a pit clears flow with %i lives left', (lives) => {
    const r = Run.solo(course);
    r.lives = lives;
    r.bike.flow = 0.8;
    const pit = course.ground.pits[0]!;
    const mid = (pit.x0 + pit.x1) / 2;
    Object.assign(r.bike, { x: mid, y: course.ground.height(mid) + 0.5, vx: 0, vy: 0 });
    for (let i = 0; i < 120 * 3 && r.crashes === 0; i++) r.step(NO_INPUT);
    expect(r.crashes).toBe(1);
    expect(r.lastCrash).toBe('fell');
    expect(r.bike.flow).toBe(0);
    expect(r.dead).toBe(lives === 1);
    if (!r.dead) expect(r.bike.x).toBeLessThan(pit.x0);
  });

  it.each([1, 2])('stalling clears flow with %i lives left', (lives) => {
    const r = Run.solo(course);
    r.lives = lives;
    r.bike.flow = 0.5;
    for (let i = 0; i < 120 * 3 && r.crashes === 0; i++) {
      Object.assign(r.bike, { vx: 0, vy: 0 });
      r.step(NO_INPUT);
    }
    expect(r.crashes).toBe(1);
    expect(r.lastCrash).toBe('stalled');
    expect(r.bike.flow).toBe(0);
    expect(r.dead).toBe(lives === 1);
  });
});
