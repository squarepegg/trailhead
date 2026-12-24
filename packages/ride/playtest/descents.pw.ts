import { expect, test } from '@playwright/test';
import { shippedSurvey } from '../src/descent-pair.ts';
import { trailVersion } from '../src/living-track.ts';
import { installClock, runTicks, sync } from './clock.ts';

for (const [name, width, height] of [['event-flow', 390, 844], ['trailhead', 844, 390]] as const) {
  test.describe(name, () => {
    test.use({ hasTouch: true, viewport: { width, height }, deviceScaleFactor: 2 });
    test('the featured repo can drop in offline and restart using touch', async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.route('https://api.github.com/**', route => route.abort());
      await installClock(page);
      await page.goto('/');
      await page.getByRole('button', { name: new RegExp(`GitHub descent.*${name}`, 'i') }).tap();
      await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
      await expect(page.getByRole('status')).toContainText('Included survey · Not live');
      await page.getByRole('button', { name: 'Drop in', exact: true }).tap();
      await sync(page);
      await runTicks(page, 180);
      const ride = await page.evaluate(() => {
        const { run, ticks } = window.__ride;
        return { repo: run!.activity!.living!.repo, pits: run!.course.ground.pits.length, ticks };
      });
      expect(ride).toEqual({ repo: name, pits: name === 'event-flow' ? 1 : 0, ticks: 180 });
      const pixels = await page.evaluate(() => window.__ride.scene3d.canvas.width);
      expect(pixels).toBe(width * (name === 'trailhead' ? 1 : 2));
      await expect(page.getByRole('group', { name: 'Steer and pitch' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Crouch', exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Retry', exact: true }).tap();
      await sync(page);
      await runTicks(page, 24);
      expect(await page.evaluate(() => window.__ride.ticks)).toBe(24);
      expect(errors).toEqual([]);
    });
  });
}

test.describe('jump line quality override', () => {
  test.use({ hasTouch: true, viewport: { width: 844, height: 390 }, deviceScaleFactor: 2 });
  test('lets a phone opt into full resolution', async ({ page }) => {
    await page.route('https://api.github.com/**', route => route.abort());
    await installClock(page);
    await page.goto('/?user=squarepegg&repo=trailhead&q=high');
    await page.getByRole('button', { name: 'Ride trail', exact: true }).tap();
    await sync(page);
    await runTicks(page, 24);
    expect(await page.evaluate(() => window.__ride.scene3d.canvas.width)).toBe(1688);
  });
});

test('a live push opens a jump line without changing the frozen backcountry', async ({ page }) => {
  const { owner, repo, id, pushed } = shippedSurvey('squarepegg', 'event-flow')!;
  const root = `/repos/${owner}/${repo}`, url = `/?user=${owner}&repo=${repo}`;
  const recent = new Date().toISOString();
  let date = new Date(pushed).toISOString();
  await page.route('https://api.github.com/**', route => {
    const path = new URL(route.request().url()).pathname;
    const data: Record<string, unknown> = {
      [root]: { id, owner: { login: owner }, name: repo, private: false, created_at: new Date(pushed).toISOString(), pushed_at: date },
      [root + '/contributors']: [],
      [root + '/commits']: [{ author: { login: owner }, parents: [] }],
      [root + '/releases']: [],
      '/search/issues': { total_count: 0, incomplete_results: false, items: [] },
    };
    return route.fulfill({ json: data[path] });
  });
  await installClock(page);
  const drop = page.getByRole('button', { name: 'Ride trail', exact: true });
  const inspect = async (button = drop) => {
    await button.click();
    await sync(page);
    await runTicks(page, 24);
    const { pits, survey } = await page.evaluate(() => ({
      pits: window.__ride.run!.course.ground.pits.length, survey: window.__ride.recording()!.run.activity!.living!,
    }));
    return { pits, edition: trailVersion(survey) };
  };
  await page.goto(url);
  const before = await inspect();
  date = recent;
  await page.goto('/');
  await page.locator('[data-repo="event-flow"]').click();
  await expect(page.getByRole('status')).toHaveText('Live survey');
  await expect(page.locator('.featured-state')).toHaveText('Groomed jump line');
  const after = await inspect(page.getByRole('button', { name: 'Drop in', exact: true }));
  expect(new URL(page.url()).searchParams.get('edition')).toBe(after.edition);
  expect(before.pits).toBe(1);
  expect(after.pits).toBe(0);
  expect(after.edition).not.toBe(before.edition);
  await page.goto(`${url}&edition=${before.edition}`);
  await expect(page.locator('.receipt [role=status]')).toHaveText('Frozen edition · not live data');
  expect(await inspect()).toEqual(before);
});
