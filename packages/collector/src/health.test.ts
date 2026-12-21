import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { conditionOf, DAY_MS, HEALTH, type FetchLike } from '@viz/core';
import { healthFile } from './health.ts';
import { uplink } from './sync.ts';
import { Tracker } from './tracker.ts';

const start = Date.parse('2026-04-01');
const options = { roots: [], claudeDir: '' };
const repo = (name: string, days: number) => ({
  name, html_url: `https://github.com/me/${name}`, default_branch: 'trunk',
  created_at: '2025-01-01', pushed_at: new Date(start - days * DAY_MS).toISOString(),
});
const ok = (value: unknown) => ({ ok: true, status: 200, json: async () => value });

test('checks only public active repos, reuses saved facts and backoff across restarts, then ages failures out', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'health-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'health.json');
  let now = start;
  const calls: string[] = [];
  const request: FetchLike = async (url, init) => {
    calls.push(url);
    if (Object.keys(init?.headers ?? {}).some((k) => k.toLowerCase() === 'authorization')) throw new Error('unexpected credentials');
    if (url.includes('/users/me/repos?')) return ok([repo('active', 1), repo('idle', 61), { ...repo('excluded', 0), archived: true }]);
    if (url.includes('/events/public')) return ok([]);
    if (now > start) return { ...ok(null), ok: false, status: 429 };
    if (url.endsWith('/branches/trunk')) return ok({ commit: { sha: 'head' } });
    if (url.includes('/actions/runs?')) return ok({ workflow_runs: [{ conclusion: 'failure', name: 'verify' }] });
    return ok([]);
  };
  const load = async () => {
    const tracker = new Tracker({ ...options, health: await healthFile(file), clock: () => now });
    await tracker.refreshPublic('me', request);
    return tracker.inputs(now);
  };
  const inputs = await load();
  assert.deepEqual(inputs.map((p) => conditionOf(p.health, now)), ['closed', 'overgrown']);
  assert.ok(calls.every((url) => url.includes('/users/me/') || url.includes('/repos/me/active/')));
  calls.length = 0;
  now += HEALTH.everyMs - 1;
  assert.deepEqual(await load(), inputs);
  assert.equal(calls.filter((url) => url.includes('/repos/me/')).length, 0);
  now++;
  assert.equal((await load())[0]?.health?.ci?.at, start);
  calls.length = 0;
  await assert.rejects(load, /429/);
  assert.deepEqual(calls, []);
  now = start + DAY_MS + 1;
  assert.equal(conditionOf((await load())[0]?.health, now), 'open');
});

test('only Actions for recent public work may use gh; reject private or transferred workflow names', async () => {
  const urls: string[] = [];
  const actions: FetchLike = async (url) => {
    urls.push(url);
    const name = url.split('/')[5];
    return ok({ workflow_runs: [{
      repository: { private: name === 'r1', full_name: name === 'r2' ? 'other/r2' : `Me/${name}` },
      name: 'build', conclusion: 'failure',
    }] });
  };
  const tracker = new Tracker({ ...options, actions, clock: () => start });
  await tracker.refreshPublic('me', async (url) => {
    if (url.includes('/users/me/repos?')) return ok(Array.from({ length: 7 }, (_, i) => repo(`r${i}`, i + 1)));
    if (url.includes('/events/public')) return ok([{ type: 'IssuesEvent', created_at: new Date(start).toISOString(), repo: { name: 'me/r6' } }]);
    if (url.includes('/branches/')) return ok({ commit: { sha: 'head' } });
    return ok([]);
  });
  assert.equal(urls.length, 6);
  assert.ok(urls.every((url) => url.includes('/actions/runs?') && url.includes('branch=trunk')));
  assert.deepEqual(tracker.inputs(start).map((p) => conditionOf(p.health, start)), [
    'closed', 'open', 'open', 'closed', 'closed', 'open', 'closed',
  ]);
});

test('health-only changes are sent once, rejected sends are retried and retiring the final repo clears the list', async () => {
  const sent: (number | undefined)[] = [];
  const kept: string[][] = [];
  let reject = true;
  const db = uplink({
    async ingestProject(args) {
      if (reject) throw new Error('offline');
      sent.push(args.health?.openPrs);
    },
    async keepProjects({ paths }) { kept.push(paths); },
  }, () => {});
  const p = { path: 'https://github.com/me/r', name: 'r', firstSeen: start, activity: [] };
  await assert.rejects(db.push([p]), /offline/);
  reject = false;
  for (const openPrs of [0, 1, 100, 0]) {
    const item = { ...p, health: { pushedAt: null, openPrs, checkedAt: start } };
    assert.equal((await db.push([item])).sent, 1);
    assert.equal((await db.push([item])).sent, 0);
  }
  assert.deepEqual(sent, [0, 1, 100, 0]);
  assert.equal((await db.push([])).dropped, 1);
  assert.deepEqual(kept.at(-1), []);
});
