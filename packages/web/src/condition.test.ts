import { Demo, type Condition } from '@viz/core';
import { describe, expect, it } from 'vitest';
import { conditionBadge, conditionCounts, conditionLine, decorationOf, SHOWN } from './condition.ts';

describe('decorationOf', () => {
  it('gives every condition but open a glyph, and only closed walks', () => {
    const all: Condition[] = ['closed', 'race', 'building', 'overgrown', 'open'];
    expect(all.map((c) => decorationOf(c).glyph)).toEqual(['⛔', '🏁', '🚧', '🌿', '']);
    expect(all.filter((c) => decorationOf(c).walk)).toEqual(['closed']);
    expect(all.filter((c) => decorationOf(c).flowOnly)).toEqual(['closed']);
    expect(decorationOf(undefined)).toEqual(decorationOf('open'));
    expect(SHOWN).toEqual(['closed', 'race', 'building', 'overgrown']);
  });
});

describe('labels', () => {
  it('show the PR count, the release tag and the failed workflow', () => {
    expect(conditionBadge({ condition: 'building', health: { pushedAt: 0, openPrs: 3 } })).toBe('🚧 3 PRs');
    expect(conditionBadge({ condition: 'race', health: { pushedAt: 0, release: { tag: 'v1.2.0', at: 0 } } })).toBe('🏁 v1.2.0');
    expect(conditionBadge({ condition: 'closed' })).toBe('⛔');
    expect(conditionBadge({})).toBe('');
    expect(conditionLine({ condition: 'closed', health: { pushedAt: 0, ci: { state: 'failed', failed: ['build'], sha: 'a', at: 0 } } })).toBe('closed · CI: build');
  });
});

describe('the panel', () => {
  it('counts the demo repos in every shown condition', () => {
    const now = Date.UTC(2026, 0, 1);
    const counts = conditionCounts(new Demo(now).snapshot(now));
    for (const c of SHOWN) expect(counts[c]).toBeGreaterThan(0);
  });
});
