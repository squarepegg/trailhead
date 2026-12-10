import { Demo } from '@viz/core';
import { describe, expect, it } from 'vitest';
import { NO_INPUT } from './bike.ts';
import { coastBot, expertBot, pedalBot, type Bot } from './bots.ts';
import { buildCourse } from './course.ts';
import { Run } from './run.ts';

const course = buildCourse(new Demo().snapshot());

/** Ride a bot for at most `seconds` of sim time. */
function ride(bot: Bot, seconds: number): Run {
  const r = new Run(course);
  for (let i = 0; i < 120 * seconds && !r.over; i++) r.step(bot(r));
  return r;
}

describe('what skill is worth on a whole course', () => {
  const T = 260;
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
    expect(pump.score).toBeGreaterThan(steady.score * 1.15);
    expect(finished(expert)).toBe(true);
    expect(expert.crashes).toBe(0);
    expect(expert.score).toBeGreaterThan(pump.score * 1.2);
  });

  it('adding air tricks on top scores clearly more again and still finishes without a crash', () => {
    expect(finished(trickster)).toBe(true);
    expect(trickster.crashes).toBe(0);
    expect(trickster.score).toBeGreaterThan(expert.score * 1.15);
  });

  it('the expert scores at least 3x the pedal-only rider', () => {
    expect(expert.score).toBeGreaterThanOrEqual(3 * pedal.score);
  });
});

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
