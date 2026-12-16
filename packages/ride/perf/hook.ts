import type { Raw } from './metrics.ts';

/**
 * Runs in the page before the game loads (`page.addInitScript`). Measures the real frame clock, long tasks and the sim's pace, and
 * drives the game from a key plan on the real clock: keys go in by synthetic events in the page, not by round trips to the test, so the
 * only latency is the frame the key lands in. `window.__soak` is read and reset by the test.
 */
export interface KeyStepJson {
  t: number;
  up: string[];
  down: string[];
  tap: string[];
}

export interface SoakHandle {
  /** Start riding `plan`: it tracks the game's recorded tick, and presses R when the run is over. */
  drive(plan: KeyStepJson[]): void;
  stop(): void;
  /** Forget everything measured so far (the warm-up). */
  reset(): void;
  read(): Raw;
}

declare global {
  interface Window {
    __soak: SoakHandle;
  }
}

export function install(): void {
  const raw: Raw = { frames: [], work: [], longTasks: [], tickRates: [], errors: 0, restarts: 0 };
  let plan: KeyStepJson[] | null = null;
  let cursor = 0;
  let lastTicks = 0;
  let held = new Set<string>();
  const nativeRaf = window.requestAnimationFrame.bind(window);
  // Time the game's frame callbacks (this hook's own loop uses the native function and is not wrapped).
  window.requestAnimationFrame = (cb) =>
    nativeRaf((t) => {
      const s = performance.now();
      cb(t);
      raw.work.push(performance.now() - s);
    });
  let lastFrame = performance.now();
  let lastSample = { at: performance.now(), ticks: 0 };

  const key = (type: 'keydown' | 'keyup', code: string) => document.body.dispatchEvent(new KeyboardEvent(type, { code, key: code, bubbles: true, cancelable: true }));
  const releaseAll = () => {
    for (const k of held) key('keyup', k);
    held = new Set();
  };

  const tick = (now: number) => {
    raw.frames.push(now - lastFrame);
    lastFrame = now;
    if (plan) {
      const ride = (window as unknown as { __ride?: { ticks: number; run: { over: boolean } | null } }).__ride;
      const ticks = ride?.ticks ?? 0;
      if (ride?.run?.over) {
        // The run ended (finished, or out of lives): press R for a new one and start the plan again.
        releaseAll();
        key('keydown', 'KeyR');
        key('keyup', 'KeyR');
        raw.restarts++;
        cursor = 0;
        lastTicks = 0;
        lastSample = { at: now, ticks: 0 };
      } else {
        if (ticks < lastTicks) {
          // The game started a new run on its own.
          releaseAll();
          cursor = 0;
          lastSample = { at: now, ticks };
        }
        lastTicks = ticks;
        while (cursor < plan.length && plan[cursor]!.t <= ticks) {
          const s = plan[cursor++]!;
          for (const k of s.up) {
            key('keyup', k);
            held.delete(k);
          }
          for (const k of s.down) {
            key('keydown', k);
            held.add(k);
          }
          for (const k of s.tap) {
            key('keydown', k);
            key('keyup', k);
          }
        }
        if (now - lastSample.at >= 1000) {
          const dt = (ticks - lastSample.ticks) / ((now - lastSample.at) / 1000);
          // A second with no progress counts as 0: a stalled sim must fail the pace budget, not vanish from it.
          raw.tickRates.push(dt);
          lastSample = { at: now, ticks };
        }
      }
    }
    nativeRaf(tick);
  };
  nativeRaf(tick);

  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) raw.longTasks.push([Math.round(e.startTime), Math.round(e.duration)]);
    }).observe({ entryTypes: ['longtask'] });
  } catch {
    // Not every engine reports long tasks; the soak runs on Chromium, which does.
  }
  addEventListener('error', () => raw.errors++);
  addEventListener('unhandledrejection', () => raw.errors++);
  const consoleError = console.error.bind(console);
  console.error = (...a: unknown[]) => {
    raw.errors++;
    consoleError(...a);
  };

  window.__soak = {
    drive(p) {
      plan = p;
      cursor = 0;
      lastTicks = 0;
      lastSample = { at: performance.now(), ticks: 0 };
    },
    stop() {
      plan = null;
      releaseAll();
    },
    reset() {
      // Timing starts now: the next frame gap and sim sample must not include the warm-up or the GC the test ran in between. Errors stay
      // cumulative for the page: one during start-up or warm-up still fails the soak.
      lastFrame = performance.now();
      lastSample = { at: lastFrame, ticks: (window as unknown as { __ride?: { ticks: number } }).__ride?.ticks ?? 0 };
      raw.frames.length = 0;
      raw.work.length = 0;
      raw.longTasks.length = 0;
      raw.tickRates.length = 0;
      raw.restarts = 0;
    },
    read: () => structuredClone(raw),
  };
}
