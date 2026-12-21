import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type CDPSession } from '@playwright/test';
import { DEMO_NOW } from '../src/course.ts';
import { keyPlan } from '../src/keyplan.ts';
import { DOWNHILL, TRAILS } from '../src/park.ts';
import { downhillPlan } from './downhill.ts';
import { recordBot } from '../src/replay-cli.ts';
import { install } from './hook.ts';
import budgets from './budget.json' with { type: 'json' };
import { markdown, overBudget, summarize, type Budget, type Stats } from './metrics.ts';

/**
 * Real-time soak: each trail (and the repo course) is ridden on the keyboard by the expert for SOAK_SECONDS of wall time on the real
 * frame clock, from a production build. Measures the frame gaps, long tasks, the sim's pace against real time, and the heap after a
 * forced GC at the start and the end; fails over the budget in budget.json (`ci` when CI is set, else `local`). Results go to
 * perf/out/perf.jsonl and perf/out/perf.md.
 *
 *   SOAK_SECONDS=60 pnpm --filter @viz/ride perf          how long each trail is ridden (default 30)
 *   SOAK_TRAIL=a-line pnpm --filter @viz/ride perf        one trail ('demo' for the repo course)
 */
const SECONDS = Number(process.env.SOAK_SECONDS ?? 30);
const WARMUP_MS = 5000;
const ONLY = process.env.SOAK_TRAIL;
const budget: Budget = process.env.CI ? budgets.ci : budgets.local;
const OUT = resolve(dirname(fileURLToPath(import.meta.url)), 'out');
const rows: { trail: string; stats: Stats; over: string[] }[] = [];

const downhill = DOWNHILL.find(t => t.id === ONLY);
const COURSES = downhill ? [downhill.id] : [...TRAILS.map((t) => t.id), 'demo'].filter(id => !ONLY || id === ONLY);

async function heapMB(cdp: CDPSession): Promise<number> {
  await cdp.send('HeapProfiler.collectGarbage');
  const { usedSize } = await cdp.send('Runtime.getHeapUsage');
  return usedSize / 1e6;
}

test.beforeAll(() => {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(resolve(OUT, 'perf.jsonl'), '');
});
test.afterAll(() => {
  writeFileSync(resolve(OUT, 'perf.md'), markdown(rows));
});

for (const id of COURSES) {
  test(`soak ${id}: ${SECONDS} s in real time stays inside the budget`, async ({ page }) => {
    // The key plan of the expert on the keyboard (keys every 2 ticks, as a person's): recorded headlessly, pressed in the page.
    const demo = id === 'demo';
    const rec = downhill ? undefined : recordBot('expert', 400, 2, 'perf', 2, demo ? undefined : id, DEMO_NOW);
    const plan = rec ? keyPlan(rec) : { steps: downhillPlan(downhill!, SECONDS + WARMUP_MS / 1000 + 1) };
    if ('reason' in plan) throw new Error(plan.reason);

    await page.addInitScript(install);
    const cdp = await page.context().newCDPSession(page);
    const url = demo ? '/?demo' : `/?trail=${id}${downhill ? '&at=2' : ''}`;
    await page.goto(url + (process.env.SOAK_FEEL === 'classic' ? '&feel=classic' : ''));
    await page.waitForFunction(() => !!window.__ride?.run, undefined, { polling: 100 });
    if (rec) await page.evaluate(r => window.__ride.ride(r), rec);
    await page.keyboard.press('Enter');
    await page.evaluate((steps) => window.__soak.drive(steps), plan.steps);

    // Warm up (shaders compile, the first frames are slow), then measure from a clean slate and a collected heap.
    await page.waitForTimeout(WARMUP_MS);
    const heap0 = await heapMB(cdp);
    await page.evaluate(() => window.__soak.reset());
    const t0 = Date.now();
    await page.waitForTimeout(SECONDS * 1000);
    const seconds = (Date.now() - t0) / 1000;
    const raw = await page.evaluate(() => window.__soak.read());
    await page.evaluate(() => window.__soak.stop());
    const heap1 = await heapMB(cdp);

    const stats = summarize(raw, seconds, heap1 - heap0);
    const over = overBudget(stats, budget);
    rows.push({ trail: id, stats, over });
    writeFileSync(resolve(OUT, 'perf.jsonl'), `${rows.map((r) => JSON.stringify({ trail: r.trail, ...r.stats, over: r.over })).join('\n')}\n`);
    console.log(`${id}: ${stats.fps} fps, p95 ${stats.p95} ms, p99 ${stats.p99} ms, work p95 ${stats.workP95} ms, sim ${stats.simRateMin}x min, heap ${stats.heapGrowthMB >= 0 ? '+' : ''}${stats.heapGrowthMB} MB`);
    expect(over, `over budget on ${id}`).toEqual([]);
  });
}
