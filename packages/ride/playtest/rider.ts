import { expect, type Page } from '@playwright/test';
import { keyPlan } from '../src/keyplan.ts';
import { replay, type Recording } from '../src/replay.ts';
import { idle, runTicks, sync } from './clock.ts';

/** A second of 60 Hz frames before each screenshot, so the camera and effects have settled the way a player sees them. */
const LEAD_IN = 120;

/** Ticks worth a screenshot: every `every` ticks, a quarter second after each crash, and the last tick. At most `max`, in order; past the cap the last tick is kept and later middle ones dropped. */
export function shotTicks(rec: Recording, every = 20 * 120, max = 20): number[] {
  const at = new Set<number>();
  for (let t = every; t < rec.ticks; t += every) at.add(t);
  let crashes = 0;
  replay(rec, (t, _hash, run) => {
    if (run.crashes !== crashes) {
      crashes = run.crashes;
      at.add(Math.min(rec.ticks, t + 30));
    }
  });
  at.delete(rec.ticks);
  return [...[...at].sort((a, b) => a - b).slice(0, max - 1), rec.ticks];
}

/**
 * Ride `rec` in the page with real key presses: its course and start point are set up, Enter starts the run, and each tick gets the
 * keys the recording says. Stops after `upTo` ticks (the whole recording by default). `shot` runs at each of `shots`, after a second of
 * 60 Hz frames. Fails as soon as the game is not on the tick the test thinks it is.
 */
export async function ride(page: Page, rec: Recording, opts: { upTo?: number; shots?: number[]; shot?: (tick: number) => Promise<void> } = {}): Promise<void> {
  const plan = keyPlan(rec);
  if ('reason' in plan) throw new Error(plan.reason);
  const end = Math.min(opts.upTo ?? rec.ticks, rec.ticks);
  const shots = (opts.shots ?? []).filter((t) => t <= end);
  // An error in a frame stops the game loop (the next frame is never asked for), so say it before the tick count does.
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.stack ?? e.message));
  await page.evaluate((r) => window.__ride.ride(r), rec);
  await idle(page);
  await page.keyboard.press('Enter');
  await sync(page);

  let cur = 0;
  const advance = async (to: number) => {
    while (cur < to) {
      const s = shots[0];
      if (s === undefined || s > to) {
        await runTicks(page, to - cur);
        cur = to;
        break;
      }
      const fast = Math.max(cur, s - LEAD_IN);
      if (fast > cur) await runTicks(page, fast - cur);
      if (s > fast) await runTicks(page, s - fast, 2);
      cur = s;
      shots.shift();
      expect(errors, `page errors by tick ${s}`).toEqual([]);
      expect(await page.evaluate(() => window.__ride.ticks), `the game is on tick ${s}`).toBe(s);
      await opts.shot?.(s);
    }
  };

  for (const step of plan.steps) {
    if (step.t >= end) break;
    await advance(step.t);
    for (const k of step.up) await page.keyboard.up(k);
    for (const k of step.down) await page.keyboard.down(k);
    for (const k of step.tap) await page.keyboard.press(k);
  }
  await advance(end);
}

