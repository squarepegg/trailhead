import { expect, test, type Locator } from '@playwright/test';
import { dockPlaza, plazaPose, reachable } from './plaza-touch.ts';
import { idle, installClock, runTicks, sync } from './clock.ts';

test.use({ hasTouch: true, viewport: { width: 320, height: 568 } });

test('the same optional map pauses the Plaza, Village and Summit without taking over their shortcuts', async ({ page }) => {
  await page.route('https://api.github.com/**', route => route.abort());
  await installClock(page);
  await page.goto('/ride/');
  await page.getByRole('button', { name: /First ride.*Meadow Run/i }).tap();
  await sync(page);
  const finished = await page.evaluate(() => {
    const { run } = window.__ride;
    for (let frame = 0; frame < 720 && !run!.over; frame++) window.__clock.run(11);
    return { complete: run!.over && !run!.dead, finishX: run!.finishX };
  });
  expect(finished.complete).toBe(true);
  await page.evaluate(async () => { if (document.fullscreenElement) await document.exitFullscreen(); });

  const plaza = page.getByRole('region', { name: 'Lift Plaza', exact: true });
  await expect(plaza).toBeVisible();
  const map = page.getByRole('dialog', { name: 'Trail map', exact: true });
  const close = map.getByRole('button', { name: 'Close map', exact: true });
  const button = (scope: Locator, name: string) => scope.getByRole('button', { name, exact: true });
  const receipt = () => page.evaluate(() => JSON.stringify(window.__ride.recording()));
  const ranked = await receipt();
  expect(JSON.parse(ranked).expect.finished).toBe(true);

  async function openMap(scope: Locator, place: string, name: string) {
    await expect(map).toBeHidden();
    const trigger = button(scope, 'Trail map');
    await reachable(trigger);
    await trigger.tap();
    await expect(map).toBeVisible();
    await expect(close).toBeFocused();
    await reachable(close);
    const svg = map.getByRole('img');
    await expect(svg).toHaveAccessibleName(new RegExp(`You are at ${name}\\.`));
    await expect(svg).toHaveAttribute('data-lift-place', place);
    await expect(svg.getByText(name, { exact: true })).toHaveAttribute('fill', '#ff893c');
    await expect(svg.getByText('Blue bench · streaming-ops', { exact: true })).toBeVisible();
    await expect(svg.getByText('Canyon Outpost', { exact: true })).toBeVisible();
    return trigger;
  }

  const coast = await plazaPose(plaza);
  const plazaMap = await openMap(plaza, 'plaza', 'Lift Plaza');
  await page.keyboard.press('KeyR');
  await page.keyboard.press('KeyW');
  await runTicks(page, 60, 4);
  // The Plaza is inert to accessibility queries while its map is modal.
  const plazaHud = page.locator('.lift-plaza-rideout');
  expect(await plazaPose(plazaHud)).toEqual(coast);
  await page.keyboard.press('Escape');
  await expect(plazaMap).toBeFocused();
  await expect(page.locator('dialog[data-room=result]')).toBeHidden();
  expect(await plazaPose(plaza)).toEqual(coast);
  expect(await receipt()).toBe(ranked);

  await (await dockPlaza(page, plaza, finished.finishX, 'village')).tap();
  const village = page.locator('.range-plaza');
  await expect(village).toBeVisible();
  await idle(page);
  const speed = village.locator('output');
  await expect(speed).toContainText('0 km/h');
  const villageMap = await openMap(village, 'village', 'Village');
  await page.keyboard.down('KeyW');
  await runTicks(page, 24, 4);
  await close.tap();
  await expect(villageMap).toBeFocused();
  await page.keyboard.down('KeyW'); // an auto-repeat, not a fresh pedal press
  await runTicks(page, 48, 4);
  await expect(speed).toContainText('0 km/h');
  await page.keyboard.up('KeyW');
  await village.getByRole('button', { name: 'Toggle personal trail map' }).tap();
  await expect(village.getByRole('heading', { name: 'Field notes' })).toBeVisible();
  await page.keyboard.press('KeyM');
  await expect(villageMap).toBeVisible();
  await button(village, 'Back to Lift Plaza').tap();
  await expect(plaza).toBeVisible();
  expect(await receipt()).toBe(ranked);

  await button(plaza, 'Take the lift to A-Line').tap();
  const chair = page.getByRole('dialog', { name: 'Chair to Summit', exact: true });
  await expect(chair).toBeVisible();
  await runTicks(page, 48);
  await button(chair, 'Skip to Summit').tap();
  await runTicks(page, 48);
  const drop = page.locator('dialog[data-room=drop]');
  await button(drop, 'Ride the Summit fork').tap();
  const fork = page.locator('.summit-fork');
  await expect(fork).toBeVisible();
  const pose = () => fork.evaluate(el => ['data-fork-x', 'data-fork-z', 'data-fork-yaw', 'data-fork-speed'].map(key => el.getAttribute(key)));
  const spawn = await pose();
  const summitMap = await openMap(fork, 'summit', 'Summit');
  await page.keyboard.down('KeyD');
  await page.keyboard.press('KeyW');
  await runTicks(page, 36, 4);
  expect(await pose()).toEqual(spawn);
  await page.keyboard.press('Escape');
  await page.keyboard.up('KeyD');
  await expect(summitMap).toBeFocused();
  await runTicks(page, 24, 4);
  expect(await pose()).toEqual(spawn);
  await page.keyboard.press('Escape');
  await expect(drop).toBeVisible();
  await expect(fork).toBeHidden();
  expect(await receipt()).toBe(ranked);
});
