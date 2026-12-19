import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Activity } from './activity.ts';
import { TUNING } from './bike.ts';
import { careerFinish, weeklyTour } from './career.ts';
import { DEFAULT_RIDE } from './mountain.ts';
import { buildTrail, trailById } from './park.ts';
import { Run } from './run.ts';
import { loadCareer, sponsorUnlocked } from './sponsors.ts';

const monday = Date.UTC(2027, 0, 4);
const week = 7 * 86400000;

beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
  vi.spyOn(Date, 'now').mockReturnValue(monday);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function atFinish(time: number, activity?: Activity) {
  const course = buildTrail(trailById(activity?.trail ?? 'b-line-rush')!);
  const run = new Run(course, TUNING, 2, 12, activity?.kind !== 'hardcore', { activity, condition: activity?.condition });
  run.over = true;
  run.bike.x = run.finishX;
  run.bike.time = time;
  return run;
}

it('keeps all stages fixed until the UTC boundary, including across calendar years', () => {
  for (let i = -5; i <= 52; i++) {
    const start = monday + i * week;
    const tour = weeklyTour(start);
    expect(weeklyTour(start + week - 1)).toEqual(tour);
    expect(weeklyTour(start - 1).week).not.toBe(tour.week);
    expect(new Set(tour.stages.map(s => s.trail)).size).toBe(3);
    for (const s of tour.stages) expect(trailById(s.trail)?.downhill).toBe(true);
  }
});

it('uses stage minima, never credits late or skipped stages and preserves last week’s stamp', () => {
  const { stages, gold } = weeklyTour(monday);
  const ride = (i: number, time: number) => careerFinish(atFinish(time, stages[i]!), DEFAULT_RIDE);
  ride(2, 20);
  expect(loadCareer().tour).toBeUndefined();
  ride(0, 32);
  ride(1, 40);
  expect(ride(2, gold - 70)).toContain('Silver');
  expect(loadCareer().stamps).not.toContain('cup');
  expect(ride(0, 30)).toContain(`Gold · ${gold}.000 s total`);
  for (const t of [31, 30, 29, 35, 28]) ride(0, t);
  expect(loadCareer().tour!.times).toEqual([28, 40, gold - 70]);
  vi.mocked(Date.now).mockReturnValue(monday + week);
  const next = weeklyTour(Date.now());
  careerFinish(atFinish(35, next.stages[0]!), DEFAULT_RIDE);
  ride(0, 24);
  const data = loadCareer();
  expect(data.tour).toEqual({ week: next.week, times: [35] });
  expect(data.stamps.filter(s => s === 'cup')).toHaveLength(1);
});

it('counts individual head-to-head results in rank order and only unlocks equipment on qualifying finishes', () => {
  for (let place = 1; place <= 6; place++) {
    const run = atFinish(37);
    for (const rival of run.rivals.slice(0, place - 1)) rival.run.over = true;
    run.crashes = 1;
    careerFinish(run, DEFAULT_RIDE);
    const results = Object.values(loadCareer().rivals);
    expect(results.reduce((sum, r) => sum + r.losses, 0)).toBe(place * (place - 1) / 2);
  }
  expect(loadCareer().rivals.Racer).toEqual({ wins: 1, losses: 5 });
  expect(loadCareer().rivals.Stylist).toEqual({ wins: 5, losses: 1 });
  careerFinish(atFinish(40), { ...DEFAULT_RIDE, practice: true });
  expect(sponsorUnlocked('pine')).toBe(false);
  careerFinish(atFinish(40), DEFAULT_RIDE);
  expect(sponsorUnlocked('pine')).toBe(true);
  expect(sponsorUnlocked('storm')).toBe(false);
});

it('counts a win against an eliminated rider but a loss against an earlier finisher', () => {
  const run = atFinish(40);
  const eliminated = run.rivals[0]!, finisher = run.rivals[1]!;
  eliminated.run.lives = 0;
  eliminated.run.over = finisher.run.over = true;
  finisher.x = run.finishX;
  careerFinish(run, DEFAULT_RIDE);
  expect(run.rank).toBe(2);
  const results = loadCareer().rivals;
  expect(results[eliminated.name]).toEqual({ wins: 1, losses: 0 });
  expect(results[finisher.name]).toEqual({ wins: 0, losses: 1 });
});

it('requires three distinct seasons rather than three finishes', () => {
  for (const time of [35, 34, 36]) {
    const race = atFinish(time, { kind: 'season', season: 'spring', trail: 'crank-it-up-rush', condition: 'rain' });
    careerFinish(race, DEFAULT_RIDE);
  }
  expect(sponsorUnlocked('storm')).toBe(true);
  careerFinish(atFinish(33, { kind: 'season', season: 'winter', trail: 'meadow-run', condition: 'overcast' }), DEFAULT_RIDE);
  expect(loadCareer().stamps).not.toContain('weather');
  careerFinish(atFinish(40, { kind: 'season', season: 'autumn', trail: 'b-line-rush', condition: 'golden' }), DEFAULT_RIDE);
  expect(loadCareer().stamps).toContain('weather');
  expect(loadCareer().best).toEqual({ spring: 34, winter: 33, autumn: 40 });
});

it('keeps solo records out of rivalries and never stamps a failed descent', () => {
  const activity: Activity = { kind: 'hardcore', trail: 'meadow-run' };
  const fail = atFinish(15, activity);
  fail.lives = 0;
  careerFinish(fail, DEFAULT_RIDE);
  expect(loadCareer().stamps).toEqual([]);
  for (const t of [38, 33, 40]) careerFinish(atFinish(t, activity), DEFAULT_RIDE);
  const data = loadCareer();
  expect(data.best['solo:meadow-run']).toBe(33);
  expect(data.stamps).toEqual(['peak']);
  expect(data.rivals).toEqual({});
});
