import { Budget, durable, HEALTH, readHealthCache, refreshHealth, writeHealthCache, type Spender, type StorageLike } from './health.ts';
import { DAY_MS } from './trail.ts';
import type { Activity, ProjectInput } from './types.ts';

/** The slice of `fetch` we use, so this runs in the browser and in Node and can be faked in tests. */
export type FetchLike = (
  url: string,
  init?: { headers?: Record<string, string> },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown>; headers?: { get(name: string): string | null } }>;

/** A repo anyone can see on github.com/<user>. */
export interface PublicRepo {
  name: string;
  /** https://github.com/<user>/<name> */
  url: string;
  fork: boolean;
  archived: boolean;
  createdAt: number;
  pushedAt: number | null;
  /** The default branch, for finding its head commit's CI. */
  defaultBranch: string;
}

interface ApiRepo {
  name: string;
  html_url: string;
  fork: boolean;
  archived: boolean;
  created_at: string;
  pushed_at: string | null;
  default_branch?: string;
}

/** Archived repos and forks you never pushed to aren't your work (a fork's `pushed_at` is often just the upstream's). */
export function isOwnWork(r: PublicRepo): boolean {
  if (r.archived) return false;
  return !r.fork || (r.pushedAt ?? r.createdAt) - r.createdAt > DAY_MS;
}

/**
 * The repos Trailhead may show: what github.com lists publicly for `user`.
 * Unauthenticated on purpose, so private repos can never appear.
 */
export async function listPublicRepos(user: string, fetchFn: FetchLike): Promise<PublicRepo[]> {
  const all: PublicRepo[] = [];
  for (let page = 1; ; page++) {
    const res = await fetchFn(`https://api.github.com/users/${encodeURIComponent(user)}/repos?type=owner&per_page=100&page=${page}`, {
      headers: { accept: 'application/vnd.github+json' },
    });
    if (!res.ok) throw new Error(`GitHub returned ${res.status} listing ${user}'s repos`);
    const batch = (await res.json()) as ApiRepo[];
    for (const r of batch) {
      all.push({
        name: r.name,
        url: r.html_url,
        fork: r.fork,
        archived: r.archived,
        createdAt: Date.parse(r.created_at),
        pushedAt: r.pushed_at ? Date.parse(r.pushed_at) : null,
        defaultBranch: r.default_branch || 'main',
      });
    }
    if (batch.length < 100) break;
  }
  return all.filter(isOwnWork);
}

const PUSH_WEIGHT = 3;
const OTHER_WEIGHT = 0.3;

async function events(user: string, fetchFn: FetchLike): Promise<GithubEvent[]> {
  const res = await fetchFn(`https://api.github.com/users/${encodeURIComponent(user)}/events/public?per_page=100`, {
    headers: { accept: 'application/vnd.github+json' },
  });
  if (!res.ok) throw new Error(`events: ${res.status}`);
  const body = await res.json();
  return Array.isArray(body) ? (body as GithubEvent[]) : [];
}

/** Repos as projects, with the activity the events feed shows for each. */
function toInputs(repos: readonly PublicRepo[], recent: readonly GithubEvent[]): ProjectInput[] {
  const byRepo = new Map<string, Activity[]>();
  for (const e of recent) {
    const name = e.repo.name.toLowerCase();
    const list = byRepo.get(name) ?? [];
    list.push({ ts: Date.parse(e.created_at), weight: e.type === 'PushEvent' ? PUSH_WEIGHT : OTHER_WEIGHT });
    byRepo.set(name, list);
  }
  return repos.map((r) => {
    const activity = byRepo.get(r.url.slice('https://github.com/'.length).toLowerCase()) ?? [];
    // Events only reach back a few weeks; fall back to the last push for older repos.
    if (activity.length === 0 && r.pushedAt) activity.push({ ts: r.pushedAt, weight: PUSH_WEIGHT });
    return { path: r.url, name: r.name, url: r.url, firstSeen: r.createdAt, activity };
  });
}

/**
 * A user's public repos as projects: real names, real links, real activity.
 * Unauthenticated, so it sees public repos and the last ~100 public events only.
 */
export async function fetchGithubProjects(user: string, fetchFn: FetchLike = fetch): Promise<ProjectInput[]> {
  const [repos, recent] = await Promise.all([listPublicRepos(user, fetchFn), events(user, fetchFn)]);
  return toInputs(repos, recent);
}

export interface LoadOptions {
  fetch?: FetchLike;
  /** Where the call count and the health cache live: `localStorage` in the browser, so a reload or the game reuses them. */
  storage?: StorageLike;
  clock?: () => number;
  /** How often the caller loads (the dashboard: every 5 minutes), so the repo list and events calls still to come are kept out of the health budget. */
  everyMs?: number;
}

/**
 * `fetchGithubProjects`, with each repo's health (CI, open PRs, releases) for its trail condition, within the unauthenticated budget
 * (docs/TRAIL-CONDITIONS.md). The repo list and events always go out and are counted; a health check is skipped when it would take the
 * rolling hour past the cap, and cached health is shown meanwhile.
 */
/** The status line for repos kept from an earlier load: "github unavailable, showing data from 12 min ago". */
export function keptNote(keptAt: number, now: number): string {
  const min = Math.max(0, Math.round((now - keptAt) / 60_000));
  const age = min < 1 ? 'just now' : min < 90 ? `${min} min ago` : `${Math.round(min / 60)} h ago`;
  return `github unavailable, showing data from ${age}`;
}

/** What `loadGithub` got: the repos, and when GitHub refused, the time of the last good list they are from. */
export interface GithubLoad {
  inputs: ProjectInput[];
  /** Set when GitHub refused (or the page is backing off) and `inputs` are the last good list, kept from then. */
  keptAt?: number;
}

export async function loadGithub(user: string, options: LoadOptions = {}): Promise<GithubLoad> {
  const fetchFn = options.fetch ?? fetch;
  const clock = options.clock ?? Date.now;
  const storage = durable(options.storage);
  const total = new Budget(storage);
  let calls = 0;
  const counted = total.wrap((url, init) => {
    calls++;
    return fetchFn(url, init);
  }, clock);
  let repos: PublicRepo[];
  let recent: GithubEvent[];
  try {
    [repos, recent] = await Promise.all([listPublicRepos(user, counted), events(user, counted)]);
  } catch (err) {
    // Refused (or backing off after an earlier refusal): the last good list, with its cached health, rather than nothing. The game
    // would otherwise fall back to simulated repos when opened from a dashboard showing real ones.
    const kept = readInputs(storage, user, clock());
    if (!kept) throw err;
    const cache = readHealthCache(storage);
    return {
      keptAt: kept.at,
      inputs: kept.inputs.map((p) => {
        const h = cache.get(p.url!);
        return h ? { ...p, health: h } : p;
      }),
    };
  }
  // The repo list and events go out every load whatever the budget says. Health may only use what they leave in any hour, or a burst of
  // checks now plus the loads still to come this hour would pass the cap (GitHub allows 60).
  const perHour = Math.ceil(3_600_000 / (options.everyMs ?? 5 * 60_000)) * calls;
  const health = new Budget(storage, Math.max(0, HEALTH.cap - perHour), 'trailhead.github.health-calls.v1');
  const spend: Spender = {
    allows: (n, now) => total.allows(n, now) && health.allows(n, now),
    record: (now) => {
      total.record(now);
      health.record(now);
    },
    watch: (f, c) => total.watch(f, c),
  };
  const inputs = toInputs(repos, recent);
  writeInputs(storage, user, inputs, clock());
  const lastTouched = (p: ProjectInput) => Math.max(p.firstSeen, ...p.activity.map((a) => a.ts));
  const targets = repos.map((r, i) => ({
    fullName: r.url.replace(/^https:\/\/github\.com\//, ''),
    defaultBranch: r.defaultBranch,
    pushedAt: r.pushedAt,
    lastTouched: lastTouched(inputs[i]!),
    url: r.url,
  }));
  const checked = await refreshHealth(targets, recent, readHealthCache(storage), fetchFn, spend, clock);
  writeHealthCache(storage, checked);
  return {
    inputs: inputs.map((p) => {
      const h = checked.get(p.url!);
      return h ? { ...p, health: h } : p;
    }),
  };
}

/** The last good repo list for a user is kept this long, for when GitHub refuses. */
const KEEP_INPUTS_MS = DAY_MS;
const inputsKey = (user: string) => `trailhead.github.repos.v1:${user.toLowerCase()}`;

function writeInputs(storage: StorageLike, user: string, inputs: readonly ProjectInput[], now: number): void {
  try {
    storage.setItem(inputsKey(user), JSON.stringify({ at: now, inputs }));
  } catch {
    // Refused: a later refusal shows nothing new, as before.
  }
}

function readInputs(storage: StorageLike, user: string, now: number): { at: number; inputs: ProjectInput[] } | null {
  try {
    const raw = JSON.parse(storage.getItem(inputsKey(user)) ?? 'null') as { at?: unknown; inputs?: unknown } | null;
    if (!raw || typeof raw.at !== 'number' || now - raw.at > KEEP_INPUTS_MS || !Array.isArray(raw.inputs)) return null;
    return { at: raw.at, inputs: raw.inputs as ProjectInput[] };
  } catch {
    return null;
  }
}

interface GithubEvent {
  type: string;
  created_at: string;
  repo: { name: string };
}
