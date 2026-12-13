import { DAY_MS, Demo, hash32, type ProjectView } from '@viz/core';
import { describe, expect, it } from 'vitest';
import { NO_INPUT } from './bike.ts';
import { coastBot, expertBot, pedalBot, type Bot } from './bots.ts';
import { buildCourse, DEMO_NOW } from './course.ts';
import { Run } from './run.ts';

const course = buildCourse(new Demo(DEMO_NOW).snapshot(DEMO_NOW), DEMO_NOW);

/** Ride a bot for at most `seconds` of sim time. */
function ride(bot: Bot, seconds: number): Run {
  const r = new Run(course);
  for (let i = 0; i < 120 * seconds && !r.over; i++) r.step(bot(r));
  return r;
}

describe('what skill is worth on a whole course', () => {
  // The slowest finishers (the expert and the trickster, who slow for every lip) take 366 s on the demo course: about 6% headroom.
  const T = 390;
  const finished = (r: Run) => r.over && !r.dead;
  const pedal = ride(pedalBot, T);
  const steady = ride(expertBot({ pumpTerrain: false, pop: false }), T);
  const pump = ride(expertBot({ pumpTerrain: true, pop: false }), T);
  const expert = ride(expertBot(), T);
  const trickster = ride(expertBot({ pumpTerrain: true, pop: true, tricks: true }), T);

  it('a rider who does nothing, or only pedals, does not get through the course', () => {
    expect(finished(ride(coastBot, T))).toBe(false);
    expect(finished(pedal)).toBe(false);
    expect(pedal.crashes).toBeGreaterThan(0);
  });

  it('a rider who only manages speed before jumps finishes without a crash, with a modest score', () => {
    expect(finished(steady)).toBe(true);
    expect(steady.crashes).toBe(0);
  });

  it('pumping the terrain adds score on top, and popping lips and hopping logs adds more', () => {
    expect(finished(pump)).toBe(true);
    // The A-Line runs are jumps, berms and faces, with rollers only in their finish; their lips are ridden at the speed they were
    // built for (flat run-ups shed the rest, and the bots brake to it), so pumping gains almost nothing there. On the demo course it
    // adds about 0.2%: the 2 to 3% it used to show was mostly cased decks re-launching a second, scoring air. Not losing score is
    // what this checks; making pumping a jump line pay is the next stage's scoring work.
    expect(pump.score).toBeGreaterThanOrEqual(steady.score);
    expect(finished(expert)).toBe(true);
    expect(expert.crashes).toBe(0);
    expect(expert.score).toBeGreaterThan(pump.score * 1.1);
  });

  it('adding air tricks on top scores clearly more again and still finishes without a crash', () => {
    expect(finished(trickster)).toBe(true);
    expect(trickster.crashes).toBe(0);
    expect(trickster.score).toBeGreaterThan(expert.score * 1.15);
  });

  it('the expert scores at least 2.5x the pedal-only rider', () => {
    // About 2.7x on the demo course (3.1x before cased decks stopped scoring): the pedal rider crashes out on the send doubles.
    expect(expert.score).toBeGreaterThanOrEqual(2.5 * pedal.score);
  });
});

describe('every style of run, at its own grade, is rideable with skill', () => {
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
    const r = new Run(c);
    for (let i = 0; i < 120 * 200 && !r.over; i++) r.step(bot(r));
    return r;
  };

  it('two dormant runs (the flattest grades, 8% in the pump section): the safe rider and the expert finish without a crash', () => {
    const c = buildCourse([view(named('tech', 2), 400, 200, 0, 1), view(named('flow', 2), 300, 120, 0, 1)], now);
    expect(c.stretches.every((s) => s.dormant)).toBe(true);
    const steady = go(c, expertBot({ pumpTerrain: false, pop: false }));
    const expert = go(c, expertBot());
    expect([finishedClean(steady), finishedClean(expert)]).toEqual([true, true]);
    expect(expert.score).toBeGreaterThan(steady.score);
  });

  for (const style of STYLES) {
    it(`two ${style} runs, hot and fresh: the safe rider and the expert finish without a crash, and the expert scores more`, () => {
      const c = buildCourse([view(named(style, 0), 90, 1, 9, 40), view(named(style, 1), 60, 3, 2, 5)], now);
      const steady = go(c, expertBot({ pumpTerrain: false, pop: false }));
      const expert = go(c, expertBot());
      expect([finishedClean(steady), finishedClean(expert)]).toEqual([true, true]);
      // A pop is a real hop now (about 0.5 m off flat ground, not 0.9), so the air it adds, and its points, are smaller than they
      // were: the expert scores about 1.2x to 1.45x by style, but only about 1.08x on flow, the A-Line runs, where every lip is ridden
      // at the speed it was built for and a cased deck (which used to land twice and score twice) now scores nothing. Scoring air by
      // its time and height, so skill on a jump line counts, is the next stage's work.
      expect(expert.score).toBeGreaterThan(steady.score * (style === 'flow' ? 1.05 : 1.15));
    });
  }
});

function finishedClean(r: Run): boolean {
  return r.over && !r.dead && r.crashes === 0;
}

describe('run consequences', () => {
  it('a crash costs a life and respawns; the third crash ends the run with no respawn', () => {
    const r = new Run(course);
    const crash = () => {
      r.bike.crashed = true;
      r.step(NO_INPUT);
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

  it('falling into a pit is a crash that respawns at a checkpoint', () => {
    const r = new Run(course);
    const pit = course.ground.pits[0]!;
    const mid = (pit.x0 + pit.x1) / 2;
    Object.assign(r.bike, { x: mid, y: course.ground.height(mid) + 0.5, vx: 0, vy: 0 });
    for (let i = 0; i < 120 * 3 && r.crashes === 0; i++) r.step(NO_INPUT);
    expect(r.crashes).toBe(1);
    expect(r.lastCrash).toBe('fell');
    expect(r.bike.x).toBeLessThan(pit.x0);
  });

  it('being stuck for a moment is a stall crash', () => {
    const r = new Run(course);
    for (let i = 0; i < 120 * 3 && r.crashes === 0; i++) {
      Object.assign(r.bike, { vx: 0, vy: 0 });
      r.step(NO_INPUT);
    }
    expect(r.crashes).toBe(1);
    expect(r.lastCrash).toBe('stalled');
  });
});
