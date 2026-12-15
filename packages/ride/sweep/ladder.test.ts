import { describe, expect, it } from 'vitest';
import { ladder } from './ladder.ts';
import type { PersonaStat, Summary } from './stats.ts';

const p = (score: number): PersonaStat => ({ finished: true, crashes: 0, causes: [], seconds: 100, top: 20, air: 10, clean: 5, landings: 5, score, points: 0, flips: 0, sketchy: 0, maxCombo: 5, trickLandings: 0, tricks: {} });
const sum = (t: string, scores: Record<string, number>): Summary => ({ personas: Object.fromEntries(Object.entries(scores).map(([b, s]) => [`${t}:${b}`, p(s)])), fuzz: {} });

describe('skill ladder', () => {
  it('holds when each better rider out-scores the worse one', () => {
    expect(ladder(sum('a-line', { coast: 1, expert: 2, player: 3, trickster: 4 }))).toEqual({ broken: [], stale: [], known: [] });
  });

  it('breaks on a tie as well as a loss, naming the trail and the pair', () => {
    expect(ladder(sum('a-line', { coast: 2, expert: 2, player: 3, trickster: 1 })).broken).toEqual(['a-line:expert>coast: expert scored 2, coast 2', 'a-line:trickster>player: trickster scored 1, player 3']);
  });

  it('lets a known break through, and calls it stale once it holds', () => {
    expect(ladder(sum('duffman', { coast: 5, expert: 1, player: 2, trickster: 1 }))).toMatchObject({ broken: [], stale: [], known: expect.any(Array) });
    expect(ladder(sum('duffman', { coast: 1, expert: 5, player: 2, trickster: 1 }))).toMatchObject({ broken: [], stale: ['duffman:expert>coast'] });
  });

  it('skips a rung whose personas did not run', () => {
    expect(ladder(sum('a-line', { coast: 1 }))).toEqual({ broken: [], stale: [], known: [] });
  });
});
