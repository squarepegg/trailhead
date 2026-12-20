import { CONDITIONS, mergeHealth, type Health, type HealthUpdate } from './condition.ts';
import type { FetchLike } from './github.ts';
import { DAY_MS } from './trail.ts';

/** How the hosted page spends its unauthenticated GitHub budget on health (docs/TRAIL-CONDITIONS.md, "Rate budget"). */
export const HEALTH = {
  /** The most recently touched repos that get health checks: the repo lap's six. */
  repos: 6,
  /** How often each of them is checked. */
  everyMs: 30 * 60_000,
  /** The releases list is asked for once this often per checked repo; the events feed catches new releases between. */
  releaseEveryMs: DAY_MS,
  /** Calls in a rolling hour that a health check may take the page to. GitHub allows 60 unauthenticated. */
  cap: 50,
  /** A push event this much older than `pushed_at` still counts as the head (clocks and event delays). */
  pushSlackMs: 60_000,
} as const;

const HOUR_MS = 3_600_000;

// --- parsing --------------------------------------------------------------
// GitHub's payloads are read defensively: anything malformed is no data, and no data is Open, never Closed.

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const str = (x: unknown): string | undefined => (typeof x === 'string' ? x : undefined);
const time = (x: unknown): number | undefined => {
  const t = typeof x === 'string' ? Date.parse(x) : NaN;
  return Number.isFinite(t) ? t : undefined;
};

/** A bot account: Dependabot, Renovate and the like. Their PRs don't make a trail under construction. */
export function isBot(user: unknown): boolean {
  if (!isObject(user)) return false;
  return user.type === 'Bot' || (str(user.login) ?? '').endsWith('[bot]');
}

/** One public event, as much of it as health needs. */
export interface GithubEvent {
  type: string;
  created_at: string;
  repo: { name: string };
  actor?: { login?: string; type?: string };
  payload?: Record<string, unknown>;
}

const forRepo = (events: readonly unknown[], fullName: string): GithubEvent[] =>
  events.filter((e): e is GithubEvent => isObject(e) && isObject(e.repo) && str(e.repo.name)?.toLowerCase() === fullName.toLowerCase() && typeof e.type === 'string');

/** The default branch's head commit from the newest push to it in the events feed, or null when the feed has none. */
export function headFromEvents(events: readonly unknown[], fullName: string, branch: string): { sha: string; at: number } | null {
  let best: { sha: string; at: number } | null = null;
  for (const e of forRepo(events, fullName)) {
    if (e.type !== 'PushEvent' || !isObject(e.payload)) continue;
    const sha = str(e.payload.head);
    const at = time(e.created_at);
    if (e.payload.ref !== `refs/heads/${branch}` || !sha || at === undefined) continue;
    if (!best || at > best.at) best = { sha, at };
  }
  return best;
}

/** The head commit from `GET /repos/{o}/{r}/branches/{branch}`. */
export function headFromBranch(json: unknown): string | null {
  return isObject(json) && isObject(json.commit) ? (str(json.commit.sha) ?? null) : null;
}

/** The newest published release in the events feed. */
export function releaseFromEvents(events: readonly unknown[], fullName: string): Health['release'] | null {
  let best: Health['release'] | null = null;
  for (const e of forRepo(events, fullName)) {
    if (e.type !== 'ReleaseEvent' || !isObject(e.payload) || e.payload.action !== 'published' || !isObject(e.payload.release)) continue;
    const r = e.payload.release;
    const tag = str(r.tag_name);
    const at = time(r.published_at) ?? time(e.created_at);
    if (!tag || at === undefined || r.draft === true) continue;
    if (!best || at > best.at) best = { tag, at };
  }
  return best;
}

/** The newest release from `GET /repos/{o}/{r}/releases?per_page=1`; null when there is none; undefined when the payload is malformed. */
export function releaseFrom(json: unknown): Health['release'] | null | undefined {
  if (!Array.isArray(json)) return undefined;
  const r = json.find((x) => isObject(x) && x.draft !== true);
  if (!isObject(r)) return null;
  const tag = str(r.tag_name);
  const at = time(r.published_at) ?? time(r.created_at);
  return tag && at !== undefined ? { tag, at } : null;
}

/**
 * Open, non-draft PRs by people from `GET /repos/{o}/{r}/pulls?state=open&per_page=100`. Only the first page is read, so a page of 100
 * that all count is 100, meaning 100 or more; drafts and bots on it are left out first, so a page of 100 Dependabot PRs is 0.
 */
export function openPrsFrom(json: unknown): number | undefined {
  if (!Array.isArray(json)) return undefined;
  return Math.min(100, json.filter((p) => isObject(p) && p.draft !== true && !isBot(p.user)).length);
}

/** What a PR event says about whether the PR is open and ready; undefined for actions that change neither (edited, labeled, review_requested, ...). */
const PR_STATE: Record<string, boolean> = { opened: true, reopened: true, ready_for_review: true, closed: false, converted_to_draft: false };

/**
 * PRs opened (or reopened) and not closed since, by people, from the events feed alone: how a repo idle 60 days or more, which gets no
 * requests, can still be under construction. PRs opened before the feed's reach are not counted. A PR's author decides whether it is a
 * bot's, so a bot closing or merging a person's PR still closes it; the actor stands in only when the payload doesn't name the author,
 * and then only for the event that opens it.
 */
export function openPrsFromEvents(events: readonly unknown[], fullName: string): number {
  const latest = new Map<number, { at: number; open: boolean }>();
  for (const e of forRepo(events, fullName)) {
    if (e.type !== 'PullRequestEvent' || !isObject(e.payload)) continue;
    const pr = isObject(e.payload.pull_request) ? e.payload.pull_request : {};
    const number = typeof e.payload.number === 'number' ? e.payload.number : typeof pr.number === 'number' ? pr.number : undefined;
    const at = time(e.created_at);
    const action = str(e.payload.action) ?? '';
    const state = PR_STATE[action];
    if (number === undefined || at === undefined || state === undefined) continue;
    const bot = isObject(pr.user) ? isBot(pr.user) : state && isBot(e.actor);
    if (bot) continue;
    const prev = latest.get(number);
    if (prev && prev.at > at) continue;
    // Opened as a draft isn't ready yet; `ready_for_review` opens it later.
    latest.set(number, { at, open: state && !((action === 'opened' || action === 'reopened') && pr.draft === true) });
  }
  return [...latest.values()].filter((p) => p.open).length;
}

/**
 * CI on one commit from `GET /repos/{o}/{r}/actions/runs?head_sha=&event=push&per_page=100`. Only the latest run of each workflow counts
 * (so a rerun replaces the run it reran); cancelled, skipped and neutral runs don't count. `failed` if any latest run failed or timed out,
 * else `pending` if one is still running, else `passed`; `none` when no run counts (`mergeHealth` decides whether that is "not started yet").
 * Undefined when the payload is malformed.
 */
export function ciFromRuns(json: unknown, sha: string, at: number, branch?: string): Health['ci'] | undefined {
  if (!isObject(json) || !Array.isArray(json.workflow_runs)) return undefined;
  const latest = new Map<string, { at: number; attempt: number; name: string; status: string; conclusion: string | null }>();
  for (const r of json.workflow_runs) {
    if (!isObject(r)) continue;
    if (r.event !== undefined && r.event !== 'push') continue;
    if (branch !== undefined && typeof r.head_branch === 'string' && r.head_branch !== branch) continue;
    const conclusion = str(r.conclusion) ?? null;
    if (conclusion === 'cancelled' || conclusion === 'skipped' || conclusion === 'neutral') continue;
    const workflow = String(r.workflow_id ?? r.path ?? r.name ?? '');
    const started = time(r.run_started_at) ?? time(r.created_at) ?? 0;
    const attempt = typeof r.run_attempt === 'number' ? r.run_attempt : 1;
    const prev = latest.get(workflow);
    if (prev && (prev.at > started || (prev.at === started && prev.attempt >= attempt))) continue;
    latest.set(workflow, { at: started, attempt, name: str(r.name) ?? workflow, status: str(r.status) ?? '', conclusion });
  }
  const runs = [...latest.values()];
  const failed = runs.filter((r) => r.conclusion === 'failure' || r.conclusion === 'timed_out').map((r) => r.name).sort();
  const state = failed.length ? 'failed' : runs.some((r) => r.status !== 'completed') ? 'pending' : runs.length ? 'passed' : 'none';
  return { state, failed, sha, at };
}

// --- budget ---------------------------------------------------------------

/** The slice of `localStorage` the budget and the cache use, so Node and tests can pass their own. */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** A Map standing in for `localStorage`. */
export function memoryStorage(): StorageLike {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
}

/** Where every load in this page keeps its counts and cache when the browser gives it no storage. */
const pageMemory = memoryStorage();

/**
 * `storage`, or this page's own memory when there is none or it throws (private browsing, a full quota): either way the call count,
 * the backoff and the cache outlive one load, so a page without storage can't check every repo on every refresh.
 */
export function durable(storage: StorageLike | undefined): StorageLike {
  let broken = !storage;
  return {
    getItem(key) {
      if (!broken) {
        try {
          return storage!.getItem(key);
        } catch {
          broken = true;
        }
      }
      return pageMemory.getItem(key);
    },
    setItem(key, value) {
      if (!broken) {
        try {
          storage!.setItem(key, value);
          return;
        } catch {
          broken = true;
        }
      }
      pageMemory.setItem(key, value);
    },
  };
}

/** What a health refresh spends from: a `Budget`, or several at once. */
export interface Spender {
  allows(n: number, now: number): boolean;
  record(now: number): void;
  watch(fetchFn: FetchLike, clock: () => number): FetchLike;
}

/**
 * Counts GitHub calls in a rolling hour, in storage, so a reload or a second app on the same site (the game) shares the count. Best
 * effort: GitHub's limit is per IP, this is per browser. After a 403 or 429 it refuses everything until GitHub's reset.
 */
export class Budget implements Spender {
  readonly #storage: StorageLike;
  readonly #key: string;
  readonly cap: number;

  constructor(storage: StorageLike = memoryStorage(), cap: number = HEALTH.cap, key = 'trailhead.github.calls.v1') {
    this.#storage = storage;
    this.cap = cap;
    this.#key = key;
  }

  #read(now: number): { calls: number[]; until: number } {
    try {
      const raw = JSON.parse(this.#storage.getItem(this.#key) ?? 'null') as unknown;
      if (isObject(raw) && Array.isArray(raw.calls)) {
        const calls = raw.calls.filter((t): t is number => typeof t === 'number' && now - t < HOUR_MS && t <= now + HOUR_MS);
        return { calls, until: typeof raw.until === 'number' ? raw.until : 0 };
      }
    } catch {
      // A corrupt entry starts the count again.
    }
    return { calls: [], until: 0 };
  }

  #write(state: { calls: number[]; until: number }): void {
    try {
      this.#storage.setItem(this.#key, JSON.stringify(state));
    } catch {
      // Storage full or refused: the count is lost, the backoff still applies to this page's own calls.
    }
  }

  /** Calls in the hour before `now`. */
  used(now: number): number {
    return this.#read(now).calls.length;
  }

  /** Whether GitHub told us to stop until its reset. */
  blocked(now: number): boolean {
    return this.#read(now).until > now;
  }

  /** Whether `n` more calls keep the rolling hour within the cap. */
  allows(n: number, now: number): boolean {
    const s = this.#read(now);
    return s.until <= now && s.calls.length + n <= this.cap;
  }

  record(now: number): void {
    const s = this.#read(now);
    s.calls.push(now);
    this.#write(s);
  }

  /** Stop until `until` (epoch ms). */
  block(until: number, now: number): void {
    const s = this.#read(now);
    s.until = Math.max(s.until, until);
    this.#write(s);
  }

  /** `fetchFn`, counting every call, and backing off on a 403 or 429 (see `watch`). */
  wrap(fetchFn: FetchLike, clock: () => number): FetchLike {
    const watched = this.watch(fetchFn, clock);
    return (url, init) => {
      this.record(clock());
      return watched(url, init);
    };
  }

  /**
   * `fetchFn`, backing off on a 403 or 429 until `x-ratelimit-reset` (or an hour when GitHub doesn't say), without counting. While
   * backing off nothing is sent: the call answers 429 itself, so callers keep what they had.
   */
  watch(fetchFn: FetchLike, clock: () => number): FetchLike {
    return async (url, init) => {
      if (this.blocked(clock())) return { ok: false, status: 429, json: async () => ({ message: 'backing off until GitHub resets' }) };
      const res = await fetchFn(url, init);
      if (res.status === 403 || res.status === 429) {
        const reset = Number(res.headers?.get('x-ratelimit-reset'));
        const retry = Number(res.headers?.get('retry-after'));
        const now = clock();
        this.block(Number.isFinite(reset) && reset > 0 ? reset * 1000 : Number.isFinite(retry) && retry > 0 ? now + retry * 1000 : now + HOUR_MS, now);
      }
      return res;
    };
  }
}

// --- cache ----------------------------------------------------------------

const CACHE_KEY = 'trailhead.health.v1';

/** Health by repo address, as last saved. */
export function readHealthCache(storage: StorageLike | undefined): Map<string, Health> {
  const out = new Map<string, Health>();
  try {
    const raw = JSON.parse(storage?.getItem(CACHE_KEY) ?? 'null') as unknown;
    if (isObject(raw)) for (const [url, h] of Object.entries(raw)) if (isObject(h) && (h.pushedAt === null || typeof h.pushedAt === 'number')) out.set(url, h as unknown as Health);
  } catch {
    // A corrupt cache is an empty one.
  }
  return out;
}

export function writeHealthCache(storage: StorageLike | undefined, cache: ReadonlyMap<string, Health>): void {
  try {
    storage?.setItem(CACHE_KEY, JSON.stringify(Object.fromEntries(cache)));
  } catch {
    // Storage full or refused: health is fetched again next time.
  }
}

// --- refresh --------------------------------------------------------------

/** A repo whose health may be checked. */
export interface HealthTarget {
  /** owner/name */
  fullName: string;
  defaultBranch: string;
  pushedAt: number | null;
  /** For picking the most recently touched. */
  lastTouched: number;
  /** The cache key: the repo's address. */
  url: string;
}

/**
 * What the events feed alone says about each repo, folded into `cache`; then, within `budget`, CI, PRs and (once a day) releases for the
 * `HEALTH.repos` most recently touched repos that pushed in the last 60 days and weren't checked in the last 30 minutes. Repos idle 60 days
 * or more get no requests: their CI can't have changed, and a new PR or release still shows in the events feed. Returns the new cache.
 */
export async function refreshHealth(
  targets: readonly HealthTarget[],
  events: readonly unknown[],
  cache: ReadonlyMap<string, Health>,
  fetchFn: FetchLike,
  budget: Spender,
  clock: () => number,
): Promise<Map<string, Health>> {
  const now = clock();
  // Everything cached stays, so another user's repos (the game and the dashboard can show different users) keep their health.
  const out = new Map<string, Health>(cache);
  const quiet = (t: HealthTarget) => t.pushedAt === null || now - t.pushedAt >= CONDITIONS.quietDays * DAY_MS;
  for (const t of targets) {
    const update: HealthUpdate = { pushedAt: t.pushedAt };
    // A release event from before the releases list was last read adds nothing: the list already answered, and it may have said that
    // release was deleted.
    const release = releaseFromEvents(events, t.fullName);
    const listed = cache.get(t.url)?.releaseCheckedAt;
    if (release && (listed === undefined || release.at > listed)) update.release = release;
    if (quiet(t)) {
      update.openPrs = openPrsFromEvents(events, t.fullName);
      update.checkedAt = now;
    }
    out.set(t.url, mergeHealth(cache.get(t.url), update, now));
  }

  const due = targets
    .filter((t) => !quiet(t))
    .sort((a, b) => b.lastTouched - a.lastTouched || a.fullName.localeCompare(b.fullName))
    .slice(0, HEALTH.repos)
    .filter((t) => {
      const h = cache.get(t.url);
      return !h?.checkedAt || now - h.checkedAt >= HEALTH.everyMs;
    });

  // Calls are counted when reserved below, so the checks only watch for a 403 or 429.
  const watched = budget.watch(fetchFn, clock);
  const jobs: Promise<void>[] = [];
  for (const t of due) {
    const previous = out.get(t.url)!;
    const pushed = headFromEvents(events, t.fullName, t.defaultBranch);
    const needsBranch = !pushed || (t.pushedAt !== null && pushed.at < t.pushedAt - HEALTH.pushSlackMs);
    // Once a day whatever the events say, so a deleted release stops being race day.
    const needsRelease = !previous.releaseCheckedAt || now - previous.releaseCheckedAt >= HEALTH.releaseEveryMs;
    const calls = 2 + (needsBranch ? 1 : 0) + (needsRelease ? 1 : 0);
    // Reserve the whole repo's calls up front, so parallel checks can't overshoot the cap between them. A repo that needs more than is
    // left waits; a cheaper one after it (the events feed gave its head, so no branch call) may still fit.
    if (!budget.allows(calls, now)) continue;
    jobs.push(checkRepo(t, needsBranch ? null : pushed!.sha, needsRelease, watched, clock).then((update) => {
      out.set(t.url, mergeHealth(out.get(t.url), update, clock()));
    }));
    for (let i = 0; i < calls; i++) budget.record(now);
  }
  await Promise.all(jobs);
  return out;
}

const API = 'https://api.github.com/repos/';
const HEADERS = { headers: { accept: 'application/vnd.github+json' } };

/** One repo's checks: the head commit if the events feed didn't give it, its push runs, its open PRs, and its newest release if due. */
async function checkRepo(t: HealthTarget, sha: string | null, release: boolean, fetchFn: FetchLike, clock: () => number): Promise<HealthUpdate> {
  const update: HealthUpdate = {};
  const get = async (path: string): Promise<unknown> => {
    try {
      const res = await fetchFn(API + t.fullName.split('/').map(encodeURIComponent).join('/') + path, HEADERS);
      return res.ok ? await res.json() : undefined;
    } catch {
      return undefined;
    }
  };
  const [head, pulls, releases] = await Promise.all([
    sha ? Promise.resolve(sha) : get(`/branches/${encodeURIComponent(t.defaultBranch)}`).then(headFromBranch),
    get('/pulls?state=open&per_page=100'),
    release ? get('/releases?per_page=1') : Promise.resolve(undefined),
  ]);
  const at = clock();
  const prs = openPrsFrom(pulls);
  if (prs !== undefined) {
    update.openPrs = prs;
    update.checkedAt = at;
  }
  if (release) {
    const r = releaseFrom(releases);
    if (r !== undefined) {
      update.latestRelease = r;
      update.releaseCheckedAt = at;
    }
  }
  if (head) {
    // The branch too: another branch at the same commit has push runs of its own, and only the default branch's count.
    const ci = ciFromRuns(await get(`/actions/runs?head_sha=${encodeURIComponent(head)}&branch=${encodeURIComponent(t.defaultBranch)}&event=push&per_page=100`), head, clock(), t.defaultBranch);
    if (ci) update.ci = ci;
  }
  return update;
}
