import type { Page } from '@playwright/test';

/**
 * The page's frame clock, owned by the test. An init script replaces `requestAnimationFrame` and `performance.now` before the game
 * loads, so a frame happens only when the test asks for one, and each frame is as long as the test says. That makes a browser run as
 * repeatable as the headless one: the game's fixed-step clock gets exactly the ticks asked for, and a key pressed between two frames
 * reaches exactly the tick the recording says.
 *
 * Every frame's length is set so that, after it, the game's tick accumulator sits half a tick short of the next tick. Rounding can then
 * never add or drop a tick, however long the run. Frames run up to 11 ticks (the game caps a frame at 0.1 s), or 2 (a 60 Hz screen)
 * when the camera and effects should look the way a person sees them.
 */
function install(): void {
  const STEP_MS = 1000 / 120;
  let now = 0;
  let queue: FrameRequestCallback[] = [];
  let base = 0;
  let ticks = 0;
  Object.defineProperty(performance, 'now', { value: () => now, configurable: true });
  window.requestAnimationFrame = (cb) => {
    queue.push(cb);
    return queue.length;
  };
  window.cancelAnimationFrame = () => {};
  const frame = (t: number) => {
    now = t;
    const q = queue;
    queue = [];
    for (const cb of q) cb(now);
  };
  Object.assign(window, {
    __clock: {
      /** The game just reset its tick accumulator (a run started, a recording opened): count ticks from here. */
      sync() {
        base = now;
        ticks = 0;
      },
      /** Run `n` ticks in frames of at most `perFrame` ticks. */
      run(n: number, perFrame = 11) {
        while (n > 0) {
          const k = Math.min(n, perFrame);
          ticks += k;
          n -= k;
          frame(base + (ticks + 0.5) * STEP_MS);
        }
      },
      /** One frame with no ticks: the ready card, a run that is over. */
      idle() {
        frame(now + 1);
      },
    },
  });
}

export async function installClock(page: Page): Promise<void> {
  await page.addInitScript(install);
}

export const sync = (page: Page) => page.evaluate(() => window.__clock.sync());
export const runTicks = (page: Page, n: number, perFrame = 11) => page.evaluate(([n, f]) => window.__clock.run(n, f), [n, perFrame] as const);
export const idle = (page: Page) => page.evaluate(() => window.__clock.idle());
