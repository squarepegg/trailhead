import { execFile } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { DEFAULT_DATABASE, DEFAULT_URI } from '@viz/bindings';
import { buildViews } from '@viz/core';
import { ghActions, healthFile, POLL_MS } from './health.ts';
import { connect } from './sync.ts';
import { Tracker } from './tracker.ts';

const roots = (process.env.VIZ_ROOTS ?? join(homedir(), 'projects')).split(':').filter(Boolean);
const claudeDir = process.env.VIZ_CLAUDE_DIR ?? join(homedir(), '.claude', 'projects');
const uri = process.env.VIZ_STDB_URI ?? DEFAULT_URI;
const database = process.env.VIZ_STDB_DB ?? DEFAULT_DATABASE;

/** Whose public repos to show: VIZ_GITHUB_USER, else whoever `gh` is logged in as. */
async function githubUser(): Promise<string> {
  if (process.env.VIZ_GITHUB_USER) return process.env.VIZ_GITHUB_USER;
  try {
    const { stdout } = await promisify(execFile)('gh', ['api', 'user', '--jq', '.login']);
    if (stdout.trim()) return stdout.trim();
  } catch {
    // fall through
  }
  console.error('Set VIZ_GITHUB_USER (or log in with `gh auth login`): Trailhead only shows your public GitHub repos.');
  process.exit(1);
}

const user = await githubUser();
const health = await healthFile(join(homedir(), '.config', 'trailhead', 'health.json'));
const loggedIn = await promisify(execFile)('gh', ['auth', 'status', '--hostname', 'github.com'], { timeout: 5000 })
  .then(() => true, () => false);
const tracker = new Tracker({ roots, claudeDir, health, actions: loggedIn ? ghActions : undefined });
const t0 = Date.now();
try {
  await Promise.all([tracker.refreshPublic(user, fetch), tracker.refreshGit(), tracker.refreshClaude(t0)]);
} catch (error) {
  console.error(`could not list ${user}'s public repos, showing nothing rather than guessing:`, error);
  process.exit(1);
}
console.error(`${user}: initial scan ${Date.now() - t0}ms, ${tracker.hiddenLocalRepos()} local repos not on their public list are hidden`);

if (process.argv.includes('--once')) {
  const now = Date.now();
  console.log(JSON.stringify(buildViews(tracker.inputs(now), now).sort((a, b) => a.progress - b.progress), null, 2));
  process.exit(0);
}

const uplink = await connect(uri, database);

let pushing = Promise.resolve();
/** Serialised, so a slow git refresh and a prompt poll never interleave their reducer calls. */
const sync = (): Promise<void> =>
  (pushing = pushing.then(async () => {
    try {
      const { sent, dropped } = await uplink.push(tracker.inputs(Date.now()));
      if (sent > 0 || dropped > 0) console.error(`pushed ${sent} projects, dropped ${dropped}`);
    } catch (error) {
      console.error('push failed:', error);
    }
  }));

await sync();
// Prompts are cheap to tail; git history is not.
setInterval(() => void tracker.refreshClaude(Date.now()).then(sync), 10_000);
setInterval(() => void tracker.refreshGit().then(sync), 120_000);
// A failed refresh keeps the last good list; it never falls back to showing more.
setInterval(
  () => void tracker.refreshPublic(user, fetch).then(sync, (error) => console.error('public repo refresh failed:', error)),
  POLL_MS,
);
process.on('SIGINT', () => {
  uplink.close();
  process.exit(0);
});
