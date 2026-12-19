import { describe, expect, it } from 'vitest';
import { overBudget, percentile, summarize, type Budget, type Raw } from './metrics.ts';

const budget: Budget = { p95: 25, p99: 35, workP95: 6, longTaskMax: 100, longTasks: 2, simRateMin: 0.95, heapGrowthMB: 20 };
const smooth = (n = 600): Raw => ({ frames: Array.from({ length: n }, () => 16.7), work: Array.from({ length: n }, () => 1), longTasks: [], tickRates: Array.from({ length: 30 }, () => 120), errors: 0, restarts: 0 });

describe('percentile', () => {
  it('is the nearest rank, and the ends for 0 and 1', () => {
    const s = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    expect([percentile(s, 0.5), percentile(s, 0.95), percentile(s, 1), percentile(s, 0)]).toEqual([5, 10, 10, 1]);
    expect(percentile([], 0.5)).toBeNaN();
  });
});

describe('perf soak stats and budget', () => {
  it('passes a smooth soak', () => {
    const s = summarize(smooth(), 10, 0.2);
    expect(s).toMatchObject({ frames: 600, fps: 60, p50: 16.7, p99: 16.7, workP95: 1, longTasks: 0, simRateMin: 1, heapGrowthMB: 0.2, stutters: 0 });
    expect(overBudget(s, budget)).toEqual([]);
  });

  it('counts a stutter and a slow sim, and says which budget each broke', () => {
    const raw = smooth();
    // Five frames of 120 ms (under 1 % of 600, so p99 stays low), each a long task, and a second of the sim at 100 ticks/s.
    for (let i = 0; i < 5; i++) {
      raw.frames[i * 100] = 120;
      raw.longTasks.push([i * 2000, 120]);
    }
    raw.tickRates[3] = 100;
    const s = summarize(raw, 10, 0);
    expect(s).toMatchObject({ stutters: 5, longTasks: 5, longTaskMax: 120, simRateMin: 0.83 });
    expect(overBudget(s, budget)).toEqual(['longest task 120 ms over 100', '5 long tasks over 2', 'the sim fell to 0.83x real time, under 0.95x']);
  });

  it('flags the tail: p95 and p99 of frame gaps, and the frame work of the game itself', () => {
    const raw = smooth();
    for (let i = 0; i < 60; i++) raw.frames[i] = 50;
    for (let i = 0; i < 40; i++) raw.work[i] = 9;
    const s = summarize(raw, 10, 0);
    expect(overBudget(s, budget)).toEqual(['p95 frame 50 ms over 25', 'p99 frame 50 ms over 35', 'p95 frame work 9 ms over 6']);
    expect(s.p95).toBe(50);
    expect(s.workP95).toBe(9);
  });

  it('checks only the limits a budget names, as the ci budget does', () => {
    // A software-rendered runner: 1.5 fps, long tasks and a slow sim, but no leak and no errors.
    const raw = smooth(45);
    raw.frames = raw.frames.map(() => 667);
    raw.longTasks = Array.from({ length: 40 }, (_, i): [number, number] => [i * 700, 680]);
    raw.tickRates = raw.tickRates.map(() => 18);
    const s = summarize(raw, 30, 0.3);
    expect(overBudget(s, { heapGrowthMB: 30 })).toEqual([]);
    expect(overBudget(s, budget)).toHaveLength(5);
    expect(overBudget(summarize(raw, 30, 31), { heapGrowthMB: 30 })).toEqual(['heap grew 31 MB over 30']);
    expect(overBudget(summarize({ ...raw, errors: 1 }, 30, 0), {})).toEqual(['1 errors on the page']);
    // The hook's own frame loop keeps counting frames even if the game never runs its frame callback.
    expect(overBudget(summarize({ ...raw, work: [] }, 30, 0), { heapGrowthMB: 30 })).toEqual(["the game's frame callback never ran"]);
  });

  it('fails a leak, any page error, and a soak that drew nothing', () => {
    const leak = overBudget(summarize(smooth(), 10, 55), budget);
    expect(leak).toEqual(['heap grew 55 MB over 20']);
    expect(overBudget(summarize({ ...smooth(), errors: 2 }, 10, 0), budget)).toEqual(['2 errors on the page']);
    const none = overBudget(summarize({ frames: [], work: [], longTasks: [], tickRates: [], errors: 0, restarts: 0 }, 10, 0), budget);
    expect(none[0]).toBe('no frames were drawn');
  });
});
