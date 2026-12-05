import { listPublicRepos, type Activity, type ProjectInput } from '@viz/core';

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
