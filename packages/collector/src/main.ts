import { homedir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_DATABASE, DEFAULT_URI } from '@viz/bindings';
import { buildViews } from '@viz/core';
import { connect } from './sync.ts';
import { Tracker } from './tracker.ts';

const roots = (process.env.VIZ_ROOTS ?? join(homedir(), 'projects')).split(':').filter(Boolean);
const claudeDir = process.env.VIZ_CLAUDE_DIR ?? join(homedir(), '.claude', 'projects');
const uri = process.env.VIZ_STDB_URI ?? DEFAULT_URI;
const database = process.env.VIZ_STDB_DB ?? DEFAULT_DATABASE;

const tracker = new Tracker({ roots, claudeDir });
const t0 = Date.now();
await Promise.all([tracker.refreshGit(), tracker.refreshClaude(t0)]);
console.error(`initial scan ${Date.now() - t0}ms`);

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
process.on('SIGINT', () => {
  uplink.close();
  process.exit(0);
});
