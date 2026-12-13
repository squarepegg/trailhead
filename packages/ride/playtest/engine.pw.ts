import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { check, replay, type Outcome } from '../src/replay.ts';

/**
 * The browser's JS engine, with no game loop, keys or drawing: every recording in `src/replays/` is replayed inside the page (the dev
 * server serves `src/replay.ts` as a module) and must give the same state hash as Node on every tick. When it does not, the test names
 * the first tick that differs and where the bike was, so a difference in the engine's Math shows up apart from anything the page does.
 */
const dir = join(import.meta.dirname, '../src/replays');
const files = readdirSync(dir).filter((f) => f.endsWith('.json'));

for (const f of files) {
  test(`replays ${f} in the page exactly as Node does`, async ({ page }) => {
    const rec = check(JSON.parse(readFileSync(join(dir, f), 'utf8')));
    const node: string[] = [];
    const where: string[] = [];
    replay(rec, (_t, hash, run) => {
      node.push(hash);
      where.push(`x ${run.bike.x} y ${run.bike.y} speed ${run.bike.speed} surface ${run.bike.surface}`);
    });
    await page.goto('/?demo');
    const got = await page.evaluate(async (r) => {
      const path = '/src/replay.ts';
      const m = (await import(/* @vite-ignore */ path)) as typeof import('../src/replay.ts');
      const hashes: string[] = [];
      const at: string[] = [];
      const { outcome } = m.replay(r, (_t, hash, run) => {
        hashes.push(hash);
        at.push(`x ${run.bike.x} y ${run.bike.y} speed ${run.bike.speed} surface ${run.bike.surface}`);
      });
      return { outcome, hashes, at, ua: navigator.userAgent };
    }, rec);
    const first = got.hashes.findIndex((h, i) => h !== node[i]);
    const say = first < 0 ? 'same on every tick' : `first differs on tick ${first + 1} (${((first + 1) / 120).toFixed(2)} s)\n  node:    ${where[first]}\n  browser: ${got.at[first]}\n  before:  ${where[first - 1] ?? 'start'}\n  ${got.ua}`;
    console.log(`${f}: ${say}`);
    expect(first, say).toBe(-1);
    expect(got.outcome as Outcome).toEqual(rec.expect);
  });
}
