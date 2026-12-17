import { describe, expect, it } from 'vitest';
import { ladder } from './ladder.ts';
import type { PersonaStat, Summary } from './stats.ts';

/** A known-breaks list of the test's own, so the real one (empty when the game is right) does not decide these cases. */
const LISTED = new Set(['crabapple:skills/pop>skills/none', 'demo+0d:expert>coast']);

const p = (score: number): PersonaStat => ({ finished: true, crashes: 0, causes: [], seconds: 100, top: 20, air: 10, clean: 5, landings: 5, score, points: 0, flips: 0, sketchy: 0, maxCombo: 5, trickLandings: 0, tricks: {} });
const sum = (t: string, scores: Record<string, number>): Summary => ({ personas: Object.fromEntries(Object.entries(scores).map(([b, s]) => [`${t}:${b}`, p(s)])), fuzz: {}, expertFuzz: {} });

describe('skill ladder', () => {
  it('holds when each better rider out-scores the worse one', () => {
    expect(ladder(sum('a-line', { coast: 1, expert: 2, player: 3, trickster: 4 }))).toEqual({ broken: [], stale: [], known: [] });
  });

  it('breaks on a tie as well as a loss, naming the trail and the pair', () => {
    expect(ladder(sum('a-line', { coast: 2, expert: 2, player: 3, trickster: 1 })).broken).toEqual(['a-line:expert>coast: expert scored 2, coast 2', 'a-line:trickster>player: trickster scored 1, player 3']);
  });

  it('skips an exempt rung, but still checks the others on that trail', () => {
    expect(ladder(sum('duffman', { coast: 1, expert: 5, player: 3, trickster: 3 }))).toEqual({ broken: [], stale: [], known: [] });
    expect(ladder(sum('duffman', { coast: 5, expert: 1, player: 3, trickster: 3 })).broken).toEqual(['duffman:expert>coast: expert scored 1, coast 5']);
  });

  it('accepts a listed skills break, reports it stale once repaired, and rejects an unlisted one', () => {
    const known = { 'skills/none': 5, 'skills/pop': 2, 'skills/tricks': 9 };
    expect(ladder(sum('crabapple', known), LISTED)).toEqual({ broken: [], stale: [], known: ['crabapple:skills/pop>skills/none: skills/pop scored 2, skills/none 5'] });
    const repaired = ladder(sum('crabapple', { ...known, 'skills/pop': 6 }), LISTED);
    expect(repaired.broken).toEqual([]);
    expect(repaired.stale).toEqual(['crabapple:skills/pop>skills/none']);
    expect(ladder(sum('a-line', { ...known, 'skills/pop': 6, 'skills/tricks': 4 }), LISTED).broken).toEqual(['a-line:skills/tricks>skills/none: skills/tricks scored 4, skills/none 5']);
    expect(ladder(sum('a-line', known), LISTED).broken).toEqual(['a-line:skills/pop>skills/none: skills/pop scored 2, skills/none 5']);
  });

  it('accepts a listed repo-course loss to the coaster, and rejects the same loss on a park trail', () => {
    const s = { coast: 9, expert: 3 };
    expect(ladder(sum('demo+0d', s), LISTED).known).toHaveLength(1);
    expect(ladder(sum('a-line', s), LISTED).broken).toHaveLength(1);
  });

  it('skips a rung whose personas did not run', () => {
    expect(ladder(sum('a-line', { coast: 1 }))).toEqual({ broken: [], stale: [], known: [] });
  });
});
