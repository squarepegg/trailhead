import { homedir } from 'node:os';
import { basename } from 'node:path';
import type { Activity, ProjectInput } from '@viz/core';
import { ClaudeTail } from './claude.ts';
import { findRepos, repoHistory, type RepoHistory } from './repos.ts';

const WINDOW_DAYS = 180;
const COMMIT_WEIGHT = 3;
const PROMPT_WEIGHT = 0.3;
/** A cwd with fewer prompts than this is a one-off, not a project. */
const MIN_PROMPTS_FOR_NON_REPO = 3;
const NOISE = ['/tmp', '/private/tmp', '/var/folders', '/private/var/folders'];

const isUnder = (path: string, dir: string): boolean => path === dir || path.startsWith(dir + '/');

export interface TrackerOptions {
  roots: string[];
  claudeDir: string;
}

export class Tracker {
  readonly #opts: TrackerOptions;
  readonly #claude: ClaudeTail;
  #repos = new Map<string, RepoHistory>();

  constructor(opts: TrackerOptions) {
    this.#opts = opts;
    this.#claude = new ClaudeTail(opts.claudeDir, WINDOW_DAYS);
  }

  /** Slow: shells out to git once per repo. */
  async refreshGit(): Promise<void> {
    const paths = (await Promise.all(this.#opts.roots.map((r) => findRepos(r)))).flat();
    const histories = await Promise.all(paths.map(async (p) => [p, await repoHistory(p, WINDOW_DAYS)] as const));
    this.#repos = new Map(histories.flatMap(([p, h]) => (h ? [[p, h] as const] : [])));
  }

  /** Cheap: reads only newly appended session bytes. */
  async refreshClaude(now: number): Promise<void> {
    await this.#claude.poll(now);
  }

  /** The project a working directory belongs to: deepest enclosing repo, else the directory itself. */
  #projectFor(cwd: string): string {
    let best: string | undefined;
    for (const repo of this.#repos.keys()) {
      if (isUnder(cwd, repo) && (!best || repo.length > best.length)) best = repo;
    }
    return best ?? cwd;
  }

  /** Every project worth showing, with its raw activity. Placement is the database's job. */
  inputs(now: number): ProjectInput[] {
    const cutoff = now - WINDOW_DAYS * 86_400_000;
    const home = homedir();
    const acc = new Map<string, { firstSeen: number; activity: Activity[]; prompts: number }>();
    const entry = (path: string, firstSeen: number) => {
      let e = acc.get(path);
      if (!e) acc.set(path, (e = { firstSeen, activity: [], prompts: 0 }));
      e.firstSeen = Math.min(e.firstSeen, firstSeen);
      return e;
    };

    for (const [path, h] of this.#repos) {
      const e = entry(path, h.firstSeen);
      for (const ts of h.commits) e.activity.push({ ts, weight: COMMIT_WEIGHT });
    }
    for (const ev of this.#claude.events()) {
      if (ev.ts < cutoff || ev.cwd === home || NOISE.some((n) => isUnder(ev.cwd, n))) continue;
      const e = entry(this.#projectFor(ev.cwd), ev.ts);
      e.activity.push({ ts: ev.ts, weight: PROMPT_WEIGHT });
      e.prompts++;
    }

    const items: ProjectInput[] = [];
    for (const [path, e] of acc) {
      const isRepo = this.#repos.has(path);
      if (!isRepo && e.prompts < MIN_PROMPTS_FOR_NON_REPO) continue;
      // Dormant beyond the window: it left the pub long ago.
      if (e.activity.length === 0 && e.firstSeen < cutoff) continue;
      items.push({ path, name: basename(path), firstSeen: e.firstSeen, activity: e.activity });
    }
    return items;
  }
}
