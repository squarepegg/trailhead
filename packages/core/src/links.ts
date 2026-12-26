import type { ProjectView } from './types.ts';

/**
 * The dashboard and the game are one site: the game is served under the dashboard at `ride/`. Under `vite` each has its own dev
 * server on this host, on these ports.
 */
export const DEV_PORT = { web: 5173, ride: 5200 } as const;

/** Where the other app is from this one: on the same site, or its own dev server when `dev`. */
export function appBase(to: 'web' | 'ride', dev: boolean, loc: { protocol: string; hostname: string }): string {
  if (dev) return `${loc.protocol}//${loc.hostname}:${DEV_PORT[to]}/`;
  return to === 'ride' ? 'ride/' : '../';
}

/** The owner in a `https://github.com/<owner>/<repo>` address, or null. */
export function githubOwner(url: string): string | null {
  return /^https:\/\/github\.com\/([^/]+)\/[^/]+\/?$/.exec(url)?.[1] ?? null;
}

/** The public reports with a built-in survey and a shared downhill preview. */
export function isFeaturedRepo(owner: string, repo: string): boolean {
  if (owner.toLowerCase() !== 'squarepegg') return false;
  const name = repo.toLowerCase();
  return name === 'trailhead' || name === 'event-flow' || name === 'streaming-ops';
}

/** Return to a repo report, optionally pointing at the exact edition just ridden. */
export function repoReportQuery(trail: { owner: string; repo: string; demo?: boolean }, edition?: string): string {
  const q = new URLSearchParams(trail.demo ? { demo: '' } : { user: trail.owner });
  q.set('report', 'repo');
  q.set('repo', trail.repo);
  if (edition !== undefined) q.set('edition', edition);
  return `?${q}`;
}

/**
 * The game's query for a repo's run: its GitHub owner's repos with `repo` set. When the dashboard itself shows simulated repos (`demo`),
 * the game's simulated lap with `repo` set. Otherwise null: the game cannot build a repo with no GitHub address (a local-only or
 * non-GitHub remote), and sending it to the simulated lap would ride the wrong course.
 */
export function rideQuery(view: Pick<ProjectView, 'name' | 'url'>, demo: boolean): string | null {
  const q = new URLSearchParams();
  const owner = githubOwner(view.url);
  if (demo) q.set('demo', '');
  else if (owner) q.set('user', owner);
  else return null;
  q.set('repo', view.name);
  return `?${q}`;
}

/**
 * The query that keeps the same repos when moving between the two apps: `?demo` or `?user=` from `params`, else nothing. `?demo` wins
 * over `?user=`, as it does in both apps' loaders.
 */
export function sameRepos(params: URLSearchParams): string {
  const q = new URLSearchParams();
  const user = params.get('user');
  if (params.has('demo')) q.set('demo', '');
  else if (user) q.set('user', user);
  const s = q.toString();
  return s ? `?${s}` : '';
}
