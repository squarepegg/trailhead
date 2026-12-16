import { expect, type Page, type TestInfo } from '@playwright/test';
import { recordBot } from '../src/replay-cli.ts';
import { differences, replay, type Recording } from '../src/replay.ts';
import { CRASH_TEXT, landingCrash, type CrashCause } from '../src/run.ts';
import { installClock } from './clock.ts';
import { ride, shotTicks } from './rider.ts';

/** A recording of `bot` on the keyboard (keys every 2 ticks, about as quick as a person) down park trail `trail`, or the repo course. */
export function onKeys(bot: string, trail?: string, seconds = 400, now?: number): Recording {
  return recordBot(bot, seconds, 2, 'playtest', 2, trail, now);
}

/** Open the game (on a park trail, so it loads without the network) with the test's clock; collects the page's errors. */
export async function open(page: Page, trail = 'a-line'): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await installClock(page);
  await page.goto(`/?trail=${trail}`);
  await page.waitForFunction(() => window.__ride?.run !== null, undefined, { polling: 100 });
  return errors;
}

export const screenshot = (page: Page, info: TestInfo, name: string) => async (t: number) => {
  const file = `${name}-${String(t).padStart(6, '0')}.png`;
  await info.attach(`tick ${t} (${(t / 120).toFixed(1)} s)`, { body: await page.screenshot({ path: info.outputPath(file) }), contentType: 'image/png' });
};

/** Each landing that cased the jump (short of its knuckle) or was sketchy, and each crash, as the run replays. */
export function badLandings(rec: Recording): string[] {
  const bad: string[] = [];
  let seq = 0;
  let landings = 0;
  replay(rec, (_, __, run) => {
    if (run.crashSeq !== seq) bad.push(`crash (${run.lastCrash}) at ${run.bike.x.toFixed(0)} m`);
    seq = run.crashSeq;
    const b = run.bike;
    if (b.landings === landings) return;
    landings = b.landings;
    const l = b.last!;
    const cased = l.cased || landingCrash(run.course, l.x) === 'cased';
    if (cased || !l.clean) bad.push(`${cased ? 'cased' : 'sketchy'} landing at ${l.x.toFixed(0)} m`);
  });
  return bad;
}

/** Each crash in the run, in order: the tick it happened on and why. */
export function crashes(rec: Recording): { tick: number; cause: CrashCause }[] {
  const out: { tick: number; cause: CrashCause }[] = [];
  let seq = 0;
  replay(rec, (t, _, run) => {
    if (run.crashSeq !== seq) out.push({ tick: t, cause: run.lastCrash ?? 'head' });
    seq = run.crashSeq;
  });
  return out;
}

/** Clean landings with at least one trick in them. */
export function cleanTricks(rec: Recording): number {
  let n = 0;
  let landings = 0;
  replay(rec, (_, __, run) => {
    const b = run.bike;
    if (b.landings === landings) return;
    landings = b.landings;
    if (b.last!.clean && b.last!.tricks.length) n++;
  });
  return n;
}

/**
 * Ride `rec` in the page on the keyboard and check the browser rode it exactly as Node did: same course, same keys on every tick, same
 * outcome. Screenshots every 30 s and after each crash go in the report. Returns what the game said on screen a quarter second after
 * each crash, in order.
 */
export async function rideLikeNode(page: Page, info: TestInfo, rec: Recording, name: string): Promise<{ got: Recording; said: string[] }> {
  const after = new Set(crashes(rec).map((c) => Math.min(rec.ticks, c.tick + 30)));
  const said: string[] = [];
  const shoot = screenshot(page, info, name);
  await ride(page, rec, {
    shots: [...new Set([...shotTicks(rec, 30 * 120, 12), ...after])].sort((a, b) => a - b),
    shot: async (t) => {
      if (after.has(t)) said.push((await page.evaluate(() => window.__ride.toasts)).join(' / '));
      await shoot(t);
    },
  });
  const got = await page.evaluate(() => window.__ride.recording());
  expect(got, 'the browser recorded the ride').not.toBeNull();
  expect(got!.course).toEqual(rec.course);
  expect(got!.inputs, 'every tick got the keys the rider pressed').toEqual(rec.inputs);
  expect(differences(got!.expect!, rec), 'the browser rode it exactly as Node did').toEqual([]);
  return { got: got!, said };
}

/**
 * The first `ticks` of a recording, with its outcome made by replaying that prefix in Node. For the long demo courses, where riding the
 * whole lap through the 3D view in a browser takes minutes and the check is only that the browser and Node agree tick for tick.
 */
export function clip(rec: Recording, ticks: number): Recording {
  if (rec.ticks <= ticks) return rec;
  const inputs: [number, number][] = [];
  let left = ticks;
  for (const [mask, n] of rec.inputs) {
    if (left <= 0) break;
    const k = Math.min(n, left);
    inputs.push([mask, k]);
    left -= k;
  }
  const { require: _dropped, ...rest } = rec;
  const prefix: Recording = { ...rest, ticks, inputs, strokes: rec.strokes?.filter(([t]) => t < ticks) };
  return { ...prefix, expect: replay(prefix).outcome };
}

/** What the game should say for each crash in `rec`, in order. */
export const crashText = (rec: Recording) => crashes(rec).map((c) => CRASH_TEXT[c.cause]);
