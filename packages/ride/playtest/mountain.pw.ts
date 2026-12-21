import { expect, test } from '@playwright/test';
import { idle, installClock, runTicks, sync } from './clock.ts';

test('named repo opens the living trail, restarts, and has a playable archived edition', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await installClock(page);
  await page.goto('/?demo&repo=laceup');
  const drop = page.getByRole('button', { name:'Ride trail', exact:true });
  await expect(drop).toBeVisible();
  await expect(page.getByRole('button', {name:/Race v2.1.0/})).toBeVisible();
  await drop.press('Enter');
  await sync(page);
  await runTicks(page, 100);
  expect(await page.evaluate(() => window.__ride.recording()?.run.activity?.living?.repo)).toBe('laceup');
  await page.keyboard.press('r');
  await sync(page);
  await runTicks(page, 20);
  expect(await page.evaluate(() => window.__ride.ticks)).toBe(20);
  await page.keyboard.press('Escape');
  await idle(page);
  await expect(page.getByRole('heading',{name:'Living mountain'})).toBeVisible();
  await page.getByRole('button',{name:/Race release/}).first().press('Enter');
  await sync(page);
  await runTicks(page, 10);
  expect(await page.evaluate(() => window.__ride.recording()?.run.activity?.living?.race)).toBe(true);
  expect(errors).toEqual([]);
});

test('named repo links a real merge, freezes its Cup and keeps the survey through throttling', async ({ page }) => {
  let limited = false;
  await page.route('https://api.github.com/**', async route => {
    if (limited) return route.fulfill({ status: 429, json: {} });
    const path = new URL(route.request().url()).pathname;
    const root = '/repos/ada/ride';
    const date = '2025-12-01T00:00:00Z';
    const data: Record<string, unknown> = {
      [root]: { id: 987, owner: { login:'ada' }, name:'ride', private:false, created_at:date, pushed_at:date },
      [root + '/contributors']: [{ login:'beau', contributions:1 }],
      [root + '/commits']: [{ author:{login:'beau'}, parents:[] }],
      [root + '/releases']: [{ id:12, draft:false, tag_name:'v4' }],
      '/search/issues': { total_count:1, incomplete_results:false, items:[{ number:42, pull_request:{ merged_at:date } }] },
    };
    await route.fulfill({ json:data[path] });
  });
  await page.goto('/?user=ada&repo=ride');
  await expect(page.getByRole('button',{name:'Race v4 Cup'})).toBeVisible();
  await page.locator('.receipt summary').click();
  await expect(page.getByRole('link',{name:/PR #42/})).toHaveAttribute('href','https://github.com/ada/ride/pull/42');
  limited = true;
  await page.reload();
  await expect(page.locator('.receipt [role=status]')).toContainText('Saved survey, not live data');
  await expect(page.getByRole('button',{name:'Ride trail', exact:true})).toBeVisible();
  await page.goto('/?user=other&repo=ride');
  await expect(page.getByRole('heading',{name:'Trail unavailable'})).toBeVisible();
});

test('a missing edition is explicit, not a different ride', async ({ page }) => {
  await page.goto('/?demo&repo=brain&edition=absent');
  await expect(page.getByRole('heading', {name: 'Edition unavailable'})).toBeVisible();
  expect(await page.evaluate(() => window.__ride.ticks)).toBe(0);
});
