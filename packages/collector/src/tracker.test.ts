import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import type { FetchLike } from '@viz/core';
import { Tracker, checkoutContains } from './tracker.ts';

let root: string;
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { cwd, stdio: 'ignore' });

function clone(name: string, origin: string | null): string {
  const dir = join(root, name);
  mkdirSync(dir);
  git(dir, 'init', '-q');
  git(dir, 'commit', '-q', '--allow-empty', '-m', 'init');
  if (origin) git(dir, 'remote', 'add', 'origin', origin);
  return dir;
}

const github = (...names: string[]): FetchLike => async () => ({
  ok: true,
  status: 200,
  json: async () =>
    names.map((name) => ({
      name,
      html_url: `https://github.com/me/${name}`,
      fork: false,
      archived: false,
      created_at: '2026-01-01T00:00:00Z',
      pushed_at: '2026-02-01T00:00:00Z',
    })),
});

before(() => {
  root = mkdtempSync(join(tmpdir(), 'trailhead-'));
  clone('public-one', 'git@github.com:me/public-one.git');
  clone('private-work', 'git@github.com:me/private-work.git'); // exists on disk, not in the public list
  clone('scratch', null);
  clone('someone-elses', 'https://token@github.com/other/public-one.git'); // same name, different owner
});
after(() => rmSync(root, { recursive: true, force: true }));

test('shows exactly the public repos, never other repos on the disk', async () => {
  const t = new Tracker({ roots: [root], claudeDir: join(root, 'no-claude') });
  await t.refreshPublic('me', github('public-one', 'not-cloned'));
  await t.refreshGit();
  const items = t.inputs(Date.parse('2026-03-01'));
  assert.deepEqual(items.map((i) => i.name).sort(), ['not-cloned', 'public-one']);
  assert.equal(t.hiddenLocalRepos(), 3);
});

test('a cloned repo gets its commits; an uncloned one falls back to its last push', async () => {
  const t = new Tracker({ roots: [root], claudeDir: join(root, 'no-claude') });
  await t.refreshPublic('me', github('public-one', 'not-cloned'));
  await t.refreshGit();
  const byName = Object.fromEntries(t.inputs(Date.now()).map((i) => [i.name, i]));
  assert.equal(byName['not-cloned']!.activity.length, 1);
  assert.equal(byName['not-cloned']!.activity[0]!.ts, Date.parse('2026-02-01T00:00:00Z'));
  assert.ok(byName['public-one']!.activity[0]!.ts > Date.parse('2026-02-01T00:00:00Z'), 'uses the fresh local commit');
});

test('excludes nested checkouts and deduplicates the common history of separate worktrees', async () => {
  const dir = clone('project', 'git@github.com:me/project.git');
  const nested = clone('project/nested', 'git@github.com:me/private.git');
  assert.equal(checkoutContains(dir, join(nested, 'subdir')), false);
  assert.equal(checkoutContains(dir, dir), true);
  const other = join(root, 'also-project');
  git(root, 'clone', dir, other);
  git(other, 'remote', 'set-url', 'origin', 'https://github.com/Me/Project');
  git(dir, 'commit', '--allow-empty', '-m', 'main');
  git(other, 'commit', '--allow-empty', '-m', 'other');
  const t = new Tracker({ roots: [root], claudeDir: join(root, 'no-claude') });
  await t.refreshPublic('me', github('project'));
  await t.refreshGit();
  assert.equal(t.inputs(Date.now())[0]!.activity.length, 3);
});

test('a failed GitHub lookup throws and leaves nothing shown', async () => {
  const t = new Tracker({ roots: [root], claudeDir: join(root, 'no-claude') });
  const down: FetchLike = async () => ({ ok: false, status: 503, json: async () => ({}) });
  await assert.rejects(t.refreshPublic('me', down), /503/);
  await t.refreshGit();
  assert.deepEqual(t.inputs(Date.now()), []);
});
