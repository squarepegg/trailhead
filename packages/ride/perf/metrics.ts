/**
 * What the real-time soak measures, and the budget it must stay inside. Pure: the browser collects raw samples (perf/hook.ts), this turns
 * them into numbers and says which are over budget, so both are testable without a browser.
 */

/** What the page's hook collected over the measured window. */
export interface Raw {
  /** Gaps between animation frames, ms. */
  frames: number[];
  /** How long each of the game's animation-frame callbacks ran, ms: the CPU cost of a frame (the sim ticks, the 3D scene's draw calls, the overlay). A display caps the gaps at 16.7 ms however cheap the frame is, so this is the headroom. */
  work: number[];
  /** Main-thread tasks over 50 ms: [start, duration] in ms. */
  longTasks: [number, number][];
  /** Sim ticks gained per wall second, one entry per second the game was riding (120 is real time). */
  tickRates: number[];
  /** Page errors and console errors since the page loaded (the warm-up too: one there still fails the soak). */
  errors: number;
  /** Times the run ended and the driver restarted it. */
  restarts: number;
}

export interface Stats {
  seconds: number;
  frames: number;
  fps: number;
  p50: number;
  p95: number;
  p99: number;
  maxFrame: number;
  /** The game's own frame callback, ms: median, 95th percentile, longest. */
  workP50: number;
  workP95: number;
  workMax: number;
  /** Frames over 2 x the median gap, counted: a stutter. */
  stutters: number;
  longTasks: number;
  longTaskMax: number;
  /** Slowest and mean second of the sim, as a fraction of real time (1 = the game kept up). */
  simRateMin: number;
  simRateMean: number;
  /** JS heap after a forced GC at the end of the soak, minus the same at the start, MB. A leak grows with time. */
  heapGrowthMB: number;
  errors: number;
  restarts: number;
}

/** The sim's ticks per second at real time. */
export const TICKS_PER_SECOND = 120;

const r = (x: number, d = 1) => Math.round(x * 10 ** d) / 10 ** d;

/** Nearest-rank percentile of an ascending array. */
export function percentile(sorted: number[], q: number): number {
  if (!sorted.length) return NaN;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))]!;
}

export function summarize(raw: Raw, seconds: number, heapGrowthMB: number): Stats {
  const f = [...raw.frames].sort((a, b) => a - b);
  const p50 = percentile(f, 0.5);
  const w = [...raw.work].sort((a, b) => a - b);
  const rates = raw.tickRates.map((t) => t / TICKS_PER_SECOND);
  return {
    seconds: r(seconds),
    frames: f.length,
    fps: r(f.length / seconds),
    p50: r(p50),
    p95: r(percentile(f, 0.95)),
    p99: r(percentile(f, 0.99)),
    maxFrame: r(f[f.length - 1] ?? NaN),
    workP50: r(percentile(w, 0.5), 2),
    workP95: r(percentile(w, 0.95), 2),
    workMax: r(w[w.length - 1] ?? NaN, 2),
    stutters: f.filter((x) => x > 2 * p50 && x > 25).length,
    longTasks: raw.longTasks.length,
    longTaskMax: r(Math.max(0, ...raw.longTasks.map((t) => t[1])), 0),
    simRateMin: rates.length ? r(Math.min(...rates), 2) : NaN,
    simRateMean: rates.length ? r(rates.reduce((a, b) => a + b, 0) / rates.length, 2) : NaN,
    heapGrowthMB: r(heapGrowthMB),
    errors: raw.errors,
    restarts: raw.restarts,
  };
}

/**
 * The most a soak may cost. Generous on purpose: a software-rendered CI runner draws far slower than a GPU, so these catch a stall or a
 * leak, not a few percent. A budget checks only the limits it names: the `ci` budget leaves out the frame, long-task and sim-pace limits,
 * which on a runner measure its software GL, not the game (they are still measured and reported).
 */
export interface Budget {
  /** Frame gap at the 95th and 99th percentile, ms. */
  p95?: number;
  p99?: number;
  /** The game's frame callback at the 95th percentile, ms. */
  workP95?: number;
  /** The longest main-thread task, ms, and how many may exceed 50 ms. */
  longTaskMax?: number;
  longTasks?: number;
  /** The slowest second of the sim, as a fraction of real time. */
  simRateMin?: number;
  /** Heap growth over the soak after GC, MB. */
  heapGrowthMB?: number;
}

/** Each way `s` is over `b`; empty if it is inside. A limit `b` leaves out is not checked. Errors are never budgeted: any is a failure, and so is a soak that drew nothing or where the game's own frame callback never ran (the hook counts frames in its own loop). */
export function overBudget(s: Stats, b: Budget): string[] {
  const out: string[] = [];
  if (!(s.frames > 0)) out.push('no frames were drawn');
  if (!(s.workP95 >= 0)) out.push("the game's frame callback never ran");
  if (b.p95 !== undefined && !(s.p95 <= b.p95)) out.push(`p95 frame ${s.p95} ms over ${b.p95}`);
  if (b.p99 !== undefined && !(s.p99 <= b.p99)) out.push(`p99 frame ${s.p99} ms over ${b.p99}`);
  if (b.workP95 !== undefined && !(s.workP95 <= b.workP95)) out.push(`p95 frame work ${s.workP95} ms over ${b.workP95}`);
  if (b.longTaskMax !== undefined && !(s.longTaskMax <= b.longTaskMax)) out.push(`longest task ${s.longTaskMax} ms over ${b.longTaskMax}`);
  if (b.longTasks !== undefined && !(s.longTasks <= b.longTasks)) out.push(`${s.longTasks} long tasks over ${b.longTasks}`);
  if (b.simRateMin !== undefined && !(s.simRateMin >= b.simRateMin)) out.push(`the sim fell to ${s.simRateMin}x real time, under ${b.simRateMin}x`);
  if (b.heapGrowthMB !== undefined && !(s.heapGrowthMB <= b.heapGrowthMB)) out.push(`heap grew ${s.heapGrowthMB} MB over ${b.heapGrowthMB}`);
  if (s.errors > 0) out.push(`${s.errors} errors on the page`);
  return out;
}

export function markdown(rows: { trail: string; stats: Stats; over: string[] }[]): string {
  const lines = ['# Perf soak', '', '| trail | s | fps | p50 ms | p95 | p99 | max | work p50 / p95 / max ms | stutters | long tasks (max ms) | sim rate min / mean | heap +MB | errors | restarts | over budget |', '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|'];
  for (const { trail, stats: s, over } of rows) {
    lines.push(`| ${trail} | ${s.seconds} | ${s.fps} | ${s.p50} | ${s.p95} | ${s.p99} | ${s.maxFrame} | ${s.workP50} / ${s.workP95} / ${s.workMax} | ${s.stutters} | ${s.longTasks} (${s.longTaskMax}) | ${s.simRateMin} / ${s.simRateMean} | ${s.heapGrowthMB} | ${s.errors} | ${s.restarts} | ${over.length ? over.join('; ') : '-'} |`);
  }
  return `${lines.join('\n')}\n`;
}
