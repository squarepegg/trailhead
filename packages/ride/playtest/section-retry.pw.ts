import { expect, test } from '@playwright/test';
import { TUNING } from '../src/bike.ts';
import { shippedSurvey } from '../src/descent-pair.ts';
import { livingCourse, trailVersion } from '../src/living.ts';
import { DEFAULT_RIDE } from '../src/mountain.ts';
import { Run } from '../src/run.ts';
import { idle, installClock, runTicks, sync } from './clock.ts';
import { rideTo } from './ride-keys.ts';

const options = { ...DEFAULT_RIDE, landing: true };

for (const [repo, name, width, height] of [
  ['event-flow', 'Broken timber', 390, 844], ['trailhead', 'Inside transfer', 844, 390],
] as const) {
  test.describe(repo, () => {
    test.use({ hasTouch: true, viewport: { width, height } });
    test('retries only the named choice and returns to the same ranked trail', async ({ page }) => {
      const survey = shippedSurvey('squarepegg', repo)!;
      const course = livingCourse({ kind: 'living', trail: 'living', living: survey });
      const { line, approach } = course.trail!.choice!;
      const sections = course.stretches[0]!.sections;
      const index = sections.findIndex(section => section.x0 <= line.lip && line.lip < section.x1);
      const full = new Run(course);
      const expectedEdition = trailVersion(survey);
      const inspect = async () => {
        const { x, snapshot, ...state } = await page.evaluate(() => {
          const { run, ticks } = window.__ride;
          return { x: run!.bike.x, snapshot: run!.activity!.living!, practice: run!.practice,
            section: run!.section ?? null, finish: run!.finishX, ticks };
        });
        return { x, edition: trailVersion(snapshot), ...state };
      };
      const rankedBest = () => page.evaluate(() => localStorage.getItem('trailhead.stamps.v1'));
      const results = page.locator('dialog[data-room="result"] .receipt');
      const named = { name: `Retry section: ${name}`, exact: true } as const;
      const touchMenu = page.getByRole('navigation', { name: 'Ride menu' });
      const touchRetry = touchMenu.getByRole('button', named);
      const lapRetry = touchMenu.getByRole('button', { name: 'Retry', exact: true });
      const base = process.env.MOUNTAIN_BUILD === '1' ? '/ride/' : '/';
      await page.route('https://api.github.com/**', route => route.abort());
      await installClock(page);
      await page.goto(`${base}?user=squarepegg&repo=${repo}&q=low`);
      await page.getByRole('button', { name: 'Ride trail', exact: true }).tap();
      await idle(page);
      await expect(lapRetry).toBeVisible();
      await expect(touchRetry).toBeHidden();

      await rideTo(page, full, approach - 5, options);
      await idle(page);
      await expect(touchRetry).toBeVisible();
      await expect(lapRetry).toBeVisible();
      await touchRetry.tap();
      const start = await inspect();
      expect(start).toMatchObject({ edition: expectedEdition, practice: true, section: index, finish: sections[index]!.x1, ticks: 0 });
      expect(start.x).toBeLessThanOrEqual(approach - 12);
      await sync(page);
      await runTicks(page, 24);
      expect((await inspect()).x).toBeGreaterThan(start.x);
      await touchRetry.tap();
      expect(await inspect()).toEqual(start);

      const practice = new Run(course, TUNING, start.x, 12, true, { ...DEFAULT_RIDE, practice: true, section: index });
      await rideTo(page, practice, practice.finishX, options);
      await expect(results).toContainText('Unranked');
      await expect(results).toContainText(course.trail!.choice!.safe);
      expect(await rankedBest()).toBeNull();
      await expect(results.getByRole('button').first()).toHaveAccessibleName(named.name);
      await results.getByRole('button', named).tap();
      expect(await inspect()).toEqual(start);
      await rideTo(page, new Run(course, TUNING, start.x, 12, true, { ...DEFAULT_RIDE, practice: true, section: index }), practice.finishX, options);
      await results.getByRole('button', { name: 'Full trail', exact: true }).tap();
      const ranked = new Run(course);
      expect(await inspect()).toEqual({ x: 2, edition: expectedEdition, practice: false, section: null, finish: ranked.finishX, ticks: 0 });
      await rideTo(page, ranked, ranked.finishX, options);
      await expect(results.getByRole('button', { name: 'Ride again', exact: true })).toBeInViewport();
      await expect(results.getByRole('button', named)).toBeVisible();
      await expect(results).toContainText('Personal best');
      expect(await rankedBest()).not.toBeNull();
    });
  });
}
