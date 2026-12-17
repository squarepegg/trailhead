import { describe, expect, it } from 'vitest';
import { COURSES } from './courses.ts';
import { EXPERT } from '../src/bots.ts';
import { EXPERT_SPREAD, expertTuning, fuzzParams, PERSONAS, SKILLS } from './personas.ts';
import { jobs, type Row } from './run.ts';
import { diff, summarize } from './stats.ts';

const row = (o: Partial<Row>): Row => ({ key: 'k', kind: 'persona', trail: 't', bot: 'player', seed: 0, finished: true, crashes: 0, causes: [], where: [], seconds: 100, top: 20, air: 10, longestAir: 1, clean: 5, landings: 5, points: 400, flips: 0, sketchy: 0, maxCombo: 5, trickLandings: 0, tricks: {}, score: 5000, ...o });

describe('sweep jobs', () => {
  it('give the same players for the same seeds, within the ranges', () => {
    expect(fuzzParams(3)).toEqual(fuzzParams(3));
    for (let s = 0; s < 200; s++) {
      const p = fuzzParams(s);
      expect(p.pumpTo).toBeLessThanOrEqual(p.pumpFrom);
      expect(p.brakeRange).toBeGreaterThanOrEqual(0);
    }
    expect(new Set(jobs([{ id: 'a', fuzz: 5, expertFuzz: 3 }, { id: 'b', fuzz: 2, expertFuzz: 1 }]).map((j) => j.key)).size).toBe(jobs([{ id: 'a', fuzz: 5, expertFuzz: 3 }, { id: 'b', fuzz: 2, expertFuzz: 1 }]).length);
  });
});

describe('expert fuzz', () => {
  it('scales every EXPERT number by its own factor within the spread, the same for the same seed, and keeps the release inside the window', () => {
    expect(expertTuning(7)).toEqual(expertTuning(7));
    expect(expertTuning(7).tuning).not.toEqual(expertTuning(8).tuning);
    let pulledIn = 0;
    for (let seed = 0; seed < 300; seed++) {
      const { tuning, factors } = expertTuning(seed);
      // The recorded factor is the one ridden, also when the release was pulled inside the window.
      expect(Math.abs(tuning.popRelease - EXPERT.popRelease * factors.popRelease!)).toBeLessThan(0.001);
      if (tuning.popRelease === Math.round((tuning.popWindow - 0.05) * 1000) / 1000) pulledIn++;
      expect(Object.keys(factors).sort()).toEqual(Object.keys(EXPERT).sort());
      for (const [k, f] of Object.entries(factors)) {
        expect(f).toBeGreaterThanOrEqual(1 - EXPERT_SPREAD - 0.005);
        expect(f).toBeLessThanOrEqual(1 + EXPERT_SPREAD + 0.005);
        if (k !== 'popRelease') expect(tuning[k as keyof typeof tuning]).toBeCloseTo(EXPERT[k as keyof typeof EXPERT] * f, 2);
      }
      expect(tuning.popRelease).toBeLessThan(tuning.popWindow);
    }
    expect(pulledIn, 'some seeds pull the release inside the window').toBeGreaterThan(0);
  });

  it('ranks the blame on the unrounded means, and rounds only what it stores', () => {
    const fz = (seed: number, o: Partial<Row>, factors: Record<string, number>) => row({ key: `x${seed}`, kind: 'expertfuzz', bot: 'expertfuzz', seed, factors, ...o });
    // Gaps between failed and clean means: b 0.018, c 0.014, a 0.012. Rounded first, a would be 0.02 and win.
    const s = summarize([
      fz(0, {}, { a: 1.004, b: 1.006, c: 1.0, d: 1, e: 1 }),
      fz(1, {}, { a: 1.004, b: 1.006, c: 1.0, d: 1, e: 1 }),
      fz(2, { finished: false, crashes: 1, causes: ['head'] }, { a: 1.016, b: 1.024, c: 1.014, d: 1, e: 1 }),
      fz(3, { finished: false, crashes: 1, causes: ['head'] }, { a: 1.016, b: 1.024, c: 1.014, d: 1, e: 1 }),
    ]);
    expect(s.expertFuzz.t!.blame.map((x) => x.param)).toEqual(['b', 'c', 'a']);
    expect(s.expertFuzz.t!.blame[0]).toEqual({ param: 'b', failed: 1.02, clean: 1.01 });
  });

  it('counts the clean ones, the causes, those under steady, and blames the number that differs most between failed and clean', () => {
    const fz = (seed: number, o: Partial<Row>, factors: Record<string, number>) => row({ key: `x${seed}`, kind: 'expertfuzz', bot: 'expertfuzz', seed, factors, ...o });
    const s = summarize([
      row({ bot: 'steady', score: 5000 }),
      fz(0, { score: 6000 }, { speedRange: 1.2, settle: 1 }),
      fz(1, { score: 4000 }, { speedRange: 1.0, settle: 1.1 }),
      fz(2, { finished: false, crashes: 3, causes: ['overshot', 'overshot', 'stalled'], score: 100 }, { speedRange: 0.7, settle: 1 }),
    ]);
    expect(s.expertFuzz.t).toMatchObject({ n: 3, finished: 2, clean: 2, crashes: 3, causes: { overshot: 2, stalled: 1 }, belowSteady: 1, medianScore: 5000, lowestScore: 4000 });
    expect(s.expertFuzz.t!.blame[0]).toEqual({ param: 'speedRange', failed: 0.7, clean: 1.1 });
    expect(diff(s, s)).toEqual([]);
    const worse = summarize([row({ bot: 'steady', score: 5000 }), fz(0, { score: 6000 }, {}), fz(1, { score: 4000 }, {}), fz(2, { score: 4500 }, {})]);
    expect(diff(s, worse).join('\n')).toMatch(/expert fuzz t: finished 2\/3 -> 3\/3; clean 2\/3 -> 3\/3; crashes 3/);
  });
});

describe('sweep coverage', () => {
  it('makes, for each course, one job per persona, exactly eight skill jobs and its own number of fuzz jobs', () => {
    const js = jobs([{ id: 'a', fuzz: 5, expertFuzz: 3 }, { id: 'b', fuzz: 2, expertFuzz: 1 }]);
    for (const [id, fuzz, xf] of [['a', 5, 3], ['b', 2, 1]] as const) {
      const mine = js.filter((j) => j.trail === id);
      expect(mine.filter((j) => j.kind === 'persona')).toHaveLength(PERSONAS.length);
      expect(mine.filter((j) => j.kind === 'skills').map((j) => j.bot).sort()).toEqual(SKILLS.map((s) => s.bot).sort());
      expect(mine.filter((j) => j.kind === 'fuzz')).toHaveLength(fuzz);
      expect(mine.filter((j) => j.kind === 'expertfuzz').map((j) => j.seed)).toEqual(Array.from({ length: xf }, (_, i) => i));
    }
    const park = COURSES.find((c) => c.id === 'a-line')!;
    const repo = COURSES.find((c) => c.id === 'demo+10d')!;
    expect([park.fuzz(60, 12), repo.fuzz(60, 12)]).toEqual([60, 12]);
    expect([park.expertFuzz(40), repo.expertFuzz(40), repo.expertFuzz(2)]).toEqual([40, 4, 2]);
  });

  it('rides all eight skill sets of the expert, under distinct names, and every park trail and repo course once', () => {
    expect(new Set(SKILLS.map((s) => s.bot)).size).toBe(8);
    expect(new Set(SKILLS.map((s) => JSON.stringify(s.skills))).size).toBe(8);
    expect(SKILLS.map((s) => s.bot)).toContain('skills/pump+pop+tricks');
    expect(COURSES.map((c) => c.id)).toEqual(expect.arrayContaining(['a-line', 'crabapple', 'demo+0d', 'demo+10d', 'demo+120d']));
    expect(new Set(COURSES.map((c) => c.id)).size).toBe(COURSES.length);
  });
});

describe('sweep diff', () => {
  const rows = [row({}), row({ key: 'f1', kind: 'fuzz', bot: 'fuzz', seed: 1, seconds: 90 }), row({ key: 'f2', kind: 'fuzz', bot: 'fuzz', seed: 2, seconds: 110, crashes: 1, causes: ['cased'] })];
  const base = summarize(rows);

  it('is silent when nothing moved, and tolerates sub-percent drift', () => {
    expect(diff(base, summarize(rows))).toEqual([]);
    expect(diff(base, summarize([row({ seconds: 100.5 }), ...rows.slice(1)]))).toEqual([]);
  });

  it('counts only clean finishes, and says who beat the player persona', () => {
    expect(base.fuzz.t).toMatchObject({ n: 2, finished: 2, clean: 1, bestSeconds: 90, fasterThanPlayer: 1 });
  });

  it('takes the median of the two middle times for an even count, and sees an extra crash among crashed players', () => {
    const even = summarize([row({ key: 'a', kind: 'fuzz', seed: 1, seconds: 90 }), row({ key: 'b', kind: 'fuzz', seed: 2, seconds: 110 })]);
    expect(even.fuzz.t!.medianSeconds).toBe(100);
    const one = summarize([...rows.slice(0, 2), row({ key: 'f2', kind: 'fuzz', seed: 2, seconds: 110, crashes: 1, causes: ['cased'] })]);
    const two = summarize([...rows.slice(0, 2), row({ key: 'f2', kind: 'fuzz', seed: 2, seconds: 110, crashes: 2, causes: ['cased', 'cased'] })]);
    expect(diff(one, two).join()).toContain('crashes 1 -> 2');
  });

  it('counts a fuzz ride one tick faster than the player even though the stored player time is rounded', () => {
    const s = summarize([row({ seconds: 12106 / 120 }), row({ key: 'f1', kind: 'fuzz', bot: 'fuzz', seed: 1, seconds: 12105 / 120 })]);
    expect(s.fuzz.t!.fasterThanPlayer).toBe(1);
  });

  it('reports score, combo and trick changes, and fuzz players out-scoring the player', () => {
    const rs = (score: number, tricks: Record<string, number>, trickLandings: number, maxCombo: number) => [row({ score, tricks, trickLandings, maxCombo }), row({ key: 'f1', kind: 'fuzz', bot: 'fuzz', seed: 1, seconds: 90, score: 5200 })];
    const b = summarize(rs(5000, { whip: 2 }, 2, 5));
    expect(b.fuzz.t).toMatchObject({ higherScoreThanPlayer: 1, bestScore: 5200, medianScore: 5200 });
    const d = diff(b, summarize(rs(6000, { whip: 1 }, 1, 3))).join();
    expect(d).toContain('score 5000 -> 6000');
    expect(d).toContain('best combo 5 -> 3');
    expect(d).toContain('trick landings 2 {"whip":2} -> 1 {"whip":1}');
    expect(d).toContain('out-scoring the player persona 1 -> 0');
  });

  it('ignores the order tricks were first landed in, and sees changed landing points or flips', () => {
    const a = summarize([row({ tricks: { whip: 1, barspin: 1 }, trickLandings: 2 })]);
    const b = summarize([row({ tricks: { barspin: 1, whip: 1 }, trickLandings: 2 })]);
    expect(diff(a, b)).toEqual([]);
    expect(diff(a, summarize([row({ tricks: { whip: 1, barspin: 1 }, trickLandings: 2, points: 390, flips: 1 })])).join()).toContain('landing points 400 -> 390; flips 0 -> 1');
  });

  it('names a crash, a lost finish and a slower time', () => {
    const now = summarize([row({ crashes: 1, causes: ['cased'], finished: false, seconds: 130 }), ...rows.slice(1)]);
    const [line] = diff(base, now);
    expect(line).toContain('t:player');
    expect(line).toContain('bottom -> DEAD');
    expect(line).toContain('crashes 0 [] -> 1 [cased]');
    expect(line).toContain('seconds 100 -> 130');
  });

  it('notices fuzzed players going from clean to crashing', () => {
    const now = summarize([rows[0]!, row({ key: 'f1', kind: 'fuzz', bot: 'fuzz', seed: 1, seconds: 90, crashes: 2, causes: ['cased', 'cased'] }), rows[2]!]);
    expect(diff(base, now).join()).toContain('fuzz t: clean 1/2 -> 0/2');
  });
});
