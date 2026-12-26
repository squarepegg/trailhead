import { expect, type Locator, type Page } from '@playwright/test';
import { runTicks } from './clock.ts';

const dockNames = { chair: 'Board the chair', village: 'Enter Main Street' } as const;
type Dock = keyof typeof dockNames;

export type PlazaPose = { x: number; d: number; yaw: number; speed: number };

export const plazaPose = (plaza: Locator): Promise<PlazaPose> => plaza.evaluate(el => ({
  x: Number(el.getAttribute('data-plaza-x')),
  d: Number(el.getAttribute('data-plaza-d')),
  yaw: Number(el.getAttribute('data-plaza-yaw')),
  speed: Number(el.getAttribute('data-plaza-speed')),
}));

export async function reachable(control: Locator) {
  await expect(control).toBeInViewport({ ratio: .99 });
  const hit = await control.evaluate(el => {
    const { left, top, width, height } = el.getBoundingClientRect();
    return height >= 44 && el.contains(document.elementFromPoint(left + width / 2, top + height / 2));
  });
  expect(hit, 'a fully visible, unobstructed touch target at least 44px tall').toBe(true);
}

export async function dockPlaza(page: Page, plaza: Locator, finishX: number, exit: Dock) {
  const button = (name: string) => plaza.getByRole('button', { name, exact: true });
  const dock = button(dockNames[exit]);
  const other = button(dockNames[exit === 'chair' ? 'village' : 'chair']);
  if (await dock.isVisible()) return dock; // Back from the Village: already parked at its portal.
  await expect(other).toBeHidden();
  if ((await plazaPose(plaza)).speed) await runTicks(page, 360, 4);
  const stopped = await plazaPose(plaza);
  expect(stopped.speed).toBe(0);
  await expect(dock).toBeHidden();
  const destination = { x: finishX + 22, d: exit === 'chair' ? 5.8 : -5.8 };
  const yaw = Math.atan2(destination.d - stopped.d, destination.x - stopped.x);
  const delta = yaw - stopped.yaw;
  const context = page.context();
  const cdp = context.browser()?.browserType().name() === 'chromium' ? await context.newCDPSession(page) : undefined;
  async function hold(name: string, goal: { yaw: number } | typeof destination | 'rest') {
    const control = button(name);
    await reachable(control);
    const bounds = (await control.boundingBox())!;
    const x = bounds.x + bounds.width / 2, y = bounds.y + bounds.height / 2;
    if (cdp) await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
    else { await page.mouse.move(x, y); await page.mouse.down(); }
    try {
      const reached = await plaza.evaluate((el, target) => {
        const field = (suffix: string) => Number(el.getAttribute(`data-plaza-${suffix}`));
        for (let ticks = 0; ticks < 600; ticks += 2) {
          window.__clock.run(2, 2);
          if (target === 'rest') {
            if (field('speed') === 0) return true;
          } else if ('yaw' in target) {
            const error = field('yaw') - target.yaw;
            if (Math.abs(Math.atan2(Math.sin(error), Math.cos(error))) < .04) return true;
          } else if (Math.hypot(field('x') - target.x, field('d') - target.d) < 2.5) return true;
        }
        return false;
      }, goal);
      expect(reached, `${name} reaches ${JSON.stringify(goal)} in Lift Plaza`).toBe(true);
    } finally {
      if (cdp) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      else await page.mouse.up();
    }
  }
  try {
    const turn = Math.atan2(Math.sin(delta), Math.cos(delta));
    if (Math.abs(turn) >= .04) await hold(turn > 0 ? 'Right' : 'Left', { yaw });
    await hold('Ride', destination);
    await expect(dock).toBeHidden(); // Inside the approach area, but still moving.
    await hold('Brake', 'rest');
  } finally {
    await cdp?.detach();
  }
  const parked = await plazaPose(plaza);
  expect(parked.speed).toBe(0);
  expect(Math.hypot(parked.x - destination.x, parked.d - destination.d)).toBeLessThan(3.6);
  await expect(other).toBeHidden();
  await reachable(dock);
  return dock;
}
