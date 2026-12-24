import { expect, test, type Locator } from '@playwright/test';
import { TUNING } from '../src/bike.ts';
import { CANYON_RETURN_START, canyonReturnCourse } from '../src/canyon-return.ts';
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

  test('the canyon return and both lifts connect at Lift Plaza without ranking transfers or practice', async ({ page }, info) => {
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('https://api.github.com/**', route => route.abort());
    await installClock(page);
    await page.goto('/');
    const drop = page.locator('dialog[data-room=drop] .featured-card');
    const result = page.locator('dialog[data-room=result] .featured-card');
    const card = (name: string) => page.locator(`[data-repo="${name}"]`);
    const start = drop.getByRole('button', { name: 'Drop in', exact: true });
    const map = '[data-lift-map]';
    const bike = () => page.evaluate(() => {
      const { run, ticks } = window.__ride;
      return { name: run?.activity?.living?.repo ?? run?.course.trail?.id, x: run?.bike.x, practice: run?.practice, section: run?.section, ticks };
    });
    await expect(page.getByRole('heading', { name: 'Your Mountain' })).toBeInViewport();
    await expect(card('event-flow')).toBeInViewport();
    await expect(page.locator('[data-featured="a-line-rush"]')).toBeInViewport();
    await expect(page.locator(`.lodge ${map}`)).toBeVisible();
    await page.screenshot({ path: info.outputPath('your-mountain.png') });
    await card('event-flow').tap();

    async function orient(width: number, height: number) {
      await page.evaluate(async () => { if (document.fullscreenElement) await document.exitFullscreen(); });
      await page.setViewportSize({ width, height });
    }

    async function takeLift(button: Locator) {
      const bounds = (await button.boundingBox())!;
      const x = bounds.x + bounds.width / 2, y = bounds.y + bounds.height / 2;
      await page.touchscreen.tap(x, y);
      await page.touchscreen.tap(x, y);
      await expect(drop).toBeVisible();
    }

    for (const [name, next] of [['event-flow', 'trailhead'], ['trailhead', 'A-Line'], ['A-Line', 'trailhead']] as const) {
      const linked = name !== 'event-flow';
      if (name === 'A-Line') await orient(844, 390);
      await expect(drop.getByRole('heading', { name, exact: true })).toBeVisible();
      await expect(start).toBeInViewport({ ratio: .99 });
      if (linked) {
        await expect(drop).toContainText('Summit');
        await expect(drop.locator(map)).toHaveAttribute('data-lift-place', 'summit');
        await expect(drop.locator(map)).toHaveAccessibleName(/Merge Flags.*Big Table|Big Table.*Merge Flags/i);
        const other = drop.getByRole('button', { name: `Switch to ${next}`, exact: true });
        await expect(other).toBeInViewport({ ratio: .99 });
        expect((await other.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      } else await expect(drop.locator(map)).toHaveCount(0);
      if (name === 'A-Line') {
        await expect(drop).toContainText('Summit · From Lift Plaza');
        await page.screenshot({ path: info.outputPath('summit-from-lift.png') });
      }
      const survey = name === 'A-Line' ? undefined : shippedSurvey('squarepegg', name)!;
      const course = survey ? livingCourse({ kind: 'living', trail: 'living', living: survey }) : buildTrail(A_LINE_RUSH);
      const courseName = survey?.repo ?? A_LINE_RUSH.id;
      const options = { ...DEFAULT_RIDE, landing: !!survey };
      const model = new Run(course);
      await start.tap();
      expect(await bike()).toMatchObject({ name: courseName, x: 2, practice: false });
      const capture = (label: string, x: number) => ({
        x, observe: async () => { await page.screenshot({ path: info.outputPath(`${courseName}-${label}.png`) }); },
      });
      await rideTo(page, model, model.finishX, options, linked ? [
        capture('summit', 14),
        capture('sightline', name === 'A-Line' ? 29 : 21),
        capture('station', model.finishX - 28),
      ] : [capture('outpost', model.finishX - 28)]);
      await expect(result.getByRole('heading', { name, exact: true })).toBeVisible();
      if (linked) {
        await expect(result).toContainText('Lift Plaza');
        await expect(result.locator(map)).toHaveAttribute('data-lift-place', 'plaza');
        await expect(result.locator(map)).toHaveAttribute('data-lift-trail', courseName);
      } else {
        await expect(result).toContainText('Canyon Outpost');
        await expect(result.locator(map)).toHaveAttribute('data-lift-place', 'outpost');
      }
      const again = result.getByRole('button', { name: 'Ride again', exact: true });
      const section = result.getByRole('button', { name: /^Retry section:/ });
      const onward = result.getByRole('button', { name: linked ? `Take the lift to ${next}` : 'Ride to Lift Plaza', exact: true });
      for (const action of [again, section, onward]) {
        await expect(action).toBeInViewport({ ratio: .99 });
        expect((await action.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      }
      if (linked) await page.screenshot({ path: info.outputPath(`${courseName}-finish.png`) });
      if (survey) {
        const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('trailhead.stamps.v1') ?? '[]') as { version: string }[]);
        expect(saved.some(s => s.version === trailVersion(survey))).toBe(true);
        await expect(result.getByRole('button', { name: 'Back to repo report' })).toBeInViewport({ ratio: .99 });
        const finished = await bike();
        if (linked) await takeLift(onward);
        else {
          const stamp = () => page.evaluate(() => ({
            recording: window.__ride.recording()?.expect,
            stamps: localStorage.getItem('trailhead.stamps.v1'),
            edition: new URL(location.href).searchParams.get('edition'),
          }));
          const frozen = await stamp();
          const lapTime = await result.locator('time').innerText();
          await page.screenshot({ path: info.outputPath('outpost-result.png') });
          await onward.tap();
          const transfer = new Run(canyonReturnCourse(), TUNING, CANYON_RETURN_START, 12, false, { practice: true });
          expect(await bike()).toMatchObject({ name: transfer.course.trail!.id, x: CANYON_RETURN_START, ticks: 0 });
          await sync(page);
          await runTicks(page, 60);
          await page.getByRole('button', { name: 'Leave ride' }).tap();
          await expect(result.locator('time')).toHaveText(lapTime);
          expect(await bike()).toEqual(finished);
          await onward.tap();
          await sync(page);
          await runTicks(page, 48);
          const retryReturn = page.getByRole('navigation', { name: 'Ride menu' }).getByRole('button', { name: 'Retry', exact: true });
          await retryReturn.tap();
          expect(await bike()).toMatchObject({ x: CANYON_RETURN_START, ticks: 0 });
          await idle(page);
          await page.screenshot({ path: info.outputPath('outpost-roll-in.png') });
          const riverShot = capture('river-return', 36);
          const plazaShot = capture('plaza-return', 96);
          await rideTo(page, transfer, transfer.finishX, options, [riverShot, plazaShot]);
          await expect(result.getByRole('heading', { name: 'Lift Plaza', exact: true })).toBeVisible();
          await expect(result.locator('time')).toBeHidden();
          await expect(result.locator('time')).toHaveText('');
          expect(await stamp()).toEqual(frozen);
          const chair = result.getByRole('button', { name: 'Take the lift to A-Line', exact: true });
          await expect(chair).toBeInViewport({ ratio: .99 });
          await orient(844, 390);
          await expect(chair).toBeInViewport({ ratio: .99 });
          await expect(result.locator(map)).toBeInViewport({ ratio: .95 });
          await page.screenshot({ path: info.outputPath('canyon-arrival-landscape.png') });
          await takeLift(chair);
          await expect(drop).toContainText('Summit · From Lift Plaza');
          await runTicks(page, 44);
          await drop.getByRole('button', { name: 'Switch to trailhead', exact: true }).tap();
          await orient(390, 720);
        }
        expect(await bike()).toEqual(finished);
      } else {
        await expect(result).toContainText('Personal best!');
        await section.tap();
        const drill = await bike();
        expect(drill).toMatchObject({ name: courseName, practice: true, ticks: 0 });
        const practice = new Run(course, TUNING, drill.x, 12, false, { ...options, practice: true, section: drill.section });
        await rideTo(page, practice, practice.finishX, options);
        await expect(result).toContainText('Unranked');
        await expect(result.locator(map)).toHaveCount(0);
        await expect(onward).toHaveCount(0);
        await result.getByRole('button', { name: 'Full trail', exact: true }).tap();
        expect(await bike()).toMatchObject({ name: courseName, x: 2, practice: false, ticks: 0 });
        await rideTo(page, new Run(course), model.finishX, options);
        const finished = await bike();
        await takeLift(onward);
        await expect(drop.getByRole('heading', { name: 'trailhead', exact: true })).toBeVisible();
        await expect(drop).toContainText('Summit · From Lift Plaza');
        await expect(start).toBeInViewport({ ratio: .99 });
        expect(await bike()).toEqual(finished);
        await runTicks(page, 44);
        expect(await bike()).toEqual(finished);
        await start.tap();
        expect(await bike()).toMatchObject({ name: 'trailhead', x: 2, practice: false, ticks: 0 });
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

  test('chooses either Summit exit on a small portrait phone before dropping', async ({ page }, info) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.route('https://api.github.com/**', route => route.abort());
    await installClock(page);
    await page.goto('/');
    await page.locator('[data-repo="trailhead"]').tap();
    const preview = page.locator('dialog[data-room=drop]');
    const primary = preview.getByRole('button', { name: 'Drop in', exact: true });
    const map = preview.locator('[data-lift-map]');
    const snapshot = () => page.evaluate(() => [window.__ride.run?.course.trail?.id, window.__ride.ticks]);
    const before = await snapshot();
    await expect(preview.getByText('Summit · GitHub descent', { exact: true })).toBeVisible();
    await expect(map).toBeInViewport({ ratio: .95 });
    await page.screenshot({ path: info.outputPath('summit-320.png') });
    for (const [label, trail] of [['A-Line', 'a-line-rush'], ['trailhead', 'trailhead'], ['A-Line', 'a-line-rush']] as const) {
      const other = preview.getByRole('button', { name: `Switch to ${label}`, exact: true });
      await expect(primary).toBeInViewport({ ratio: .99 });
      await expect(other).toBeInViewport({ ratio: .99 });
      const hit = (await other.boundingBox())!;
      expect(hit.height).toBeGreaterThanOrEqual(44);
      await page.touchscreen.tap(hit.x + hit.width / 2, hit.y + hit.height / 2);
      // A repeated tap must neither drop through nor switch back.
      await page.touchscreen.tap(hit.x + hit.width / 2, hit.y + hit.height / 2);
      await expect(preview.getByRole('heading', { name: label, exact: true })).toBeVisible();
      await expect(map).toHaveAttribute('data-lift-trail', trail);
      expect(await snapshot()).toEqual(before);
      await runTicks(page, 44);
    }
    await primary.tap();
    expect(await snapshot()).toEqual(['a-line-rush', 0]);
  });

  test('a late A-Line start does not count as a full lift lap', async ({ page }) => {
    await installClock(page);
    const finish = new Run(buildTrail(A_LINE_RUSH)).finishX;
    await page.goto(`/?trail=a-line-rush&at=${finish - 11}`);
    await page.keyboard.press('Enter');
    await sync(page);
    await runTicks(page, 240);
    const receipt = page.locator('dialog[data-room=result]');
    await expect(receipt).toContainText('Unranked lap');
    await expect(receipt.getByRole('button', { name: 'Ride again' })).toBeVisible();
    await expect(receipt.getByRole('button', { name: /Take the lift/ })).toHaveCount(0);
    await expect(receipt.locator('[data-lift-map]')).toHaveCount(0);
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
