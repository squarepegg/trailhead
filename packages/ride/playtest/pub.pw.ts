import { expect, test } from '@playwright/test';
import { LINE, ORDERS, poured } from '../src/pub.ts';
import { open } from './checks.ts';
import { idle, runTicks, sync } from './clock.ts';

test.use({ viewport: { width: 740, height: 360 } });

/** Clock ticks (120 Hz) from opening the tap to the line. */
const toLine = (flow: number) => { let t = 0; while (poured(t / 120, flow) < LINE) t++; return t; };

test('ride to the pub, serve a round and set the house record', async ({ page }, info) => {
  const errors = await open(page, 'switchback');
  await idle(page);
  await page.locator('[data-desk="hub"]').click();
  await page.locator('[data-explore="base"]').click();
  await sync(page);
  const action = page.locator('.range-action');
  await page.keyboard.down('w');
  await page.keyboard.down('d');
  await runTicks(page, 60);
  await page.keyboard.up('d');
  for (let i = 0; i < 60 && !(await action.textContent())?.includes('Pub'); i++) await runTicks(page, 12);
  await page.keyboard.up('w');
  await expect(action).toHaveText('E · Last Lap Pub');
  await info.attach('street', { body: await page.screenshot({ path: info.outputPath('street.png') }), contentType: 'image/png' });
  await action.click();
  await expect(page.getByRole('heading', { name: 'Last Lap Pub' })).toBeVisible();

  const tap = page.getByRole('button', { name: 'Hold to pour' }), verdict = page.locator('.pub-verdict');
  const next = page.locator('[data-next]');
  await sync(page);
  async function press() {
    await tap.scrollIntoViewIfNeeded();
    await tap.hover();
    await page.mouse.down();
  }

  // A slip and a lost window both leave the order open.
  await press();
  await runTicks(page, 6);
  await page.mouse.up();
  await press();
  await runTicks(page, 120);
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.mouse.up();
  await expect(verdict).toHaveText('');
  await expect(tap).toBeVisible();

  for (const [i, { flow }] of ORDERS.entries()) {
    if (i === 1) {
      // Keyboard pours too, and holding a key repeats it.
      await tap.focus();
      await page.keyboard.down('Space');
      await runTicks(page, 60);
      await page.keyboard.down('Space');
      await runTicks(page, toLine(flow) - 60);
      await page.keyboard.up('Space');
      await expect(verdict).toContainText('10 / 10');
    } else {
      await press();
      await runTicks(page, i === 2 ? 600 : toLine(flow));
      if (i === 0) await info.attach('pour', { body: await page.screenshot({ path: info.outputPath('pour.png') }), contentType: 'image/png' });
      await page.mouse.up();
      await expect(verdict).toContainText(i === 2 ? 'All over the bar! 0 / 10' : '10 / 10');
    }
    if (i < ORDERS.length - 1) await next.click();
  }
  await expect(verdict).toContainText('Round done: 40 / 50. New house record!');

  // A worse round leaves the record alone, and it survives leaving the pub.
  await next.click();
  for (let i = 0; i < ORDERS.length; i++) {
    await press();
    await runTicks(page, 600);
    await page.mouse.up();
    if (i < ORDERS.length - 1) await next.click();
  }
  await expect(verdict).toContainText('Round done: 0 / 50.');
  await expect(verdict).not.toContainText('record');
  await page.locator('[data-back]').click();
  await page.locator('[data-room="pub"]').click();
  await expect(page.locator('.pub-best')).toHaveText('House record · 40 / 50');

  await page.setViewportSize({ width: 360, height: 700 });
  await expect(tap).toBeVisible();
  await info.attach('portrait', { body: await page.screenshot({ path: info.outputPath('portrait.png') }), contentType: 'image/png' });
  expect(await page.locator('.desk main').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.locator('[data-street]').click();
  await expect(page.locator('.range-ui')).toBeVisible();
  expect(errors).toEqual([]);
});
