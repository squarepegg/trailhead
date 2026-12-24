import { expect, test } from '@playwright/test';
import { TUNING } from '../src/bike.ts';
import { shippedSurvey } from '../src/descent-pair.ts';
import { livingCourse, trailVersion } from '../src/living.ts';
import { DEFAULT_RIDE } from '../src/mountain.ts';
import { buildTrail } from '../src/park.ts';
import { Run } from '../src/run.ts';
import { A_LINE_RUSH } from '../src/rush.ts';
import { idle, installClock, runTicks, sync } from './clock.ts';
import { rideTo } from './ride-keys.ts';

test.describe('Your Mountain on a phone', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 720 } });

  test('all three trails share drop, results, section retry and next trail', async ({ page }, info) => {
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('https://api.github.com/**', route => route.abort());
    await installClock(page);
    await page.goto('/');
    const drop = page.locator('dialog[data-room=drop] .featured-card');
    const result = page.locator('dialog[data-room=result] .featured-card');
    const card = (name: string) => page.locator(`[data-repo="${name}"]`);
    const start = drop.getByRole('button', { name: 'Drop in', exact: true });
    const bike = () => page.evaluate(() => {
      const { run, ticks } = window.__ride;
      return { name: run?.activity?.living?.repo ?? run?.course.trail?.id, x: run?.bike.x, practice: run?.practice, section: run?.section, ticks };
    });
    await expect(page.getByRole('heading', { name: 'Your Mountain' })).toBeInViewport();
    await expect(card('event-flow')).toBeInViewport();
    await expect(page.locator('[data-featured="a-line-rush"]')).toBeInViewport();
    await page.screenshot({ path: info.outputPath('your-mountain.png') });
    await card('event-flow').tap();

    for (const [name, next] of [['event-flow', 'trailhead'], ['trailhead', 'A-Line'], ['A-Line', 'event-flow']] as const) {
      if (name === 'A-Line') {
        await page.evaluate(async () => { if (document.fullscreenElement) await document.exitFullscreen(); });
        await page.setViewportSize({ width: 844, height: 390 });
      }
      await expect(drop.getByRole('heading', { name, exact: true })).toBeVisible();
      await expect(start).toBeInViewport({ ratio: .99 });
      if (name === 'event-flow') await page.screenshot({ path: info.outputPath('repo-drop.png') });
      const survey = name === 'A-Line' ? undefined : shippedSurvey('squarepegg', name)!;
      const course = survey ? livingCourse({ kind: 'living', trail: 'living', living: survey }) : buildTrail(A_LINE_RUSH);
      const courseName = survey?.repo ?? A_LINE_RUSH.id;
      const options = { ...DEFAULT_RIDE, landing: !!survey };
      const model = new Run(course);
      await start.tap();
      expect(await bike()).toMatchObject({ name: courseName, x: 2, practice: false });
      await rideTo(page, model, model.finishX, options);
      await expect(result.getByRole('heading', { name, exact: true })).toBeVisible();
      const again = result.getByRole('button', { name: 'Ride again', exact: true });
      const section = result.getByRole('button', { name: /^Retry section:/ });
      const onward = result.getByRole('button', { name: `Next trail: ${next}`, exact: true });
      for (const action of [again, section, onward]) {
        await expect(action).toBeInViewport({ ratio: .99 });
        expect((await action.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      }
      if (name !== 'trailhead') await page.screenshot({ path: info.outputPath(`${courseName}-finish.png`) });
      if (survey) {
        const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('trailhead.stamps.v1') ?? '[]') as { version: string }[]);
        expect(saved.some(s => s.version === trailVersion(survey))).toBe(true);
        await onward.tap();
      } else {
        await expect(result).toContainText('Personal best!');
        await section.tap();
        const drill = await bike();
        expect(drill).toMatchObject({ name: courseName, practice: true, ticks: 0 });
        const practice = new Run(course, TUNING, drill.x, 12, false, { ...options, practice: true, section: drill.section });
        await rideTo(page, practice, practice.finishX, options);
        await expect(result).toContainText('Unranked');
        await result.getByRole('button', { name: 'Full trail', exact: true }).tap();
        expect(await bike()).toMatchObject({ name: courseName, x: 2, practice: false, ticks: 0 });
        await idle(page);
        await page.getByRole('button', { name: 'Leave ride' }).tap();
        await expect(page.locator('[data-featured="a-line-rush"] time')).toContainText('PB');
        await expect(card('event-flow').locator('time')).toContainText('PB');
        await expect(card('trailhead').locator('time')).toContainText('PB');
      }
    }
    expect(errors).toEqual([]);
  });

  test('can drop before GitHub answers, and a late survey cannot replace the ride', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    let release!: () => void;
    const blocked = new Promise<void>(resolve => { release = resolve; });
    await page.route('https://api.github.com/**', async route => {
      await blocked;
      await route.fulfill({ status: 403, json: {} }).catch(() => {});
    });
    await installClock(page);
    await page.goto('/');
    await page.locator('[data-repo="event-flow"]').tap();
    await expect(page.getByRole('status')).toHaveText('Included survey · Checking GitHub…');
    const drop = page.getByRole('button', { name: 'Drop in', exact: true });
    await expect(drop).toBeInViewport({ ratio: .99 });
    await drop.tap();
    await sync(page);
    await runTicks(page, 24);
    release();
    await idle(page);
    const snapshot = await page.evaluate(() => ({ repo: window.__ride.run?.activity?.living?.repo, ticks: window.__ride.ticks }));
    expect(snapshot).toEqual({ repo: 'event-flow', ticks: 24 });
    expect(new URL(page.url()).searchParams.get('edition')).toBe(trailVersion(shippedSurvey('squarepegg', 'event-flow')!));
    await expect(page.locator('dialog[open][data-room=drop]')).toHaveCount(0);
  });

  test('keeps the authored catalogue one tap away', async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Your Mountain' })).toBeInViewport();
    await expect(page.locator('[data-featured="a-line-rush"]')).toBeInViewport();
    await page.getByRole('button', { name: 'Bike Park', exact: true }).tap();
    await expect(page.getByRole('group', { name: 'Trail group' })).toBeVisible();
    await page.getByRole('button', { name: 'Short laps', exact: true }).tap();
    await expect(page.locator('[data-trail="a-line-rush"]')).toBeVisible();
  });
});
