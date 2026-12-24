import { expect, type Page } from '@playwright/test';
import { assist } from '../src/assist.ts';
import { Keys } from '../src/input.ts';
import { keysFor } from '../src/keyplan.ts';
import type { RideOptions } from '../src/mountain.ts';
import type { Run } from '../src/run.ts';
import { rushBot } from '../src/rush.ts';
import { sync } from './clock.ts';

// Calculate the inputs on a separate bike. Only real browser key events drive the page.
export async function rideTo(page: Page, model: Run, station: number, options: RideOptions,
    markers: readonly { x: number; observe: () => Promise<void> }[] = []) {
  const bot = rushBot(15), keys = new Keys();
  keys.steering = true;
  let tick = 0, sent = 0, next = 0;
  async function advance() {
    if (sent === tick) return;
    // A hard landing can hold the display clock for a moment, not consume a control's ticks.
    const reached = await page.evaluate(target => {
      for (let frame = 0; frame < 120 && window.__ride.ticks < target && !window.__ride.run!.over; frame++) {
        window.__clock.run(target - window.__ride.ticks);
      }
      return window.__ride.ticks;
    }, tick);
    expect(reached).toBe(tick);
    sent = tick;
  }
  await sync(page);
  try {
    while (!model.over && model.bike.x < station && tick < 15_000) {
      const { held } = keysFor(bot(model), true);
      const release = [...keys.held].filter(key => !held.has(key));
      const press = [...held].filter(key => !keys.held.has(key));
      if (release.length || press.length) await advance();
      for (const key of release) { keys.up(key); await page.keyboard.up(key); }
      for (const key of press) { keys.down(key); await page.keyboard.down(key); }
      model.step(assist(model, keys.take(), options));
      tick++;
      for (let marker = markers[next]; marker && model.bike.x >= marker.x; marker = markers[++next]) {
        await advance();
        await marker.observe();
      }
    }
    expect(model.bike.x).toBeGreaterThanOrEqual(station);
    expect(next).toBe(markers.length);
    await advance();
  } finally {
    for (const key of keys.held) await page.keyboard.up(key);
  }
}
