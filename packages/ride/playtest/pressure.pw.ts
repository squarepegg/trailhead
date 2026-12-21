import { expect, test } from '@playwright/test';
import { installClock, runTicks, sync } from './clock.ts';

test('chase response changes the view, never the ride; reduced motion keeps the original rig', async ({ page }) => {
  await installClock(page);
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && m.text().includes('THREE.WebGLProgram')) errors.push(m.text()); });
  async function descent(classic: boolean, reduced: boolean) {
    await page.emulateMedia({ reducedMotion: reduced ? 'reduce' : 'no-preference' });
    await page.goto(`/?trail=meadow-run&at=2${classic ? '&feel=classic' : ''}`);
    await page.waitForFunction(() => !!window.__ride?.run, undefined, { polling: 50 });
    await page.keyboard.press('Enter');
    await sync(page);
    await runTicks(page, 48, 4);
    await page.keyboard.down('Space');
    await runTicks(page, 96, 4);
    const eye = await page.evaluate(() => window.__ride.scene3d.camera.position.toArray());
    await page.keyboard.up('Space');
    await runTicks(page, 76, 4);
    await page.keyboard.press('f');
    await runTicks(page, 30, 4);
    await page.keyboard.press('f');
    const rec = await page.evaluate(() => window.__ride.recording());
    expect(rec?.ticks).toBe(250);
    expect(rec?.expect?.hash).toBeTruthy();
    return { eye, hash: rec!.expect!.hash };
  }
  const base = await descent(true, false);
  const pushed = await descent(false, false);
  expect(pushed.hash).toBe(base.hash);
  expect(pushed.eye).not.toEqual(base.eye);
  expect(await descent(false, true)).toEqual(await descent(true, true));
  expect(errors).toEqual([]);
});
