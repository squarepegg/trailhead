import { DAY_MS, memoryStorage, recordStamp } from '@viz/core';
import { expect, it } from 'vitest';
import { choiceSection } from './agenda.ts';
import { archiveTrail, trailUrl } from './dispatch.ts';
import type { LivingTrail } from './living-data.ts';
import { featuredSurvey, type FeaturedSurvey } from './living-panel.ts';
import { livingCourse, trailVersion } from './living.ts';
import { rememberComparisonRide, trailComparison } from './trail-comparison.ts';

const shipped = featuredSurvey('trailhead', undefined);
const quiet = featuredSurvey('event-flow', undefined);
const now = shipped.trail.surveyed + DAY_MS;

function surveyed(pr: number): FeaturedSurvey {
  const pushed = now - 1000;
  return {
    source: 'live', note: '', trail: {
      ...shipped.trail, pushed, surveyed: now, merges: 44,
      prs: [...shipped.trail.prs!.slice(1), { number: pr, merged: pushed }],
    },
  };
}

function stamp(trail: LivingTrail, at: number, time = 42) {
  return { url: trailUrl(trail), version: trailVersion(trail), at, time,
    clean: true, rider: 'Visitor', challenge: '', name: trail.repo };
}

it('matches the same built send slot, not the PR label or absolute position', () => {
  const store = memoryStorage();
  archiveTrail(store, shipped.trail);
  recordStamp(store, stamp(shipped.trail, now - DAY_MS));
  const latest = surveyed(46);
  const offer = trailComparison(latest, quiet, store, now);
  expect(offer).toMatchObject({ kind: 'edition', current: { survey: latest, landmark: { name: expect.stringMatching(/^PR #46 · /) } },
    previous: { survey: { trail: shipped.trail, source: 'saved' }, landmark: { name: expect.stringMatching(/^PR #38 · /) } } });
  if (offer?.kind !== 'edition' || !offer.previous) throw new Error('Expected a matched pair');
  expect(offer.current.landmark.section).toBe(offer.previous.landmark.section);
  expect(offer.detail).toMatch(/a lower lip and a longer deck/);
  expect(trailComparison(latest, quiet, store, now + 8 * DAY_MS)?.kind).toBe('edition');
});

it('offers only the current recent jump without both rank and an exact archived survey', () => {
  const latest = surveyed(46);
  for (const backedBy of ['nothing', 'rank only', 'archive only', 'wrong version', 'wrong repo', 'future survey'] as const) {
    const store = memoryStorage();
    if (backedBy === 'future survey') {
      const future = { ...shipped.trail, surveyed: now + 1 };
      archiveTrail(store, future);
      recordStamp(store, stamp(future, now + 2));
    } else {
      if (backedBy !== 'rank only' && backedBy !== 'nothing') archiveTrail(store, shipped.trail);
      if (backedBy === 'rank only') recordStamp(store, stamp(shipped.trail, now));
      if (backedBy === 'wrong version') recordStamp(store, { ...stamp(shipped.trail, now), version: 'l2-9-other' });
      if (backedBy === 'wrong repo') recordStamp(store, { ...stamp(shipped.trail, now), url: trailUrl(quiet.trail) });
    }
    const offer = trailComparison(latest, quiet, store, now);
    expect(offer, backedBy).toMatchObject({ kind: 'edition', current: { survey: latest }, detail: expect.stringContaining('Practice the recent merge jump') });
    expect(offer, backedBy).not.toHaveProperty('previous');
  }
});

it('does not mistake new PR metadata for changed geometry', () => {
  const store = memoryStorage();
  archiveTrail(store, shipped.trail);
  recordStamp(store, stamp(shipped.trail, now - DAY_MS));
  const sameHit = surveyed(45); // #45 and #38 build the same jump in slot 1.
  expect(trailVersion(sameHit.trail)).not.toBe(trailVersion(shipped.trail));
  const offer = trailComparison(sameHit, quiet, store, now);
  expect(offer).toMatchObject({ kind: 'edition', detail: expect.stringContaining('Same section shape'),
    current: { landmark: { name: expect.stringMatching(/^PR #45 · /) } } });
  expect(offer).not.toHaveProperty('previous');
});

it('uses the latest actual ranked ride even when its earlier edition PB still stands', () => {
  const store = memoryStorage();
  const latest = surveyed(46);
  archiveTrail(store, shipped.trail);
  archiveTrail(store, latest.trail);
  recordStamp(store, stamp(shipped.trail, now - DAY_MS));
  recordStamp(store, stamp(latest.trail, now + 1));
  expect(trailComparison(latest, quiet, store, now)).not.toHaveProperty('previous');
  const held = stamp(shipped.trail, now + 2, 45);
  expect(recordStamp(store, held)).toBe('held');
  rememberComparisonRide(store, held);
  expect(trailComparison(latest, quiet, store, now)).toMatchObject({ kind: 'edition', previous: { survey: { trail: shipped.trail } } });
});

it('only offers the quiet event-flow drill if both real bridge branches exist', () => {
  const stale = now + 8 * DAY_MS;
  const course = livingCourse({ kind: 'living', trail: 'living', living: quiet.trail });
  const section = choiceSection(course);
  expect(course.trail?.choice).toMatchObject({ safe: 'Dirt roll', line: { name: 'Broken timber' } });
  expect(trailComparison(shipped, quiet, undefined, stale)).toMatchObject({ kind: 'bridge', current: { survey: quiet, landmark: { section } } });
  expect(trailComparison(shipped, { ...quiet, trail: { ...quiet.trail, descent: true } }, undefined, stale)).toBeUndefined();
  expect(trailComparison(shipped, { ...quiet, trail: { ...quiet.trail, pushed: quiet.trail.surveyed } }, undefined, stale)).toBeUndefined();
});
