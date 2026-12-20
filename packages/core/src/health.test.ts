import { describe, expect, it } from 'vitest';
import { conditionOf, type Health } from './condition.ts';
import { keptNote, loadGithub, type FetchLike } from './github.ts';
import {
  Budget,
  ciFromRuns,
  durable,
  HEALTH,
  headFromBranch,
  headFromEvents,
  memoryStorage,
  openPrsFrom,
  openPrsFromEvents,
  readHealthCache,
  refreshHealth,
  releaseFrom,
  releaseFromEvents,
  type HealthTarget,
} from './health.ts';
import { DAY_MS } from './trail.ts';

const NOW = Date.UTC(2026, 11, 19, 12);
const iso = (t: number) => new Date(t).toISOString();
const MIN = 60_000;
const HOUR_MS = 60 * MIN;

const run = (workflow: number, name: string, conclusion: string | null, extra: Record<string, unknown> = {}) => ({
  workflow_id: workflow,
  name,
  event: 'push',
  status: conclusion === null ? 'in_progress' : 'completed',
  conclusion,
  run_attempt: 1,
  created_at: iso(NOW - 10 * MIN),
  ...extra,
});

describe('ciFromRuns', () => {
  const ci = (runs: unknown[]) => ciFromRuns({ total_count: runs.length, workflow_runs: runs }, 'abc', NOW);

  it('fails on a failure or a time-out, naming the workflows', () => {
    expect(ci([run(1, 'build', 'failure'), run(2, 'lint', 'success')])).toEqual({ state: 'failed', failed: ['build'], sha: 'abc', at: NOW });
    expect(ci([run(1, 'build', 'timed_out')])?.state).toBe('failed');
    expect(ci([run(2, 'test', 'failure'), run(1, 'build', 'failure')])?.failed).toEqual(['build', 'test']);
  });

  it('ignores cancelled, skipped and neutral runs', () => {
    expect(ci([run(1, 'build', 'cancelled'), run(2, 'docs', 'skipped'), run(3, 'x', 'neutral')])?.state).toBe('none');
    expect(ci([run(1, 'build', 'success'), run(2, 'docs', 'cancelled')])?.state).toBe('passed');
  });

  it('is pending while a run is still going, and failed beats pending', () => {
    expect(ci([run(1, 'build', null), run(2, 'lint', 'success')])?.state).toBe('pending');
    expect(ci([run(1, 'build', null), run(2, 'lint', 'failure')])?.state).toBe('failed');
  });

  it('takes the latest run of each workflow, so a passing rerun replaces a failure', () => {
    const failed = run(1, 'build', 'failure', { created_at: iso(NOW - 20 * MIN) });
    expect(ci([failed, run(1, 'build', 'success')])?.state).toBe('passed');
    expect(ci([run(1, 'build', 'success'), failed])?.state).toBe('passed');
    expect(ci([run(1, 'build', 'failure', { run_attempt: 1 }), run(1, 'build', 'success', { run_attempt: 2 })])?.state).toBe('passed');
    expect(ci([run(1, 'build', 'success', { run_attempt: 2 }), run(1, 'build', 'failure', { run_attempt: 1 })])?.state).toBe('passed');
  });

  it('only counts runs on the default branch, when another branch points at the same commit', () => {
    const other = run(1, 'build', 'failure', { head_branch: 'release' });
    expect(ciFromRuns({ workflow_runs: [other, run(1, 'build', 'success', { head_branch: 'main', created_at: iso(NOW - 30 * MIN) })] }, 'abc', NOW, 'main')?.state).toBe('passed');
  });

  it('keeps a failure when its rerun was cancelled: a cancelled run tells nothing new', () => {
    const failed = run(1, 'build', 'failure', { created_at: iso(NOW - 20 * MIN) });
    expect(ci([failed, run(1, 'build', 'cancelled'), run(2, 'lint', 'success')])?.state).toBe('failed');
  });

  it('only counts push runs', () => {
    expect(ci([run(1, 'perf soak', 'failure', { event: 'schedule' }), run(2, 'build', 'success')])?.state).toBe('passed');
  });

  it('is none for an empty list and undefined for a malformed payload', () => {
    expect(ci([])?.state).toBe('none');
    expect(ciFromRuns({ message: 'Not Found' }, 'abc', NOW)).toBeUndefined();
    expect(ciFromRuns(null, 'abc', NOW)).toBeUndefined();
    expect(ci([null, 'x', run(1, 'build', 'success')])?.state).toBe('passed');
  });
});

const push = (repo: string, ref: string, head: string, at: number) => ({ type: 'PushEvent', created_at: iso(at), repo: { name: repo }, payload: { ref, head } });

describe('the head commit', () => {
  it('comes from the newest push to the default branch in the events feed', () => {
    const events = [
      push('me/a', 'refs/heads/main', 'new', NOW - 5 * MIN),
      push('me/a', 'refs/heads/main', 'old', NOW - 50 * MIN),
      push('me/a', 'refs/heads/feature', 'side', NOW),
      push('me/b', 'refs/heads/main', 'other', NOW),
    ];
    expect(headFromEvents(events, 'me/a', 'main')).toEqual({ sha: 'new', at: NOW - 5 * MIN });
    expect(headFromEvents(events, 'ME/A', 'main')?.sha).toBe('new');
    expect(headFromEvents(events, 'me/a', 'trunk')).toBeNull();
    expect(headFromEvents([{ type: 'PushEvent' }, null, 3], 'me/a', 'main')).toBeNull();
  });

  it('comes from the branch when asked', () => {
    expect(headFromBranch({ name: 'main', commit: { sha: 'abc' } })).toBe('abc');
    expect(headFromBranch({ message: 'Branch not found' })).toBeNull();
  });
});

describe('releases', () => {
  const release = (repo: string, tag: string, at: number, action = 'published') => ({
    type: 'ReleaseEvent', created_at: iso(at), repo: { name: repo }, payload: { action, release: { tag_name: tag, published_at: iso(at) } },
  });

  it('come from the events feed, newest first', () => {
    const events = [release('me/a', 'v1', NOW - DAY_MS), release('me/a', 'v2', NOW - MIN), release('me/a', 'v3', NOW, 'edited'), release('me/b', 'x', NOW)];
    expect(releaseFromEvents(events, 'me/a')).toEqual({ tag: 'v2', at: NOW - MIN });
    expect(releaseFromEvents(events, 'me/c')).toBeNull();
  });

  it('come from the releases list', () => {
    expect(releaseFrom([{ tag_name: 'v9', published_at: iso(NOW) }])).toEqual({ tag: 'v9', at: NOW });
    expect(releaseFrom([])).toBeNull();
    expect(releaseFrom({ message: 'Not Found' })).toBeUndefined();
  });
});

describe('open PRs', () => {
  const pr = (extra: Record<string, unknown> = {}) => ({ number: 1, draft: false, user: { login: 'nic', type: 'User' }, ...extra });

  it('count non-draft PRs by people', () => {
    expect(openPrsFrom([pr(), pr({ draft: true }), pr({ user: { login: 'dependabot[bot]', type: 'Bot' } }), pr({ user: { login: 'renovate[bot]' } })])).toBe(1);
    expect(openPrsFrom([])).toBe(0);
    expect(openPrsFrom({ message: 'Not Found' })).toBeUndefined();
  });

  it('record a full page as 100, meaning 100 or more, after leaving out drafts and bots', () => {
    expect(openPrsFrom(Array.from({ length: 100 }, () => pr()))).toBe(100);
    expect(openPrsFrom(Array.from({ length: 100 }, () => pr({ user: { login: 'dependabot[bot]', type: 'Bot' } })))).toBe(0);
    expect(openPrsFrom(Array.from({ length: 100 }, (_, i) => pr({ draft: i < 40 })))).toBe(60);
  });

  it('come from the events feed for a quiet repo: opened and not closed since, bots ignored', () => {
    const ev = (number: number, action: string, at: number, login = 'nic') => ({
      type: 'PullRequestEvent', created_at: iso(at), repo: { name: 'me/a' }, actor: { login }, payload: { action, number, pull_request: { number } },
    });
    const events = [ev(1, 'opened', NOW - 50 * MIN), ev(1, 'closed', NOW - 5 * MIN), ev(2, 'opened', NOW - 40 * MIN), ev(3, 'opened', NOW, 'dependabot[bot]')];
    expect(openPrsFromEvents(events, 'me/a')).toBe(1);
    expect(openPrsFromEvents(events, 'me/b')).toBe(0);
  });

  it('go by the PR\'s author, not who acted: a bot merging a person\'s PR closes it, a bot\'s PR never counts', () => {
    const ev = (number: number, action: string, at: number, actor: string, author: string) => ({
      type: 'PullRequestEvent', created_at: iso(at), repo: { name: 'me/a' }, actor: { login: actor },
      payload: { action, number, pull_request: { number, user: { login: author, type: author.endsWith('[bot]') ? 'Bot' : 'User' } } },
    });
    expect(openPrsFromEvents([ev(1, 'opened', NOW - MIN * 9, 'nic', 'nic'), ev(1, 'closed', NOW, 'mergify[bot]', 'nic')], 'me/a')).toBe(0);
    expect(openPrsFromEvents([ev(2, 'opened', NOW, 'nic', 'dependabot[bot]')], 'me/a')).toBe(0);
  });

  it('keep a PR open through edits and review requests, and follow draft changes', () => {
    const ev = (action: string, at: number, draft = false) => ({
      type: 'PullRequestEvent', created_at: iso(at), repo: { name: 'me/a' }, actor: { login: 'nic' }, payload: { action, number: 1, pull_request: { number: 1, draft } },
    });
    expect(openPrsFromEvents([ev('opened', NOW - 9 * MIN), ev('edited', NOW - 5 * MIN), ev('review_requested', NOW)], 'me/a')).toBe(1);
    expect(openPrsFromEvents([ev('opened', NOW - 9 * MIN, true)], 'me/a')).toBe(0);
    expect(openPrsFromEvents([ev('opened', NOW - 9 * MIN, true), ev('ready_for_review', NOW)], 'me/a')).toBe(1);
    expect(openPrsFromEvents([ev('opened', NOW - 9 * MIN), ev('converted_to_draft', NOW, true)], 'me/a')).toBe(0);
  });
});

describe('Budget', () => {
  it('counts calls in a rolling hour and refuses past the cap', () => {
    const b = new Budget(memoryStorage(), 5);
    for (let i = 0; i < 4; i++) b.record(NOW + i * MIN);
    expect(b.used(NOW + 10 * MIN)).toBe(4);
    expect(b.allows(1, NOW + 10 * MIN)).toBe(true);
    expect(b.allows(2, NOW + 10 * MIN)).toBe(false);
    expect(b.used(NOW + 61 * MIN)).toBe(2);
    expect(b.allows(2, NOW + 62 * MIN)).toBe(true);
  });

  it('is shared through storage, so a reload or the game sees the same count', () => {
    const storage = memoryStorage();
    new Budget(storage).record(NOW);
    expect(new Budget(storage).used(NOW)).toBe(1);
  });

  it('backs off after a 403 or 429 until the reset', async () => {
    const b = new Budget();
    const reset = NOW + 20 * MIN;
    const denied: FetchLike = async () => ({ ok: false, status: 403, json: async () => ({}), headers: { get: (h) => (h === 'x-ratelimit-reset' ? String(reset / 1000) : null) } });
    await b.wrap(denied, () => NOW)('https://api.github.com/x');
    expect(b.blocked(NOW + MIN)).toBe(true);
    expect(b.allows(1, NOW + MIN)).toBe(false);
    expect(b.blocked(reset + 1)).toBe(false);
    const limited = new Budget();
    await limited.wrap(async () => ({ ok: false, status: 429, json: async () => ({}) }), () => NOW)('https://api.github.com/x');
    expect(limited.blocked(NOW + 30 * MIN)).toBe(true);
  });

  it('sends nothing while backing off', async () => {
    const b = new Budget();
    b.block(NOW + 10 * MIN, NOW);
    let sent = 0;
    const res = await b.wrap(async () => {
      sent++;
      return { ok: true, status: 200, json: async () => [] };
    }, () => NOW + MIN)('https://api.github.com/x');
    expect(sent).toBe(0);
    expect(res.status).toBe(429);
  });

  it('keeps its count across loads in a page whose storage is missing or throws', () => {
    const throwing = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } };
    new Budget(durable(throwing)).record(NOW);
    expect(new Budget(durable(undefined)).used(NOW)).toBe(1);
  });

  it('survives a corrupt entry', () => {
    const storage = memoryStorage();
    storage.setItem('trailhead.github.calls.v1', '{not json');
    expect(new Budget(storage).used(NOW)).toBe(0);
  });
});

/** A fake GitHub: `repoPages` pages of repos for user `me`, an events feed, and per-repo runs, pulls, branches and releases. */
function fakeGithub(repoPages: number, opts: { events?: unknown[]; runs?: (repo: string) => unknown[]; pulls?: (repo: string) => unknown[] } = {}) {
  const calls: { url: string; at: number }[] = [];
  let clock = NOW;
  const repos = Array.from({ length: repoPages * 100 - 1 }, (_, i) => ({
    name: `r${i}`,
    html_url: `https://github.com/me/r${i}`,
    fork: false,
    archived: false,
    created_at: iso(NOW - 400 * DAY_MS),
    // Ten active repos, the rest quiet.
    pushed_at: iso(NOW - (i < 10 ? i : 100 + i) * DAY_MS),
    default_branch: 'main',
  }));
  const json = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
  const fetch: FetchLike = async (url) => {
    calls.push({ url, at: clock });
    const u = new URL(url);
    const page = Number(u.searchParams.get('page') ?? 1);
    if (u.pathname === '/users/me/repos') return json(repos.slice((page - 1) * 100, page * 100));
    if (u.pathname === '/users/me/events/public') return json(opts.events ?? []);
    const m = /^\/repos\/me\/([^/]+)\/(.+)$/.exec(u.pathname);
    if (!m) return { ok: false, status: 404, json: async () => ({}) };
    const [, repo, rest] = m as unknown as [string, string, string];
    if (rest.startsWith('branches/')) return json({ commit: { sha: `${repo}-head` } });
    if (rest === 'actions/runs') return json({ workflow_runs: opts.runs?.(repo) ?? [] });
    if (rest === 'pulls') return json(opts.pulls?.(repo) ?? []);
    if (rest === 'releases') return json([]);
    return { ok: false, status: 404, json: async () => ({}) };
  };
  return { fetch, calls, set: (t: number) => (clock = t), now: () => clock };
}

describe('loadGithub', () => {
  it('closes a repo whose push CI failed, counts its PRs, and checks only the six most recently touched active repos', async () => {
    const gh = fakeGithub(1, {
      runs: (repo) => (repo === 'r0' ? [run(1, 'build', 'failure')] : [run(1, 'build', 'success')]),
      pulls: (repo) => (repo === 'r1' ? [{ number: 7, draft: false, user: { login: 'nic', type: 'User' } }] : []),
    });
    const storage = memoryStorage();
    const { inputs } = await loadGithub('me', { fetch: gh.fetch, storage, clock: gh.now });
    const condition = (name: string) => conditionOf(inputs.find((p) => p.name === name)!.health, NOW);
    expect(condition('r0')).toBe('closed');
    expect(condition('r1')).toBe('building');
    expect(condition('r2')).toBe('open');
    expect(condition('r50')).toBe('overgrown');
    const checked = new Set(gh.calls.map((c) => /\/repos\/me\/([^/]+)\//.exec(c.url)?.[1]).filter(Boolean));
    expect([...checked].sort()).toEqual(['r0', 'r1', 'r2', 'r3', 'r4', 'r5']);
    // No requests for quiet repos: their CI can't have changed.
    expect(gh.calls.some((c) => c.url.includes('/repos/me/r50/'))).toBe(false);
    // Saved, so a reload spends nothing on health for half an hour.
    expect(readHealthCache(storage).get('https://github.com/me/r0')?.ci?.state).toBe('failed');
    const before = gh.calls.length;
    gh.set(NOW + 10 * MIN);
    await loadGithub('me', { fetch: gh.fetch, storage, clock: gh.now });
    expect(gh.calls.length - before).toBe(2);
  });

  it('takes the head commit from a push event instead of asking for the branch', async () => {
    const gh = fakeGithub(1, { events: [push('me/r0', 'refs/heads/main', 'evt-sha', NOW)] });
    await loadGithub('me', { fetch: gh.fetch, storage: memoryStorage(), clock: gh.now });
    expect(gh.calls.some((c) => c.url.includes('/repos/me/r0/branches/'))).toBe(false);
    expect(gh.calls.some((c) => c.url.includes('/repos/me/r0/actions/runs?head_sha=evt-sha&branch=main&event=push'))).toBe(true);
    expect(gh.calls.some((c) => c.url.includes('/repos/me/r1/branches/main'))).toBe(true);
  });

  it('asks for the branch when the push event is older than the repo\'s last push', async () => {
    const gh = fakeGithub(1, { events: [push('me/r1', 'refs/heads/main', 'stale', NOW - 3 * DAY_MS)] });
    await loadGithub('me', { fetch: gh.fetch, storage: memoryStorage(), clock: gh.now });
    expect(gh.calls.some((c) => c.url.includes('/repos/me/r1/branches/main'))).toBe(true);
  });

  it('shows the last good repos, with their conditions, while GitHub is refusing', async () => {
    const gh = fakeGithub(1, { runs: () => [run(1, 'build', 'failure')] });
    const storage = memoryStorage();
    await loadGithub('me', { fetch: gh.fetch, storage, clock: gh.now });
    new Budget(storage).block(NOW + HOUR_MS, NOW);
    let sent = 0;
    const counting: FetchLike = (url, init) => {
      sent++;
      return gh.fetch(url, init);
    };
    gh.set(NOW + 5 * MIN);
    const { inputs, keptAt } = await loadGithub('me', { fetch: counting, storage, clock: gh.now });
    expect(keptAt).toBe(NOW);
    expect(keptNote(keptAt!, gh.now())).toBe('github unavailable, showing data from 5 min ago');
    expect(sent).toBe(0);
    expect(inputs.map((p) => p.name)).toContain('r0');
    expect(conditionOf(inputs.find((p) => p.name === 'r0')!.health, gh.now())).toBe('closed');
    // Nothing kept for another user: the refusal stands.
    await expect(loadGithub('someone', { fetch: counting, storage, clock: gh.now })).rejects.toThrow(/429/);
  });

  it('keeps cached conditions when GitHub refuses the health checks', async () => {
    const gh = fakeGithub(1, { runs: () => [run(1, 'build', 'failure')] });
    const storage = memoryStorage();
    await loadGithub('me', { fetch: gh.fetch, storage, clock: gh.now });
    gh.set(NOW + 40 * MIN);
    const refusing: FetchLike = async (url, init) => (url.includes('/repos/me/') ? { ok: false, status: 500, json: async () => ({}) } : gh.fetch(url, init));
    const { inputs, keptAt } = await loadGithub('me', { fetch: refusing, storage, clock: gh.now });
    expect(keptAt).toBeUndefined();
    expect(conditionOf(inputs.find((p) => p.name === 'r0')!.health, gh.now())).toBe('closed');
  });

  for (const pages of [1, 3]) {
    it(`never passes 60 calls in any hour over a day of 5-minute refreshes (${pages} page${pages > 1 ? 's' : ''} of repos)`, async () => {
      const gh = fakeGithub(pages);
      const storage = memoryStorage();
      let health = 0;
      for (let t = NOW; t < NOW + DAY_MS; t += 5 * MIN) {
        gh.set(t);
        await loadGithub('me', { fetch: gh.fetch, storage, clock: gh.now });
      }
      for (const c of gh.calls) {
        const inHour = gh.calls.filter((d) => d.at > c.at - 60 * MIN && d.at <= c.at).length;
        expect(inHour).toBeLessThanOrEqual(60);
      }
      health = gh.calls.filter((c) => c.url.includes('/repos/me/')).length;
      // The repo list is never given up for health: every refresh fetched it.
      expect(gh.calls.filter((c) => c.url.includes('/users/me/repos') && c.url.endsWith('page=1')).length).toBe(DAY_MS / (5 * MIN));
      // With one page, health uses what is left: 26 calls an hour. With three, the repo list and events take 48 of the 50, and a check
      // needs at least 3 calls here (no push events, so the branch is asked for), so health waits rather than overspend.
      if (pages === 1) expect(health).toBeGreaterThan(20 * 24);
      else expect(health).toBe(0);
    }, 30_000);
  }
});

describe('refreshHealth', () => {
  const t = { fullName: 'me/a', defaultBranch: 'main', pushedAt: NOW - DAY_MS, lastTouched: NOW - DAY_MS, url: 'https://github.com/me/a' };
  const releaseEvent = (tag: string, at: number) => ({
    type: 'ReleaseEvent', created_at: iso(at), repo: { name: 'me/a' }, payload: { action: 'published', release: { tag_name: tag, published_at: iso(at) } },
  });

  it('reads the releases list once a day even when the events feed shows a release, so a deleted one ends race day', async () => {
    const urls: string[] = [];
    const fetch: FetchLike = async (url) => {
      urls.push(url);
      return { ok: true, status: 200, json: async () => (url.includes('/releases') ? [] : url.includes('/actions/') ? { workflow_runs: [] } : url.includes('/branches/') ? { commit: { sha: 's' } } : []) };
    };
    const cache = new Map<string, Health>([[t.url, { pushedAt: t.pushedAt, release: { tag: 'v2', at: NOW - 2 * HOUR_MS }, releaseCheckedAt: NOW - 2 * DAY_MS }]]);
    const out = await refreshHealth([t], [releaseEvent('v2', NOW - 2 * HOUR_MS)], cache, fetch, new Budget(), () => NOW);
    expect(urls.some((u) => u.includes('/releases'))).toBe(true);
    expect(conditionOf(out.get(t.url), NOW)).toBe('open');
  });

  it('checks a cheaper repo when the one before it needs more calls than are left', async () => {
    const recent = (name: string, ago: number) => ({ ...t, fullName: `me/${name}`, url: `https://github.com/me/${name}`, lastTouched: NOW - ago });
    const a = recent('a', MIN), b = recent('b', 2 * MIN);
    // Both had their releases read an hour ago; only b's head is in the events feed, so a needs 3 calls and b needs 2.
    const cache = new Map<string, Health>([a, b].map((x) => [x.url, { pushedAt: x.pushedAt, releaseCheckedAt: NOW - HOUR_MS }]));
    const budget = new Budget(memoryStorage(), 2);
    const urls: string[] = [];
    const fetch: FetchLike = async (url) => {
      urls.push(url);
      return { ok: true, status: 200, json: async () => (url.includes('/actions/') ? { workflow_runs: [] } : []) };
    };
    await refreshHealth([a, b], [push('me/b', 'refs/heads/main', 'b-head', NOW)], cache, fetch, budget, () => NOW);
    expect(urls.some((u) => u.includes('/repos/me/a/'))).toBe(false);
    expect(urls.filter((u) => u.includes('/repos/me/b/'))).toHaveLength(2);
  });

  it('ignores a release event from before the list was last read', async () => {
    const cache = new Map<string, Health>([[t.url, { pushedAt: t.pushedAt, releaseCheckedAt: NOW - HOUR_MS, checkedAt: NOW - MIN }]]);
    const deleted = await refreshHealth([t], [releaseEvent('v2', NOW - 2 * HOUR_MS)], cache, async () => ({ ok: false, status: 500, json: async () => ({}) }), new Budget(), () => NOW);
    expect(deleted.get(t.url)?.release).toBeUndefined();
    const fresh = await refreshHealth([t], [releaseEvent('v3', NOW - MIN)], cache, async () => ({ ok: false, status: 500, json: async () => ({}) }), new Budget(), () => NOW);
    expect(fresh.get(t.url)?.release?.tag).toBe('v3');
  });

  it('keeps the cached health of repos it wasn\'t asked about, such as another user\'s', async () => {
    const other: Health = { pushedAt: NOW - DAY_MS, ci: { state: 'failed', failed: ['build'], sha: 'x', at: NOW - MIN } };
    const out = await refreshHealth([], [], new Map([['https://github.com/them/x', other]]), async () => ({ ok: true, status: 200, json: async () => [] }), new Budget(), () => NOW);
    expect(out.get('https://github.com/them/x')).toEqual(other);
  });

  const target = (name: string, pushedDaysAgo: number): HealthTarget => ({
    fullName: `me/${name}`, defaultBranch: 'main', pushedAt: NOW - pushedDaysAgo * DAY_MS, lastTouched: NOW - pushedDaysAgo * DAY_MS, url: `https://github.com/me/${name}`,
  });

  it('makes no request once the budget is spent', async () => {
    const budget = new Budget(memoryStorage());
    for (let i = 0; i < HEALTH.cap; i++) budget.record(NOW);
    let calls = 0;
    const out = await refreshHealth([target('a', 1)], [], new Map(), async () => {
      calls++;
      return { ok: true, status: 200, json: async () => [] };
    }, budget, () => NOW);
    expect(calls).toBe(0);
    expect(out.get('https://github.com/me/a')).toEqual({ pushedAt: NOW - DAY_MS } satisfies Health);
  });
});
