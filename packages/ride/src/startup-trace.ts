import { rideQuality, type RideQuality } from './ride-quality.ts';

export type TrailClass = 'park' | 'classic' | 'repo' | 'custom' | 'room' | 'activity';
type Trigger = 'page' | 'course' | 'ride' | 'playback' | 'scene';
type Stage = 'app.init' | 'app.load.sync' | 'scene.init' | 'course.build' | 'run.create' | 'ride.start' |
  'ride.prepare' | 'scene.load' | 'scene.render' | 'raf.firstVisible' | 'raf.visibleGap' | 'browser.longTask';
type Size = [width: number, height: number];
type Sample = [atMs: number, durationMs: number];
interface Surface {
  quality: RideQuality;
  viewportCssPx: Size;
  devicePixelRatio: number;
  visible: boolean;
}
interface Series { count: number; peak: Sample; first: Sample[] }
interface TraceWindow {
  trigger: Trigger;
  startMs: number;
  trailClass?: TrailClass;
  surface: Surface;
  firstRender?: Surface & { webglBufferPx: Size; hudBufferPx: Size };
  stages: Partial<Record<Stage, Series>>;
}
interface Mark { window: TraceWindow; at: number }
const WINDOW_MS = 5000;
const MAX_WINDOWS = 4;
const MAX_SAMPLES = 180;
const MAX_CONTEXT_EVENTS = 24;
const round = (n: number) => Math.round(n * 10) / 10;
const surface = (): Surface => ({
  quality: rideQuality(), viewportCssPx: [innerWidth, innerHeight], devicePixelRatio, visible: document.visibilityState === 'visible',
});

function engine(ua: string): 'Blink' | 'WebKit' | 'Gecko' | 'unknown' {
  if (/\b(?:iPhone|iPad|iPod)\b/.test(ua) && /AppleWebKit\//.test(ua)) return 'WebKit';
  if (/\bGecko\//.test(ua)) return 'Gecko';
  if (/\b(?:Chrome|Chromium)\//.test(ua)) return 'Blink';
  return /AppleWebKit\//.test(ua) ? 'WebKit' : 'unknown';
}

/** Keep the page window, first ride, and recent entries. No persistent storage. */
export class StartupTrace {
  readonly #origin = performance.now();
  readonly #windows: TraceWindow[] = [];
  readonly #contextEvents: { event: 'lost' | 'restored'; atMs: number }[] = [];
  readonly #engine = engine(navigator.userAgent);
  readonly #build: string;
  #current!: TraceWindow;
  #firstRide?: TraceWindow;
  #sameTurn = false;
  #visibleSince = document.visibilityState === 'visible' ? this.#origin : undefined;
  #rafFrom: number | undefined;
  #previousRaf: number | undefined;
  #observeRaf = true;
  #observer?: PerformanceObserver;
  #gl?: HTMLCanvasElement;
  #hud?: HTMLCanvasElement;

  constructor(build: string) {
    this.#build = build;
    this.begin('page');
    document.addEventListener('visibilitychange', () => {
      this.#visibleSince = document.visibilityState === 'visible' ? performance.now() : undefined;
      this.#rafFrom = this.#previousRaf = undefined;
    });
    if (globalThis.PerformanceObserver?.supportedEntryTypes?.includes('longtask')) {
      const observer = new PerformanceObserver(list => this.#longTasks(list.getEntries()));
      observer.observe({ type: 'longtask' });
      this.#observer = observer;
    }
    this.#mountButton(document.body);
  }

  begin(trigger: Trigger, trailClass?: TrailClass): void {
    // A single gesture can build a course, make a ready run, then drop it. Keep that work together.
    if (this.#sameTurn) {
      if (trailClass !== undefined) this.#current.trailClass = trailClass;
      if (trigger === 'ride') {
        if (this.#current.trigger === 'course') this.#current.trigger = 'ride';
        this.#firstRide ??= this.#current;
      }
      return;
    }
    this.#sameTurn = true;
    queueMicrotask(() => { this.#sameTurn = false; });
    const at = performance.now();
    const window = this.#current = { trigger, startMs: at - this.#origin, trailClass, surface: surface(), stages: {} };
    if (this.#windows.length === MAX_WINDOWS) this.#windows.splice(this.#windows[1] === this.#firstRide ? 2 : 1, 1);
    this.#windows.push(window);
    if (trigger === 'ride') this.#firstRide ??= window;
    this.#observeRaf = true;
    this.#previousRaf = undefined;
    this.#rafFrom = this.#visibleSince === undefined ? undefined : at;
  }

  ensureSceneWindow(trailClass: TrailClass): void {
    if (this.#observeRaf && performance.now() <= this.#origin + this.#current.startMs + WINDOW_MS) {
      this.#current.trailClass ??= trailClass;
    } else this.begin('scene', trailClass);
  }

  mark(): Mark | undefined {
    if (!this.#observeRaf) return;
    const at = performance.now();
    if (at <= this.#origin + this.#current.startMs + WINDOW_MS) return { window: this.#current, at };
  }

  stage(name: Stage, mark?: Mark): void {
    if (!mark) return;
    this.#sample(mark.window, name, mark.at, performance.now() - mark.at);
    if (name === 'scene.render' && !mark.window.firstRender && this.#gl && this.#hud) {
      mark.window.firstRender = { ...surface(), webglBufferPx: [this.#gl.width, this.#gl.height], hudBufferPx: [this.#hud.width, this.#hud.height] };
    }
  }

  frame(): void {
    if (!this.#observeRaf || this.#visibleSince === undefined || document.visibilityState !== 'visible') return;
    const at = performance.now();
    const current = this.#current;
    const end = this.#origin + current.startMs + WINDOW_MS;
    const previous = this.#previousRaf;
    const first = this.#rafFrom;
    // Keep a gap that started in the window even if the stalled frame arrives after it ended.
    if (previous !== undefined && previous <= end) this.#sample(current, 'raf.visibleGap', previous, at - previous);
    else if (first !== undefined) this.#sample(current, 'raf.firstVisible', first, at - first);
    this.#rafFrom = undefined;
    this.#previousRaf = at;
    if (at >= end) this.#observeRaf = false;
  }

  surfaces(gl: HTMLCanvasElement, hud: HTMLCanvasElement): void {
    this.#gl = gl;
    this.#hud = hud;
    const contextEvent = (event: 'lost' | 'restored') => {
      if (this.#contextEvents.length === MAX_CONTEXT_EVENTS) this.#contextEvents.shift();
      this.#contextEvents.push({ event, atMs: round(performance.now() - this.#origin) });
    };
    gl.addEventListener('webglcontextlost', () => contextEvent('lost'));
    gl.addEventListener('webglcontextrestored', () => contextEvent('restored'));
  }

  mountMenus(): void {
    for (const header of document.querySelectorAll<HTMLElement>('.desk > header, .lodge > header')) this.#mountButton(header);
  }

  #sample(window: TraceWindow, stage: Stage, at: number, duration: number): void {
    let series = window.stages[stage];
    const elapsed = round(duration);
    if (series && series.first.length === MAX_SAMPLES && elapsed <= series.peak[1]) {
      series.count++;
      return;
    }
    const sample: Sample = [round(at - this.#origin - window.startMs), elapsed];
    series ??= window.stages[stage] = { count: 0, peak: sample, first: [] };
    series.count++;
    if (elapsed > series.peak[1]) series.peak = sample;
    if (series.first.length < MAX_SAMPLES) series.first.push(sample);
  }

  #longTasks(entries: PerformanceEntry[]): void {
    if (this.#visibleSince === undefined || document.visibilityState !== 'visible') return;
    for (const { startTime, duration } of entries) {
      if (startTime < this.#visibleSince) continue;
      // A task can enter a ride after it begins; its offset can therefore be negative.
      const window = this.#windows.findLast(w => {
        const windowStart = this.#origin + w.startMs;
        return startTime <= windowStart + WINDOW_MS && startTime + duration > windowStart;
      });
      if (window) this.#sample(window, 'browser.longTask', startTime, duration);
    }
  }

  #mountButton(parent: HTMLElement): void {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.startupTrace = '';
    button.textContent = 'Download startup trace';
    button.title = 'Save startup diagnostics locally (JSON). Nothing is uploaded.';
    button.style.cssText = 'background:#15363b;color:#fffbed;border:1px solid #fffbed99;border-radius:5px;padding:4px 7px;min-height:0;font:600 11px/1.2 system-ui;cursor:pointer;touch-action:manipulation;white-space:nowrap';
    if (parent === document.body) {
      const style = document.createElement('style');
      style.textContent = `
        body > [data-startup-trace] { position: fixed; z-index: 4; left: 50%; translate: -50%; top: max(4px, env(safe-area-inset-top)); }
        body:has(.lodge[open], .desk[open], .lift-plaza-rideout, .range-ui, .summit-fork) > [data-startup-trace] { display: none; }
        body:has(#tune) > [data-startup-trace] { top: auto; bottom: 4px; }
        .desk > header:has(> [data-startup-trace]) { gap: 4px; flex-wrap: wrap; }
        .lodge > header > [data-startup-trace] { margin-inline: 4px; }
        @media (max-width: 520px) {
          .lodge > header:has(> [data-startup-trace]) { display: grid; grid-template-columns: minmax(0,1fr) auto; align-content: center; }
          .lodge > header > [data-startup-trace] { grid-row: 2; grid-column: 1 / -1; justify-self: center; }
          .lodge[data-page=mountain]:has(> header > [data-startup-trace]) { grid-template-rows: minmax(72px, auto) max-content; }
        }`;
      document.head.append(style);
    }
    button.addEventListener('keydown', event => {
      if (event.code === 'Space' || event.code === 'Enter' || event.code === 'NumpadEnter') event.stopPropagation();
    });
    button.onclick = event => {
      event.stopPropagation();
      if (this.#observer) this.#longTasks(this.#observer.takeRecords());
      const report = {
        version: 1, build: this.#build, engine: this.#engine, windowMs: WINDOW_MS, nativeLongTask: !!this.#observer,
        timing: 'Synchronous main-thread wall time (not GPU timing). Stages can overlap. RAF samples measure visible callback intervals. Each sample is [window offset ms, duration ms]; window starts are relative to app initialization.',
        windows: this.#windows.map(w => ({ ...w, startMs: round(w.startMs) })), webglContextEvents: this.#contextEvents,
      };
      const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'ride-startup-trace.json';
      parent.append(link);
      link.click();
      link.remove();
      if (event.detail) button.blur();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    };
    parent.insertBefore(button, parent.querySelector(':scope > nav, :scope > [data-board]'));
  }
}
