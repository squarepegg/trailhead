import { describe, expect, it } from 'vitest';
import { COUNTDOWN, popGrade, resolveTrick, Run, trickFor } from './play.ts';

describe('popGrade', () => {
  it('rewards a press just before the lip and nothing late or missing', () => {
    expect(popGrade(0.05)).toBe('perfect');
    expect(popGrade(0.2)).toBe('good');
    expect(popGrade(0.5)).toBe('weak');
    expect(popGrade(-0.05)).toBe('weak');
    expect(popGrade(Infinity)).toBe('weak');
  });
});

describe('trickFor', () => {
  const none = { up: false, down: false, left: false, right: false };
  it('maps every arrow combination to a trick and none to a hop', () => {
    expect(trickFor(none)).toBe('hop');
    expect(trickFor({ ...none, up: true, right: true })).toBe('cork');
    expect(trickFor({ ...none, up: true, left: true })).toBe('sideflip');
    expect(trickFor({ ...none, up: true })).toBe('backflip');
    expect(trickFor({ ...none, left: true })).toBe('whip');
  });
});

describe('resolveTrick', () => {
  it('cases a trick on a weak pop and lets a hop through', () => {
    expect(resolveTrick('backflip', 'weak')).toBe('hop');
    expect(resolveTrick('backflip', 'good')).toBe('backflip');
    expect(resolveTrick('hop', 'weak')).toBe('hop');
  });
});

describe('Run', () => {
  it('holds the clock until the gate drops, then times the ride', () => {
    const run = new Run(30);
    run.tick(COUNTDOWN - 0.1);
    expect(run.phase).toBe('ready');
    expect(run.time).toBe(0);
    run.tick(0.2);
    expect(run.phase).toBe('running');
    run.tick(4);
    expect(run.time).toBeCloseTo(4);
  });

  it('scores better timing higher and halves a repeated trick', () => {
    const run = new Run(30);
    const a = run.land(0, 'backflip', 'backflip', 'perfect');
    const b = run.land(1, 'backflip', 'backflip', 'perfect');
    const c = run.land(2, 'spin', 'spin', 'good');
    expect(b.points).toBe(a.points / 2);
    expect(a.points).toBeGreaterThan(c.points);
    expect(run.score).toBe(a.points + b.points + c.points);
  });

  it('marks a cased trick and pays it as a weak hop', () => {
    const run = new Run(30);
    const hop = run.land(0, 'hop', 'hop', 'weak');
    const cased = run.land(1, 'cork', 'hop', 'weak');
    expect(cased.cased).toBe(true);
    expect(hop.cased).toBe(false);
    expect(cased.points).toBe(hop.points);
  });

  it('adds a bonus only for time under par on finish', () => {
    const fast = new Run(30);
    fast.tick(COUNTDOWN + 0.01);
    fast.tick(20);
    const slow = new Run(30);
    slow.tick(COUNTDOWN + 0.01);
    slow.tick(40);
    expect(fast.finish().timeBonus).toBeGreaterThan(0);
    expect(slow.finish().timeBonus).toBe(0);
  });
});
