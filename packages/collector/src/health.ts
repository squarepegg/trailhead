import { execFile } from 'node:child_process';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { promisify } from 'node:util';
import {
  Budget, CONDITIONS, DAY_MS, HEALTH, listPublicRepos, mergeHealth,
  readHealthCache, refreshHealth, writeHealthCache, type FetchLike, type StorageLike,
} from '@viz/core';

export const POLL_MS = 10 * 60_000;
export interface HealthStore extends StorageLike { save?(): Promise<void> }

/** One atomic write per poll, not per request. A read-only or full disk leaves the in-memory budget intact. */
export async function healthFile(path: string): Promise<HealthStore> {
  const entries = new Map<string, string>();
  try {
    const data: unknown = JSON.parse(await readFile(path, 'utf8'));
    if (data && typeof data === 'object') {
      for (const [key, value] of Object.entries(data)) if (typeof value === 'string') entries.set(key, value);
    }
  } catch {
    // First run or corrupt file.
  }
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => void entries.set(key, value),
    async save() {
      const tmp = `${path}.${process.pid}.tmp`;
      try {
        await mkdir(dirname(path), { recursive: true });
        await writeFile(tmp, JSON.stringify(Object.fromEntries(entries)), { mode: 0o600 });
        await rename(tmp, path);
      } catch {
        console.error('Could not persist GitHub health; keeping it in memory.');
      }
    },
  };
}

/** Keep credentials inside gh. Only push runs carry a repository visibility flag we can verify after a transfer or visibility change. */
export const ghActions: FetchLike = async (url) => {
  try {
    const { pathname, search } = new URL(url);
    const { stdout } = await promisify(execFile)('gh', ['api', '--hostname', 'github.com', pathname + search], {
      timeout: 15_000, maxBuffer: 8 * 1024 * 1024,
    });
    return { ok: true, status: 200, json: async () => JSON.parse(stdout) };
  } catch (err) {
    // Never forward gh stderr, which can include local account information.
    const status = err instanceof Error ? Number(/HTTP (\d{3})/.exec(err.message)?.[1]) || 503 : 503;
    return { ok: false, status, json: async () => null };
  }
};

function publicRun(run: unknown, fullName: string): boolean {
  if (!run || typeof run !== 'object' || !('repository' in run)) return false;
  const r = run.repository;
  return !!r && typeof r === 'object' && 'private' in r && r.private === false && 'full_name' in r &&
    typeof r.full_name === 'string' && r.full_name.toLowerCase() === fullName;
}

function publicChecks(request: FetchLike, actions: FetchLike): FetchLike {
  return async (url, init) => {
    if (!url.includes('/actions/runs?')) return request(url, init);
    const res = await actions(url, init);
    if (!res.ok) return res;
    const data = await res.json();
    const fullName = new URL(url).pathname.split('/').slice(2, 4).join('/').toLowerCase();
    const valid = data && typeof data === 'object' && 'workflow_runs' in data && Array.isArray(data.workflow_runs) &&
      data.workflow_runs.every((run: unknown) => publicRun(run, fullName));
    return { ok: !!valid, status: valid ? 200 : 502, json: async () => valid ? data : undefined };
  };
}

export async function publicHealth(user: string, request: FetchLike, store: HealthStore, clock = Date.now, actions?: FetchLike) {
  const total = new Budget(store);
  let calls = 0;
  const counted = total.wrap((url, init) => { calls++; return request(url, init); }, clock);
  try {
    const repos = await listPublicRepos(user, counted);
    let events: unknown[] | undefined;
    try {
      const res = await counted(`https://api.github.com/users/${encodeURIComponent(user)}/events/public?per_page=100`);
      const body = res.ok ? await res.json() : undefined;
      if (Array.isArray(body)) events = body;
    } catch {
      // A missing feed is not evidence that a quiet repo's PRs closed.
    }
    const now = clock();
    const cache = readHealthCache(store);
    const targets = repos.map((r) => ({
      url: r.url.toLowerCase(), fullName: r.url.slice('https://github.com/'.length),
      pushedAt: r.pushedAt, defaultBranch: r.defaultBranch, lastTouched: r.pushedAt ?? r.createdAt,
    }));
    const byRepo = new Map(targets.map((t) => [t.fullName.toLowerCase(), t]));
    for (const event of events ?? []) {
      if (!event || typeof event !== 'object' || !('repo' in event) || !('created_at' in event)) continue;
      const repo = event.repo;
      if (!repo || typeof repo !== 'object' || !('name' in repo) || typeof repo.name !== 'string') continue;
      const target = byRepo.get(repo.name.toLowerCase());
      const at = typeof event.created_at === 'string' ? Date.parse(event.created_at) : NaN;
      if (target && at > target.lastTouched) target.lastTouched = at;
    }
    // Keep room for future list pages and events, including on a cold start.
    const checks = new Budget(store, Math.max(0, HEALTH.cap - calls * Math.ceil(3_600_000 / POLL_MS)), 'checks');
    const health = await refreshHealth(targets, events ?? [], cache,
      actions ? publicChecks(request, actions) : request, {
        allows: (n, at) => total.allows(n, at) && checks.allows(n, at),
        record: (at) => { total.record(at); checks.record(at); },
        watch: (fetchFn, at) => total.watch(fetchFn, at),
      }, clock);
    for (const t of targets) {
      if (t.pushedAt !== null && now - t.pushedAt < CONDITIONS.quietDays * DAY_MS) continue;
      const previous = cache.get(t.url);
      const h = health.get(t.url)!;
      if (!events) health.set(t.url, mergeHealth(previous, { pushedAt: t.pushedAt }, now));
      // No PRs on idle repos: there is nothing to expire, so don't rewrite these rows every poll.
      else if (!h.openPrs) delete h.checkedAt;
      else if (previous?.openPrs === h.openPrs && previous.checkedAt && now - previous.checkedAt < HEALTH.everyMs) h.checkedAt = previous.checkedAt;
    }
    writeHealthCache(store, health);
    return { repos, health };
  } finally {
    await store.save?.();
  }
}
