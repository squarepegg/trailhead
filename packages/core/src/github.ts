import { DAY_MS } from './trail.ts';
import type { Activity, ProjectInput } from './types.ts';

/** The slice of `fetch` we use, so this runs in the browser and in Node and can be faked in tests. */
export type FetchLike = (
  url: string,
  init?: { headers?: Record<string, string> },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

/** A repo anyone can see on github.com/<user>. */
export interface PublicRepo {
  name: string;
  /** https://github.com/<user>/<name> */
  url: string;
  fork: boolean;
  archived: boolean;
  createdAt: number;
  pushedAt: number | null;
}

interface ApiRepo {
  name: string;
  html_url: string;
  fork: boolean;
  archived: boolean;
  created_at: string;
  pushed_at: string | null;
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
      });
    }
    if (batch.length < 100) break;
  }
  return all.filter(isOwnWork);
}

interface GithubEvent {
  type: string;
  created_at: string;
  repo: { name: string };
}

const PUSH_WEIGHT = 3;
const OTHER_WEIGHT = 0.3;

async function events(user: string): Promise<GithubEvent[]> {
  const res = await fetch(`https://api.github.com/users/${user}/events/public?per_page=100`, {
    headers: { accept: 'application/vnd.github+json' },
  });
  if (!res.ok) throw new Error(`events: ${res.status}`);
  return (await res.json()) as GithubEvent[];
}

/**
 * A user's public repos as projects: real names, real links, real activity.
 * Unauthenticated, so it sees public repos and the last ~100 public events only.
 */
export async function fetchGithubProjects(user: string): Promise<ProjectInput[]> {
  const [repos, recent] = await Promise.all([listPublicRepos(user, fetch), events(user)]);

  const byRepo = new Map<string, Activity[]>();
  for (const e of recent) {
    const name = e.repo.name.split('/')[1] ?? e.repo.name;
    const list = byRepo.get(name) ?? [];
    list.push({ ts: Date.parse(e.created_at), weight: e.type === 'PushEvent' ? PUSH_WEIGHT : OTHER_WEIGHT });
    byRepo.set(name, list);
  }

  return repos.map((r) => {
    const activity = byRepo.get(r.name) ?? [];
    // Events only reach back a few weeks; fall back to the last push for older repos.
    if (activity.length === 0 && r.pushedAt) activity.push({ ts: r.pushedAt, weight: PUSH_WEIGHT });
    return { path: r.url, name: r.name, url: r.url, firstSeen: r.createdAt, activity };
  });
}
