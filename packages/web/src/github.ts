import { DAY_MS, type Activity, type ProjectInput } from '@viz/core';

interface Repo {
  name: string;
  html_url: string;
  fork: boolean;
  archived: boolean;
  created_at: string;
  pushed_at: string | null;
}
interface GithubEvent {
  type: string;
  created_at: string;
  repo: { name: string };
}

const PUSH_WEIGHT = 3;
const OTHER_WEIGHT = 0.3;

async function get<T>(url: string): Promise<T> {
  const res = await fetch(url, { headers: { accept: 'application/vnd.github+json' } });
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return (await res.json()) as T;
}

/**
 * A user's public repos as projects: real names, real links, real activity.
 * Unauthenticated, so it sees public repos and the last ~100 public events only.
 */
export async function fetchGithubProjects(user: string): Promise<ProjectInput[]> {
  const [repos, events] = await Promise.all([
    get<Repo[]>(`https://api.github.com/users/${user}/repos?per_page=100&type=owner`),
    get<GithubEvent[]>(`https://api.github.com/users/${user}/events/public?per_page=100`),
  ]);

  const byRepo = new Map<string, Activity[]>();
  for (const e of events) {
    const name = e.repo.name.split('/')[1] ?? e.repo.name;
    const list = byRepo.get(name) ?? [];
    list.push({ ts: Date.parse(e.created_at), weight: e.type === 'PushEvent' ? PUSH_WEIGHT : OTHER_WEIGHT });
    byRepo.set(name, list);
  }

  return repos
    // Skip archived repos and untouched forks (a fork's pushed_at is often just the upstream's).
    .filter((r) => !r.archived && (!r.fork || Date.parse(r.pushed_at ?? r.created_at) - Date.parse(r.created_at) > DAY_MS))
    .map((r) => {
      const activity = byRepo.get(r.name) ?? [];
      // Events only reach back a few weeks; fall back to the last push for older repos.
      if (activity.length === 0 && r.pushed_at) activity.push({ ts: Date.parse(r.pushed_at), weight: PUSH_WEIGHT });
      return { path: r.html_url, name: r.name, url: r.html_url, firstSeen: Date.parse(r.created_at), activity };
    });
}
