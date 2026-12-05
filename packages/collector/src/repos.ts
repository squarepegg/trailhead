import { execFile } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

const SKIP = new Set(['node_modules', 'Pods', 'build', 'dist', 'target', 'vendor', '.build', 'DerivedData']);

/**
 * Find git repos under `root`. Only `.git` *directories* count, so linked
 * worktrees (whose `.git` is a file) fold into their main checkout.
 */
export async function findRepos(root: string, maxDepth = 4): Promise<string[]> {
  const found: string[] = [];
  async function walk(dir: string, depth: number): Promise<void> {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    if (entries.some((e) => e.name === '.git' && e.isDirectory())) {
      found.push(dir);
      return;
    }
    if (depth >= maxDepth) return;
    await Promise.all(
      entries
        .filter((e) => e.isDirectory() && !e.name.startsWith('.') && !SKIP.has(e.name))
        .map((e) => walk(join(dir, e.name), depth + 1)),
    );
  }
  await walk(root, 0);
  return found.sort();
}

export interface RepoHistory {
  /** Epoch ms of the earliest root commit. */
  firstSeen: number;
  /** Epoch ms of each commit in the window. */
  commits: number[];
}

async function git(repo: string, args: string[]): Promise<string> {
  const { stdout } = await run('git', ['-C', repo, ...args], { maxBuffer: 64 * 1024 * 1024 });
  return stdout;
}

const secs = (out: string): number[] =>
  out.split('\n').filter(Boolean).map((s) => Number(s) * 1000).filter(Number.isFinite);

/** Returns null for repos with no commits or unreadable history. */
export async function repoHistory(repo: string, windowDays: number): Promise<RepoHistory | null> {
  try {
    const [roots, recent] = await Promise.all([
      git(repo, ['log', '--max-parents=0', '--format=%ct']),
      git(repo, ['log', `--since=${windowDays}.days.ago`, '--format=%ct']),
    ]);
    const rootTimes = secs(roots);
    if (rootTimes.length === 0) return null;
    return { firstSeen: Math.min(...rootTimes), commits: secs(recent) };
  } catch {
    return null;
  }
}
