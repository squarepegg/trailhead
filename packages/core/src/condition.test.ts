import { describe, expect, it } from 'vitest';
import { conditionOf, conditionText, mergeHealth, type Health } from './condition.ts';
import { Demo } from './demo.ts';
import { DAY_MS } from './trail.ts';

const NOW = Date.UTC(2026, 11, 19, 12);
const HOUR = 3_600_000;
const ago = (days: number) => NOW - days * DAY_MS;
const ci = (state: NonNullable<Health['ci']>['state'], at = NOW - HOUR, failed: string[] = state === 'failed' ? ['build'] : []) =>
  ({ state, failed, sha: 'abc', at });

describe('conditionOf', () => {
  it('is Open with no data, never Closed', () => {
    expect(conditionOf(undefined, NOW)).toBe('open');
    expect(conditionOf({ pushedAt: ago(1) }, NOW)).toBe('open');
    expect(conditionOf({ pushedAt: ago(1), ci: ci('none') }, NOW)).toBe('open');
    expect(conditionOf({ pushedAt: ago(1), ci: ci('pending') }, NOW)).toBe('open');
  });

  it('picks closed, then race day, then under construction, then overgrown', () => {
    const all: Health = { pushedAt: ago(90), ci: ci('failed'), release: { tag: 'v1', at: ago(1) }, openPrs: 2, checkedAt: NOW - HOUR };
    expect(conditionOf(all, NOW)).toBe('closed');
    expect(conditionOf({ ...all, ci: ci('passed') }, NOW)).toBe('race');
    expect(conditionOf({ ...all, ci: ci('passed'), release: undefined }, NOW)).toBe('building');
    expect(conditionOf({ ...all, ci: ci('passed'), release: undefined, openPrs: 0 }, NOW)).toBe('overgrown');
    expect(conditionOf({ ...all, ci: ci('passed'), release: undefined, openPrs: 0, pushedAt: ago(3) }, NOW)).toBe('open');
  });

  it('counts a release for exactly 7 days', () => {
    expect(conditionOf({ pushedAt: ago(1), release: { tag: 'v1', at: ago(7) } }, NOW)).toBe('race');
    expect(conditionOf({ pushedAt: ago(1), release: { tag: 'v1', at: ago(7) - 1 } }, NOW)).toBe('open');
  });

  it('goes overgrown exactly 60 days after the last push, and recent issue traffic does not keep it fresh', () => {
    // `pushedAt` alone decides it: issue comments and stars move `lastTouched`, never `pushedAt`.
    expect(conditionOf({ pushedAt: ago(60) }, NOW)).toBe('overgrown');
    expect(conditionOf({ pushedAt: ago(60) + 1 }, NOW)).toBe('open');
  });

  it('never calls an empty repo overgrown', () => {
    expect(conditionOf({ pushedAt: null }, NOW)).toBe('open');
  });

  it('lets a release on a quiet repo make it race day', () => {
    expect(conditionOf({ pushedAt: ago(200), release: { tag: 'v3', at: ago(2) } }, NOW)).toBe('race');
  });

  it('ignores a CI result or a PR count older than a day', () => {
    expect(conditionOf({ pushedAt: ago(1), ci: ci('failed', NOW - DAY_MS - 1) }, NOW)).toBe('open');
    expect(conditionOf({ pushedAt: ago(1), openPrs: 4, checkedAt: NOW - DAY_MS - 1 }, NOW)).toBe('open');
    expect(conditionOf({ pushedAt: ago(1), openPrs: 4, checkedAt: NOW - DAY_MS }, NOW)).toBe('building');
  });

  it('a red build beats race day (decision 6)', () => {
    expect(conditionOf({ pushedAt: ago(1), ci: ci('failed'), release: { tag: 'v1', at: NOW } }, NOW)).toBe('closed');
  });
});

describe('mergeHealth', () => {
  const closed: Health = { pushedAt: ago(1), ci: ci('failed', NOW - 2 * HOUR) };

  it('keeps the previous CI result while the new head is pending, so Closed stays Closed', () => {
    const next = mergeHealth(closed, { ci: { ...ci('pending'), sha: 'new' } }, NOW);
    expect(next.ci).toEqual(closed.ci);
    expect(conditionOf(next, NOW)).toBe('closed');
  });

  it('reopens a closed trail when a newer run passes', () => {
    const next = mergeHealth(closed, { ci: { ...ci('passed'), sha: 'new' } }, NOW);
    expect(conditionOf(next, NOW)).toBe('open');
  });

  it('keeps everything it had when a fetch fails', () => {
    const had: Health = { pushedAt: ago(2), ci: ci('failed'), openPrs: 3, checkedAt: NOW - HOUR, release: { tag: 'v1', at: ago(1) } };
    expect(mergeHealth(had, {}, NOW)).toEqual(had);
  });

  it('reads an empty runs list as not started when runs were seen before, and as no CI otherwise', () => {
    expect(mergeHealth(closed, { ci: ci('none') }, NOW).ci).toEqual(closed.ci);
    expect(mergeHealth({ pushedAt: ago(1) }, { ci: ci('none') }, NOW).ci?.state).toBe('none');
    expect(mergeHealth({ pushedAt: ago(1), ci: ci('none', NOW - 2 * HOUR) }, { ci: ci('none') }, NOW).ci?.at).toBe(NOW - HOUR);
  });

  it('drops results older than a day, which makes the repo Open', () => {
    const old: Health = { pushedAt: ago(3), ci: ci('failed', NOW - 2 * DAY_MS), openPrs: 2, checkedAt: NOW - 2 * DAY_MS };
    const next = mergeHealth(old, {}, NOW);
    expect(next).toEqual({ pushedAt: ago(3) });
    expect(conditionOf(next, NOW)).toBe('open');
  });

  it('keeps the newest release seen in the events feed, and takes the releases list as the truth', () => {
    const v1 = { tag: 'v1', at: ago(3) };
    const v2 = { tag: 'v2', at: ago(1) };
    expect(mergeHealth({ pushedAt: ago(1), release: v2 }, { release: v1 }, NOW).release).toEqual(v2);
    expect(mergeHealth({ pushedAt: ago(1), release: v1 }, { release: v2 }, NOW).release).toEqual(v2);
    // The list says the newest is v1 again: v2 was deleted.
    expect(mergeHealth({ pushedAt: ago(1), release: v2 }, { latestRelease: v1 }, NOW).release).toEqual(v1);
    // The list says there are none: race day ends.
    expect(mergeHealth({ pushedAt: ago(1), release: v1 }, { latestRelease: null }, NOW).release).toBeUndefined();
    expect(conditionOf(mergeHealth({ pushedAt: ago(1), release: v2 }, { latestRelease: null }, NOW), NOW)).toBe('open');
    expect(mergeHealth({ pushedAt: ago(1) }, { latestRelease: null }, NOW).release).toBeUndefined();
  });
});

describe('conditionText', () => {
  it('names the failed workflows, the release and the PR count', () => {
    expect(conditionText('closed', { pushedAt: 0, ci: ci('failed', NOW, ['build', 'lint']) })).toBe('closed · CI: build, lint');
    expect(conditionText('race', { pushedAt: 0, release: { tag: 'v1.2.0', at: 0 } })).toBe('race day · v1.2.0');
    expect(conditionText('building', { pushedAt: 0, openPrs: 1 })).toBe('under construction · 1 PR');
    expect(conditionText('building', { pushedAt: 0, openPrs: 100 })).toBe('under construction · 100+ PRs');
    expect(conditionText('overgrown', undefined)).toBe('overgrown');
    expect(conditionText('open', undefined)).toBe('');
    expect(conditionText(undefined, undefined)).toBe('');
  });
});

describe('Demo', () => {
  const T = Date.UTC(2026, 0, 1);

  it('has a repo in every condition on its fixed clock, four of them on the repo lap', () => {
    const views = new Demo(T).snapshot(T);
    const found = new Set(views.map((v) => v.condition));
    expect([...found].sort()).toEqual(['building', 'closed', 'open', 'overgrown', 'race']);
    const lap = [...views].sort((a, b) => b.lastTouched - a.lastTouched).slice(0, 6);
    expect(new Set(lap.map((v) => v.condition))).toEqual(new Set(['race', 'building', 'closed', 'open']));
  });

  it('builds the same placements as before conditions existed: health is drawn from no random numbers', () => {
    // Placements came from the seeded generator alone; a repo's condition sits beside them.
    const a = new Demo(T).snapshot(T).map(({ condition: _c, health: _h, ...rest }) => rest);
    const b = new Demo(T).snapshot(T).map(({ condition: _c, health: _h, ...rest }) => rest);
    expect(a).toEqual(b);
    expect(a.find((v) => v.name === 'laceup')).toMatchObject({ stage: 'summit', heat: expect.closeTo(6.309, 3) });
  });
});
