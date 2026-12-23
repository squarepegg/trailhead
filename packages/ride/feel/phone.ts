import { chromium, type Browser, type CDPSession, type Page } from '@playwright/test';
import { createServer, type ViteDevServer } from 'vite';
import { createServer as listen } from 'node:net';
import { fileURLToPath } from 'node:url';
import { installClock, runTicks, sync } from '../playtest/clock.ts';
import type { Recording } from '../src/replay.ts';
import type { Habit, Thumb } from '../src/thumb.ts';
import type { LivingTrail } from '../src/living-data.ts';
import { archiveTrail } from '../src/dispatch.ts';
import { trailVersion } from '../src/living-track.ts';

/** What the thumbs do until told otherwise. The page's `Thumb` turns it into a stick and buttons on the run's clock. */
export interface Hands { aim: number; habit: Habit; trick?: 'whip' | 'table' | 'barspin' }
export type Course = { trail: string } | { living: LivingTrail };
export interface Look { t: number; x: number; over: boolean; dead: boolean; crashes: number; air: number; speed: number; label: string }

/** Ticks between two moves of a thumb: 15 a second. */
const MOVE = 8;
const TOUCH = { stick: 1, load: 2, side: 3, upper: 4 } as const;
type Finger = { x: number; y: number; id: number };

declare global { interface Window { __hands?: { thumb: Thumb; trick: string | null; tricked: number } } }

/** A landscape phone. Touches go through the browser's own touch input to the buttons on the screen, so what cannot be pressed cannot be ridden. */
export class Phone {
  readonly page: Page;
  readonly #browser: Browser;
  readonly #server: ViteDevServer;
  readonly #cdp: CDPSession;
  readonly errors: string[] = [];
  #hands: Hands = { aim: 0, habit: 'steer' };
  #fingers = new Map<number, Finger>();
  #spots!: Record<'stick' | 'load' | 'side' | 'upper', { x: number; y: number }>;
  #radius = 1;

  private constructor(page: Page, browser: Browser, server: ViteDevServer, cdp: CDPSession) {
    this.page = page;
    this.#browser = browser;
    this.#server = server;
    this.#cdp = cdp;
    page.on('pageerror', e => this.errors.push(e.message));
  }

  static async open(size = { width: 844, height: 390 }): Promise<Phone> {
    // Vite reads port 0 as its default, so several phones at once each need a real free one.
    const port = await new Promise<number>((resolve, reject) => {
      const probe = listen().on('error', reject).listen(0, '127.0.0.1', () => {
        const { port } = probe.address() as { port: number };
        probe.close(() => resolve(port));
      });
    });
    const server = await createServer({ root: fileURLToPath(new URL('..', import.meta.url)), logLevel: 'error',
      server: { port, strictPort: true, host: '127.0.0.1', hmr: false, watch: null }, clearScreen: false });
    await server.listen();
    let browser: Browser | undefined;
    try {
      browser = await chromium.launch({ args: process.platform === 'darwin' ? ['--enable-gpu'] : [] });
      const context = await browser.newContext({ baseURL: server.resolvedUrls!.local[0]!, viewport: size, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
      const page = await context.newPage();
      await page.route('https://api.github.com/**', route => route.abort());
      await installClock(page);
      return new Phone(page, browser, server, await context.newCDPSession(page));
    } catch (error) {
      await browser?.close();
      await server.close();
      throw error;
    }
  }

  async close(): Promise<void> {
    try { await this.#browser.close(); }
    finally { await this.#server.close(); }
  }

  /** Load a course and drop in. */
  async start(course: Course, seed: number): Promise<void> {
    await this.#touch(new Map());
    this.#hands = { aim: 0, habit: 'steer' };
    if ('trail' in course) {
      await this.page.goto(`/?trail=${course.trail}`);
      await this.page.getByRole('button', { name: /^Quick drop/ }).last().tap();
    } else {
      // The survey is the ride: serve it as a saved edition, so nothing here depends on GitHub.
      const t = course.living;
      const storage = new Map<string, string>();
      archiveTrail({ getItem: key => storage.get(key) ?? null, setItem: (key, value) => { storage.set(key, value); } }, t);
      await this.page.goto('/?trail=meadow-run');
      await this.page.evaluate(entries => { for (const [k, v] of entries) localStorage.setItem(k, v); }, [...storage]);
      await this.page.goto(`/?${new URLSearchParams({ user: t.owner, repo: t.repo, edition: trailVersion(t) })}`);
      await this.page.getByRole('button', { name: 'Ride trail', exact: true }).tap();
    }
    await sync(this.page);
    await runTicks(this.page, 2);
    await this.page.evaluate(async ([path, n]) => {
      const { Thumb } = await import(/* @vite-ignore */ path) as typeof import('../src/thumb.ts');
      window.__hands = { thumb: new Thumb('steer', n), trick: null, tricked: 0 };
    }, ['/src/thumb.ts', seed] as const);
    const spot = async (selector: string) => {
      const box = (await this.page.locator(`#thumbs ${selector}`).boundingBox())!;
      return { x: box.x + box.width / 2, y: box.y + box.height / 2, r: box.width / 2 };
    };
    const [stick, load, side, upper] = await Promise.all(['.thumb-pad', '[data-hold="Space"]', '[data-side]', '[data-upper]'].map(spot));
    this.#radius = stick!.r;
    this.#spots = { stick: stick!, load: load!, side: side!, upper: upper! };
  }

  hands(next: Hands): void { this.#hands = next; }

  async #touch(next: Map<number, Finger>): Promise<void> {
    const points = [...next.values()];
    const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', touchPoints: Finger[]) => this.#cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
    const lifted = [...this.#fingers.keys()].some(id => !next.has(id));
    const placed = points.some(p => !this.#fingers.has(p.id));
    if (lifted) await send('touchEnd', points.filter(p => this.#fingers.has(p.id)));
    if (placed) await send('touchStart', points);
    else if (points.some(p => { const q = this.#fingers.get(p.id); return q && (q.x !== p.x || q.y !== p.y); })) await send('touchMove', points);
    this.#fingers = next;
  }

  /** Ride on for `ticks` of game time. */
  async ride(ticks: number): Promise<Look> {
    let look!: Look;
    for (let done = 0; done < ticks; done += MOVE) {
      const { trick, ...hands } = this.#hands;
      const want = await this.page.evaluate(([aim, habit, trick]) => {
        const run = window.__ride.run!, h = window.__hands!;
        h.thumb.aim = aim;
        h.thumb.habit = habit;
        const c = h.thumb.step(run), b = run.bike;
        // One trick a jump, held a third of a second and let go in good time.
        const eta = b.grounded ? 0 : b.timeToLand ?? 9;
        if (b.grounded) h.tricked = 0;
        if (trick && !b.grounded && b.airTime > .25 && !h.tricked && eta > .8) { h.trick = trick; h.tricked = b.time; }
        if (h.trick && (b.grounded || b.time - h.tricked > .35)) h.trick = null;
        return { steer: h.trick === 'whip' ? 1 : c.steer ?? 0, load: c.pump, brake: c.brake && b.grounded, sprint: !!c.sprint && b.grounded, trick: h.trick, armed: b.time - h.tricked > .1, over: run.over };
      }, [hands.aim, hands.habit, trick ?? null] as const);
      const fingers = new Map<number, Finger>();
      const press = (on: boolean, name: 'load' | 'side' | 'upper') => { if (on) fingers.set(TOUCH[name], { ...this.#spots[name], id: TOUCH[name] }); };
      if (want.steer) {
        // Undo the stick's own curve (thumbs.ts), as a thumb learns to.
        const s = Math.abs(want.steer), travel = (-.65 + Math.sqrt(.65 ** 2 + 1.4 * s)) / .7;
        fingers.set(TOUCH.stick, { x: this.#spots.stick.x + Math.sign(want.steer) * (.12 + .53 * travel) * this.#radius, y: this.#spots.stick.y, id: TOUCH.stick });
      }
      press(want.load, 'load');
      press(want.brake || want.trick === 'table', 'side');
      // The button is Barspin until the stick is already over: push first, then tap.
      press(want.sprint || want.trick === 'whip' && want.armed || want.trick === 'barspin', 'upper');
      if (!want.over) await this.#touch(fingers);
      await runTicks(this.page, Math.min(MOVE, ticks - done), 4);
      look = await this.page.evaluate(() => {
        const r = window.__ride.run!, b = r.bike;
        return { t: b.time, x: b.x, over: r.over, dead: r.dead, crashes: r.crashes, air: b.airTime, speed: b.speed,
          label: r.course.stretches[0]!.sections.find(s => b.x < s.x1)?.label ?? '' };
      });
      if (look.over) break;
    }
    if (look.over) await this.#touch(new Map());
    return look;
  }

  screenshot(quality = 60): Promise<Buffer> {
    return this.page.screenshot({ type: 'jpeg', quality, scale: 'css' });
  }

  recording(): Promise<Recording | null> {
    return this.page.evaluate(() => window.__ride.recording());
  }
}
