import { memoryStorage, recordStamp } from '@viz/core';
import { afterEach, expect, it, vi } from 'vitest';
import { archiveTrail, edition, trailUrl } from './dispatch.ts';
import type { LivingTrail } from './living-data.ts';
import { featuredSurvey, refreshFeaturedSurvey } from './living-panel.ts';
import { trailVersion } from './living-track.ts';

const now = Date.UTC(2026, 11, 24);
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

function stubGitHub(trail: LivingTrail, beforeSearch?: () => void, id = trail.id) {
  vi.useFakeTimers({ now });
  const root = `/repos/${trail.owner}/${trail.repo}`;
  const merged = new Date(now).toISOString();
  const fetch = vi.fn(async (url: string) => {
    switch (new URL(url).pathname) {
      case root: return Response.json({ id, name: trail.repo, owner: { login: trail.owner }, private: false,
        created_at: new Date(trail.created).toISOString(), pushed_at: merged });
      case root + '/commits': return Response.json([{ parents: [] }]);
      case root + '/contributors':
      case root + '/releases': return Response.json([]);
      case '/search/issues':
        beforeSearch?.();
        return Response.json({ total_count: 1, incomplete_results: false,
          items: [{ number: 99, pull_request: { merged_at: merged } }] });
      default: throw new Error(url);
    }
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

it.each(['event-flow', 'trailhead'] as const)('keeps the ranked %s edition without carrying its best to a new line', async repo => {
  const store = memoryStorage();
  const included = featuredSurvey(repo, store);
  const fetch = stubGitHub(included.trail);
  const url = trailUrl(included.trail), version = trailVersion(included.trail);
  archiveTrail(store, included.trail);
  recordStamp(store, { at: now, url: url.toUpperCase(), version, name: repo, time: 42, clean: true, rider: 'Visitor', challenge: '' });

  expect(featuredSurvey(repo, store)).toMatchObject({ source: 'included', best: 42 });
  expect(fetch).not.toHaveBeenCalled();
  const live = await refreshFeaturedSurvey(included.trail, store, new AbortController().signal);
  expect(live.source).toBe('live');
  expect(live.best).toBeUndefined();
  expect(live.note).toMatch(/PR #99 .*shapes a jump on this line/);
  expect(live.comparison).toMatch(/ranked edition:.*New trail edition/);
  expect(featuredSurvey(repo, store)).toMatchObject({ source: 'saved', trail: live.trail });
  expect(edition(store, url, version)).toEqual(included.trail);
});

it('does not replace the offline survey if a canceled request still completes', async () => {
  const store = memoryStorage();
  const prior = featuredSurvey('event-flow', store);
  const controller = new AbortController();
  stubGitHub(prior.trail, () => controller.abort());
  await expect(refreshFeaturedSurvey(prior.trail, store, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
  expect(featuredSurvey('event-flow', store)).toEqual(prior);
});

it('rejects a replacement at the same GitHub path and keeps the included trail available', async () => {
  const store = memoryStorage();
  const prior = featuredSurvey('event-flow', store);
  stubGitHub(prior.trail, undefined, prior.trail.id + 1);
  await expect(refreshFeaturedSurvey(prior.trail, store, new AbortController().signal)).rejects.toThrow('repository was replaced');
  expect(featuredSurvey('event-flow', store)).toEqual(prior);
});
