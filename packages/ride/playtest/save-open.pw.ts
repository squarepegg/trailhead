import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { check, differences, replay } from '../src/replay.ts';
import { installClock, runTicks, sync } from './clock.ts';
import { ride } from './rider.ts';

/**
 * The P and O keys, clicked through as a player would: ride 8 s on the keyboard, press P and keep the file the browser downloads, then
 * press O, pick that file, and watch it play to the end. The saved file must be what was ridden, replay headlessly to the same state,
 * and play back in the browser bit for bit.
 */
const rec = check(JSON.parse(readFileSync(join(import.meta.dirname, '../src/replays/trickster-keys-demo-lap.json'), 'utf8')));
const RIDE = 8 * 120;

test('P saves the run and O plays it back bit for bit', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // What the page said: a file chooser the browser refuses to open says why only on the console.
  const said: string[] = [];
  page.on('console', (m) => said.push(`${m.type()}: ${m.text()}`));
  await installClock(page);
  await page.goto('/?demo');
  await page.waitForFunction(() => window.__ride?.run !== null, undefined, { polling: 100 });
  await ride(page, rec, { upTo: RIDE });

  const [download] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('KeyP')]);
  expect(download.suggestedFilename()).toMatch(/^ride-\d{8}-\d{6}-\d+\.json$/);
  const path = info.outputPath('saved.json');
  await download.saveAs(path);
  const saved = check(JSON.parse(readFileSync(path, 'utf8')));
  expect(saved.ticks).toBe(RIDE);
  expect(saved.expect).toEqual((await page.evaluate(() => window.__ride.recording()))!.expect);
  expect(replay(saved).outcome, 'the saved file replays headlessly to the same state').toEqual(saved.expect);
  // The same 8 s as the file it was ridden from: the first RIDE ticks of the same controls.
  const prefix = rec.inputs.flatMap(([m, n]) => Array<number>(n).fill(m)).slice(0, RIDE);
  expect(saved.inputs.flatMap(([m, n]) => Array<number>(n).fill(m))).toEqual(prefix);

  const opened = page.waitForEvent('filechooser', { timeout: 15_000 }).catch((e: Error) => {
    throw new Error(`O opened no file chooser. The page said:\n${said.join('\n') || '(nothing)'}\n${e.message}`);
  });
  const [chooser] = await Promise.all([opened, page.keyboard.press('KeyO')]);
  await chooser.setFiles(path);
  await page.waitForFunction(() => window.__ride.playback !== null, undefined, { polling: 100 });
  await sync(page);
  await runTicks(page, RIDE - 120);
  await runTicks(page, 120, 2);
  const out = await page.evaluate(() => ({ done: window.__ride.playback!.done, outcome: window.__ride.playback!.outcome() }));
  expect(out.done).toBe(true);
  expect(differences(out.outcome, saved), 'O played the file back as it was saved').toEqual([]);
  await info.attach('replay finished', { body: await page.screenshot({ path: info.outputPath('replay-finished.png') }), contentType: 'image/png' });
  expect(errors, 'no errors on the page').toEqual([]);
});
