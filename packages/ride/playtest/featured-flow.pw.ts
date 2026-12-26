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
import { dockPlaza, plazaPose, reachable, type PlazaPose } from './plaza-touch.ts';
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
    const plaza = page.locator('.lift-plaza-rideout');
    const plazaTime = plaza.locator('[data-plaza-time]');
    const button = (scope: Locator, name: string) => scope.getByRole('button', { name, exact: true });
    const card = (name: string) => page.locator(`[data-repo="${name}"]`);
    const start = drop.getByRole('button', { name: 'Drop in', exact: true });
    const chair = page.getByRole('dialog', { name: 'Chair to Summit', exact: true });
    const skip = chair.getByRole('button', { name: 'Skip to Summit', exact: true });
    const back = chair.getByRole('button', { name: 'Back to Lift Plaza', exact: true });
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

    async function freezeRide() {
      const frozen = await page.evaluateHandle(() => ({
        run: window.__ride.run,
        ticks: window.__ride.ticks,
        recording: JSON.stringify(window.__ride.recording()),
        stamps: localStorage.getItem('trailhead.stamps.v1'),
      }));
      return {
        check: async () => expect(await frozen.evaluate(before => ({
          sameRun: before.run === window.__ride.run,
          sameTicks: before.ticks === window.__ride.ticks,
          sameRecording: before.recording === JSON.stringify(window.__ride.recording()),
          sameStamps: before.stamps === localStorage.getItem('trailhead.stamps.v1'),
        }))).toEqual({ sameRun: true, sameTicks: true, sameRecording: true, sameStamps: true }),
        dispose: () => frozen.dispose(),
      };
    }

    async function boardChair(button: Locator) {
      await button.tap();
      await expect(chair).toBeVisible();
      await expect(skip).toBeEnabled();
      for (const control of [skip, back]) {
        await expect(control).toBeInViewport({ ratio: .99 });
        expect(await control.evaluate(el => {
          const { x, y, width, height } = el.getBoundingClientRect();
          return height >= 44 && el === document.elementFromPoint(x + width / 2, y + height / 2);
        })).toBe(true);
      }
      await expect(drop).toBeHidden();
    }

    async function summit(destination: string) {
      await expect(chair).toBeHidden();
      await expect(drop.getByRole('heading', { name: destination, exact: true })).toBeVisible();
      await expect(drop).toContainText('Summit · From Lift Plaza');
      await expect(start).toBeEnabled();
    }

    async function skipChair(destination: string) {
      const bounds = (await skip.boundingBox())!;
      const x = bounds.x + bounds.width / 2, y = bounds.y + bounds.height / 2;
      await page.touchscreen.tap(x, y);
      // A second tap at Skip's old position must not drop in or switch trails.
      await page.touchscreen.tap(x, y);
      await summit(destination);
    }

    async function cancelChair(hud: string, pose: PlazaPose) {
      await back.tap();
      await expect(chair).toBeHidden();
      await expect(drop).toBeHidden();
      await expect(result).toBeHidden();
      await expect(plaza).toBeVisible();
      expect(await plaza.innerText()).toBe(hud);
      expect(await plazaPose(plaza)).toEqual(pose);
    }

    async function expectPlaza(name: string, destination: string) {
      await expect(plaza.getByRole('heading', { name, exact: true })).toBeVisible();
      await expect(result).toBeHidden();
      await expect(plazaTime).toHaveText(/^\d+:\d\d\.\d\d$/);
      for (const label of ['Ride again', 'Lap details', `Take the lift to ${destination}`]) {
        await reachable(button(plaza, label));
      }
      return plazaTime.innerText();
    }

    async function receiptBack(name: string, time: string, place: 'plaza' | 'outpost', courseName: string) {
      const parked = await plazaPose(plaza);
      await button(plaza, 'Lap details').tap();
      await expect(plaza).toBeHidden();
      await expect(result.getByRole('heading', { name, exact: true })).toBeVisible();
      await expect(result.locator('time')).toHaveText(time);
      await expect(result.locator(map)).toHaveAttribute('data-lift-place', place);
      await expect(result.locator(map)).toHaveAttribute('data-lift-trail', courseName);
      const resume = button(result, 'Back to Lift Plaza');
      await reachable(resume);
      await reachable(button(result, 'Ride again'));
      await reachable(result.getByRole('button', { name: /^Retry section:/ }));
      if (name !== 'A-Line') await reachable(button(result, 'Back to repo report'));
      await resume.tap();
      await expect(result).toBeHidden();
      await expect(plazaTime).toHaveText(time);
      expect(await plazaPose(plaza)).toEqual(parked);
      return parked;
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
      const onward = button(plaza, `Take the lift to ${next}`);
      const section = result.getByRole('button', { name: /^Retry section:/ });
      const travel = button(result, 'Ride to Lift Plaza');
      const finished = await bike();
      const original = await freezeRide();
      if (linked) {
        const time = await expectPlaza(name, next);
        expect((await plazaPose(plaza)).x).toBeCloseTo((await bike()).x!);
        await page.screenshot({ path: info.outputPath(`${courseName}-finish.png`) });
        await dockPlaza(page, plaza, model.finishX, 'chair');
        await receiptBack(name, time, 'plaza', courseName);
        await original.check();
      } else {
        await expect(plaza).toBeHidden();
        await expect(result.getByRole('heading', { name, exact: true })).toBeVisible();
        await expect(result).toContainText('Canyon Outpost');
        await expect(result.locator(map)).toHaveAttribute('data-lift-place', 'outpost');
        for (const action of [button(result, 'Ride again'), section, travel, button(result, 'Back to repo report')]) {
          await reachable(action);
        }
      }
      if (survey) {
        const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('trailhead.stamps.v1') ?? '[]') as { version: string }[]);
        expect(saved.some(s => s.version === trailVersion(survey))).toBe(true);
        if (linked) {
          const parked = await plazaPose(plaza);
          const hud = await plaza.innerText();
          await runTicks(page, 48);
          await boardChair(button(plaza, 'Board the chair'));
          await runTicks(page, 48);
          await original.check();
          await cancelChair(hud, parked);
          await original.check();

          await runTicks(page, 48);
          await boardChair(onward);
          await idle(page);
          await expect(chair.locator('.chair-vista canvas')).toBeInViewport();
          await page.screenshot({ path: info.outputPath('chair-start.png') });
          await orient(320, 568);
          await expect(chair.locator('.chair-vista canvas')).toBeInViewport();
          await expect(skip).toBeInViewport({ ratio: .99 });
          await expect(back).toBeInViewport({ ratio: .99 });

          await sync(page);
          await runTicks(page, 960); // Eight seconds of elapsed chair frames, not ride ticks.
          await page.keyboard.press('KeyR');
          await original.check();
          const landmark = chair.locator('[data-chair-landmark]');
          await expect(landmark.filter({ hasText: 'Big Table' })).toBeInViewport();
          await expect(landmark.filter({ hasText: 'Merge Flags' })).toBeInViewport();
          await page.screenshot({ path: info.outputPath('chair-upper-portrait.png') });
          await orient(844, 390);
          await expect(landmark).toBeInViewport();
          await idle(page);
          await page.screenshot({ path: info.outputPath('chair-upper-landmarks.png') });
          await runTicks(page, 234);
          await expect(chair).toBeVisible();
          await expect(drop).toBeHidden();
          await page.screenshot({ path: info.outputPath('chair-summit-approach.png') });

          await runTicks(page, 7); // Just past ten seconds: the untimed fork, not a drop.
          const fork = page.getByRole('dialog', { name: 'Summit fork', exact: true });
          await expect(chair).toBeHidden();
          await expect(fork).toBeVisible();
          await expect(drop).toBeHidden();
          await original.check();
          await fork.getByRole('button', { name: 'Trail shortcuts', exact: true }).tap();
          await summit(next);
          await expect(drop.getByRole('button', { name: 'Switch to trailhead', exact: true })).toBeEnabled();
          await expect(drop).toContainText('trailhead · Merge Flags');
          await expect(drop).toContainText('A-Line · Big Table');
          await original.check();
        } else {
          const stamp = () => page.evaluate(() => ({
            recording: window.__ride.recording()?.expect,
            stamps: localStorage.getItem('trailhead.stamps.v1'),
            edition: new URL(location.href).searchParams.get('edition'),
          }));
          const frozen = await stamp();
          const lapTime = await result.locator('time').innerText();
          await page.screenshot({ path: info.outputPath('outpost-result.png') });
          await travel.tap();
          const transfer = new Run(canyonReturnCourse(), TUNING, CANYON_RETURN_START, 12, false, { practice: true });
          expect(await bike()).toMatchObject({ name: transfer.course.trail!.id, x: CANYON_RETURN_START, practice: true, ticks: 0 });
          await expect(plaza).toBeHidden();
          await expect(result).toBeHidden();
          await sync(page);
          await runTicks(page, 60);
          await page.getByRole('button', { name: 'Leave ride' }).tap();
          await expect(result.locator('time')).toHaveText(lapTime);
          expect(await bike()).toEqual(finished);
          await travel.tap();
          await sync(page);
          await runTicks(page, 48);
          const retryReturn = page.getByRole('navigation', { name: 'Ride menu' }).getByRole('button', { name: 'Retry', exact: true });
          await retryReturn.tap();
          expect(await bike()).toMatchObject({ x: CANYON_RETURN_START, ticks: 0 });
          await idle(page);
          await page.screenshot({ path: info.outputPath('outpost-roll-in.png') });
          const riverShot = capture('river-return', 36);
          const plazaShot = capture('plaza-return', 96);
          // The active clock returns to the ranked lap at the handoff; only drive the connector up to the final roll.
          await rideTo(page, transfer, transfer.finishX - 2, options, [riverShot, plazaShot]);
          await expect(plaza).toBeHidden();
          await runTicks(page, 48, 2);
          expect(await expectPlaza(name, 'A-Line')).toBe(lapTime);
          expect(await stamp()).toEqual(frozen);
          await original.check();
          const canyonLift = button(plaza, 'Take the lift to A-Line');
          await dockPlaza(page, plaza, transfer.finishX, 'chair');
          const arrival = await receiptBack(name, lapTime, 'outpost', courseName);
          await orient(844, 390);
          await runTicks(page, 4, 2);
          expect(await page.evaluate(() => window.__ride.scene3d.camera.aspect)).toBeCloseTo(844 / 390);
          await reachable(canyonLift);
          await page.screenshot({ path: info.outputPath('canyon-arrival-landscape.png') });
          const hud = await plaza.innerText();
          await runTicks(page, 48);
          await boardChair(canyonLift);
          await sync(page);
          await runTicks(page, 240);
          await original.check();
          await cancelChair(hud, arrival);
          await original.check();
          await expect(plazaTime).toHaveText(lapTime);
          await page.emulateMedia({ reducedMotion: 'reduce' });
          await runTicks(page, 48);
          await boardChair(canyonLift);
          await expect(chair.locator('canvas')).toHaveCount(0);
          await runTicks(page, 1205);
          await expect(chair).toContainText('Motion off');
          await skipChair('A-Line');
          await page.emulateMedia({ reducedMotion: 'no-preference' });
          await original.check();
          await runTicks(page, 44);
          await drop.getByRole('button', { name: 'Switch to trailhead', exact: true }).tap();
          await orient(390, 720);
        }
        expect(await bike()).toEqual(finished);
        await original.dispose();
      } else {
        await original.dispose();
        await runTicks(page, 48);
        await button(plaza, 'Lap details').tap();
        await expect(result).toContainText('Personal best!');
        await reachable(section);
        await section.tap();
        const drill = await bike();
        expect(drill).toMatchObject({ name: courseName, practice: true, ticks: 0 });
        const practice = new Run(course, TUNING, drill.x, 12, false, { ...options, practice: true, section: drill.section });
        await rideTo(page, practice, practice.finishX, options);
        await expect(result).toContainText('Unranked');
        await expect(plaza).toBeHidden();
        await expect(result.locator(map)).toHaveCount(0);
        await expect(result.getByRole('button', { name: /Take the lift|Ride to Lift Plaza|Back to Lift Plaza/ })).toHaveCount(0);
        await result.getByRole('button', { name: 'Full trail', exact: true }).tap();
        expect(await bike()).toMatchObject({ name: courseName, x: 2, practice: false, ticks: 0 });
        await rideTo(page, new Run(course), model.finishX, options);
        await expectPlaza(name, next);
        const reridden = await bike();
        const rankedRetry = await freezeRide();
        const village = await dockPlaza(page, plaza, model.finishX, 'village');
        const parked = await plazaPose(plaza);
        await page.screenshot({ path: info.outputPath('a-line-village-dock.png') });
        await village.tap();
        const street = page.locator('.range-ui');
        await expect(street).toBeVisible();
        await expect(plaza).toBeHidden();
        await button(street, 'Back to Lift Plaza').tap();
        await expect(plaza).toBeVisible();
        expect(await plazaPose(plaza)).toEqual(parked);
        await rankedRetry.check();
        await boardChair(onward);
        await skipChair('trailhead');
        await expect(start).toBeInViewport({ ratio: .99 });
        expect(await bike()).toEqual(reridden);
        await runTicks(page, 44);
        await rankedRetry.check();
        await rankedRetry.dispose();
        expect(await bike()).toEqual(reridden);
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
    await expect(page.locator('.lift-plaza-rideout')).toBeHidden();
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
    await page.getByRole('button', { name: 'More trails', exact: true }).tap();
    await expect(page.getByRole('group', { name: 'Trail group' })).toBeVisible();
    await page.getByRole('button', { name: 'Short laps', exact: true }).tap();
    await expect(page.locator('[data-trail="a-line-rush"]')).toBeVisible();
  });
});
