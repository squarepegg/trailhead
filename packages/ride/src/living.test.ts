import { DAY_MS } from '@viz/core';
import { afterEach, expect, it, vi } from 'vitest';
import type { Activity } from './activity.ts';
import { discover, survey, surveyByName, trailState } from './living-data.ts';
import { livingCourse, validLiving, type LivingTrail } from './living.ts';
import { treadAt } from './tread.ts';

const now = Date.UTC(2026, 8, 1);
const base: LivingTrail = { owner: 'owner', repo: 'line', id: 30, created: now - 100 * DAY_MS, pushed: now,
  surveyed: now, commits: 30, merges: 0, contributors: ['jen', 'molly'], release: null, race: false, restored: false };
const ride = (patch: Partial<LivingTrail>): Activity => ({ kind: 'living', trail: 'living', living: { ...base, ...patch } });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

it('builds the real public counters atomically, includes the new author and clears encroachment after a push', async () => {
  vi.useFakeTimers({ now });
  const repo = { id: 30, owner: { login: 'Owner' }, name: 'line', private: false,
    created_at: new Date(base.created).toISOString(), pushed_at: new Date(now).toISOString() };
  let partial = false;
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    expect(init.credentials).toBe('omit');
    expect(new Headers(init.headers).has('authorization')).toBe(false);
    const request = new URL(url);
    expect(request.origin).toBe('https://api.github.com');
    switch (request.pathname) {
      case '/users/owner/repos': return Response.json([repo]);
      case '/repos/Owner/line': return Response.json(repo);
      case '/repos/Owner/line/commits': return Response.json([{ author: { login: 'new-rider' } }], {
        headers: { link: `<${url}&page=2>; rel="next", <${url}&page=413>; rel="last"` },
      });
      case '/repos/Owner/line/contributors': return Response.json(['jen', 'molly', 'tom', 'bob', 'joe'].map(login => ({ login })));
      case '/repos/Owner/line/releases': return Response.json([{ id: 61, tag_name: 'v2', draft: false }]);
      case '/search/issues':
        expect(request.searchParams.get('q')).toBe('repo:Owner/line is:pr is:merged');
        expect(request.searchParams.get('sort')).toBe('updated');
        return Response.json({ total_count: 3, incomplete_results: partial, items: [7, 13, 9].map(number => ({
          number, pull_request: { merged_at: new Date(now - number * DAY_MS).toISOString() }, body: 'do not store',
        })) });
      default: throw new Error(url);
    }
  });
  const signal = new AbortController().signal;
  const selected = (await discover('owner', 1, signal)).repos[0]!;
  const old = { ...base, pushed: now - 60 * DAY_MS };
  const next = await survey(selected, old, signal);
  expect(trailState(old)).toBe('Overgrown');
  expect(trailState(next)).toBe('Open');
  expect(next).toMatchObject({ restored: true, commits: 413, merges: 3, release: { tag: 'v2' } });
  expect(next.prs).toEqual([13, 9, 7].map(number => ({ number, merged: now - number * DAY_MS })));
  const grown = livingCourse(ride(old)), cleared = livingCourse(ride(next));
  expect(treadAt(29, 0, 0, grown.trail)).toBe('roots');
  expect(treadAt(29, 0, 0, cleared.trail)).toBe('hardpack');
  expect(cleared.stretches[0]!.sections[0]!.label).toContain('Restored');
  expect(cleared.field!.map(v => v.name)).toEqual(['jen', 'molly', 'tom', 'bob', 'new-rider']);
  partial = true;
  await expect(survey(selected, next, signal)).rejects.toThrow('incomplete');
});

it('distinguishes an empty new trail from a failed request or a non-public repository', async () => {
  vi.useFakeTimers({ now });
  const signal = new AbortController().signal;
  const repo = { id: 30, owner: { login: 'owner' }, name: 'line', private: false,
    created_at: new Date(now).toISOString(), pushed_at: null };
  let status = 409;
  vi.stubGlobal('fetch', async (url: string) => {
    switch (new URL(url).pathname) {
      case '/users/owner/repos': return Response.json([]);
      case '/repos/owner/line': return Response.json(repo);
      case '/repos/owner/line/commits': return Response.json({ message: 'Git Repository is empty.' }, { status });
      case '/repos/owner/line/contributors': return new Response(null, { status: 204 });
      case '/repos/owner/line/releases': return Response.json([]);
      case '/search/issues': return Response.json({ total_count: 0, incomplete_results: false, items: [] });
      default: throw new Error(url);
    }
  });
  expect((await discover('owner', 1, signal)).repos).toEqual([]);
  const fresh = await survey(base, undefined, signal);
  expect(trailState(fresh)).toBe('Open');
  expect(fresh.health?.pushedAt).toBeNull();
  expect(livingCourse(ride(fresh)).stretches[0]!.sections[0]!.label).toContain('New');
  expect(fresh).toMatchObject({ commits: 0, contributors: [], release: null, merges: 0 });
  expect(livingCourse(ride(fresh)).field).toEqual([]);
  status = 429;
  await expect(survey(base, fresh, signal)).rejects.toThrow('limited');
  repo.private = true;
  await expect(survey(base, fresh, signal)).rejects.toThrow('incomplete');
});

it('surveys one public name, ranks merges instead of late comments, and rejects contaminated pages', async () => {
  vi.useFakeTimers({ now });
  const signal = new AbortController().signal;
  const repo = { id: base.id, owner: { login: 'Owner' }, name: 'Line', private: false,
    created_at: new Date(base.created).toISOString(), pushed_at: new Date(now).toISOString() };
  const items = [200, 4, 9, 6, 1, 5, 3, 2].map(number => ({ number,
    pull_request: { merged_at: new Date(now - number * DAY_MS).toISOString() },
    repository_url: 'https://api.github.com/repos/owner/line' }));
  let lateComments = false;
  const fetch = vi.fn(async (url: string) => {
    switch (new URL(url).pathname.toLowerCase()) {
      case '/repos/owner/line': return Response.json(repo);
      case '/repos/owner/line/commits': return Response.json([{ author: null }]);
      case '/repos/owner/line/contributors': return Response.json([]);
      case '/repos/owner/line/releases': return Response.json([{ id: 22, tag_name: 'été-3', draft: false,
        published_at: new Date(now - DAY_MS).toISOString() }]);
      case '/search/issues': {
        const q = new URL(url).searchParams;
        if (lateComments && !q.get('q')!.includes('merged:>=')) {
          // An old PR batch received comments today. None of its merges
          // belong to the newest six, despite filling the first search page.
          const stale = Array.from({ length: Number(q.get('per_page')) }, (_, i) => ({
            number: 300 + i, updated_at: new Date(now).toISOString(), pull_request: items[0]!.pull_request,
          }));
          return Response.json({ items: stale, total_count: 120, incomplete_results: false });
        }
        return Response.json({ items, total_count: items.length, incomplete_results: false });
      }
      default: throw new Error(url);
    }
  });
  vi.stubGlobal('fetch', fetch);
  await expect(surveyByName('owner', '../line', undefined, signal)).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
  const next = await surveyByName('owner', 'line', undefined, signal, { pushedAt: null, openPrs: 3, checkedAt: now });
  expect(fetch).toHaveBeenCalledTimes(5);
  expect(next.prs?.map(p => p.number)).toEqual([6, 5, 4, 3, 2, 1]);
  expect(next.merges).toBe(8);
  expect(next.health).toMatchObject({ pushedAt: now, openPrs: 3, release: { tag: 'été-3', at: now - DAY_MS } });
  expect(trailState(next)).toBe('Race day');
  lateComments = true;
  const refreshed = await survey(base, next, signal);
  expect(refreshed.prs).toEqual(next.prs);
  expect(refreshed.merges).toBe(120);
  expect(fetch).toHaveBeenCalledTimes(11);
  lateComments = false;
  items[0]!.repository_url = 'https://api.github.com/repos/other/line';
  await expect(survey(base, next, signal)).rejects.toThrow('incomplete');
  repo.name = 'other';
  await expect(surveyByName('owner', 'line', undefined, signal)).rejects.toThrow();
});

it('extends the pump line monotonically through bank boundaries and adds playable tables with bounded work', () => {
  for (const commits of [0, 1, 4, 5, 30, 31, 180, 999_999_999]) {
    const before = livingCourse(ride({ commits })), after = livingCourse(ride({ commits: commits + 1 }));
    expect(after.ground.length).toBeGreaterThan(before.ground.length);
    expect(after.ground.length).toBeLessThan(1000);
    for (const x of before.checkpoints) expect(after.ground.height(x)).toBeCloseTo(before.ground.height(x));
  }
  for (const merges of [0, 1, 2, 6, 7, 1_000_000_000]) {
    const course = livingCourse(ride({ merges, contributors: [] }));
    expect(course.field).toEqual([]);
    const lips = course.features.filter(f => f.kind === 'table');
    expect(lips).toHaveLength(Math.min(merges, 6));
    for (const table of lips) expect(course.ground.slope(table.lip! - .25)).toBeGreaterThan(.4);
  }
});

it('reproduces a release sprint without clock, storage or GitHub access', () => {
  const event = ride({ release: { id: 44, tag: 'v1.0' }, merges: 8, race: true });
  const first = livingCourse(event), copy = livingCourse(JSON.parse(JSON.stringify(event)));
  expect(copy.ground).toEqual(first.ground);
  expect(copy.plan.turns).toEqual(first.plan.turns);
  expect(first.ground.length).toBeGreaterThan(livingCourse(ride({ ...event.living, race: false })).ground.length);
});

it('rejects forged race access, injected fields, bad counters, paths, labels and oversized grids', () => {
  for (const bad of [{ race: true }, { commits: 1e12 }, { merges: NaN }, { surveyed: -1 }, { pushed: 'now' }, { raw: true },
    { repo: '..' }, { owner: 'name/path' }, { contributors: ['<img>'] }, { contributors: ['a', 'b', 'c', 'd', 'e', 'f'] },
    { release: { id: 2, tag: 'a'.repeat(49) } }, { contributors: new Array(1) }]) {
    const invalid = ride(bad as Partial<LivingTrail>);
    expect(validLiving(invalid)).toBe(false);
    expect(() => livingCourse(invalid)).toThrow();
  }
});
