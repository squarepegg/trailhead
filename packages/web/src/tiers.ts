export type Tier = 'low' | 'med' | 'high';

/** What a tier switches on. Everything expensive in the scene reads its size from here. */
export interface Settings {
  /** Cap on `devicePixelRatio`. */
  readonly dpr: number;
  /** MSAA samples of the scene render target. */
  readonly samples: number;
  /** Sun shadow map edge in texels; 0 turns shadows off. */
  readonly shadow: number;
  readonly trees: number;
  /** Grass, flower, bush and fern instances. */
  readonly cover: number;
  readonly bloom: boolean;
  readonly tilt: boolean;
  readonly grade: boolean;
  /** Noise octaves in the terrain shader (at least 1). */
  readonly octaves: number;
  /** How far the sun's elevation (sine of its angle) must move before the sky light is re-filtered. */
  readonly envStep: number;
  /** Fraction of triangles kept in trees, bushes, grass and flowers (1 keeps them all). */
  readonly detail: number;
  /** Low-lying mist over the valley. */
  readonly mist: boolean;
  /** Depth of field in the ride cam (an extra depth pass of the whole scene). */
  readonly dof: boolean;
}

/**
 * A tier's settings, and `cost`: GPU milliseconds a frame takes at 1920x1080 and DPR 1 per millisecond of `benchmark()`.
 * The costs come from `?perf` runs on an Apple M3 Max in headless Chromium (overview camera, frames between 11 and 27 ms
 * for `high`, about 8 for `med`, 3 for `low`, against a benchmark of 0.6 ms). Other GPUs are extrapolated, not measured.
 */
interface Tuning extends Settings {
  readonly cost: number;
}

export const TIERS: Record<Tier, Tuning> = {
  low: { dpr: 1, samples: 0, shadow: 1024, trees: 250, cover: 800, bloom: false, tilt: false, grade: false, octaves: 2, envStep: 0.06, detail: 0.3, mist: false, dof: false, cost: 5 },
  med: { dpr: 1.5, samples: 4, shadow: 2048, trees: 450, cover: 1700, bloom: false, tilt: true, grade: true, octaves: 3, envStep: 0.03, detail: 0.4, mist: true, dof: false, cost: 13 },
  high: { dpr: 2, samples: 4, shadow: 4096, trees: 620, cover: 2600, bloom: true, tilt: true, grade: true, octaves: 4, envStep: 0.015, detail: 0.55, mist: true, dof: true, cost: 25 },
};

/** A frame must fit in this many GPU milliseconds: 60 fps with headroom for the CPU and the compositor. */
export const BUDGET_MS = 12;

export function parseTier(value: string | null): Tier | null {
  return value === 'low' || value === 'med' || value === 'high' ? value : null;
}

/** The best tier whose projected frame cost fits the budget at this window size, from a `benchmark()` time. */
export function pickTier(benchMs: number, width: number, height: number, dpr: number): Tier {
  for (const tier of ['high', 'med'] as const) {
    const t = TIERS[tier];
    const pixels = (width * height * Math.min(dpr, t.dpr) ** 2) / (1920 * 1080);
    if (benchMs * t.cost * pixels <= BUDGET_MS) return tier;
  }
  return 'low';
}

/** A tier's settings with any of them overridden by name in the URL, e.g. `?q=med&trees=0&bloom=1`. Flags take `1` or `0`; `shadow=0` turns shadows off. */
export function settingsFor(tier: Tier, params: URLSearchParams): Settings {
  const t = TIERS[tier];
  const num = (key: string, fallback: number): number => (params.has(key) ? Number(params.get(key)) : fallback);
  const flag = (key: string, fallback: boolean): boolean => (params.has(key) ? params.get(key) === '1' : fallback);
  return {
    dpr: num('dpr', t.dpr),
    samples: num('samples', t.samples),
    shadow: num('shadow', t.shadow),
    trees: num('trees', t.trees),
    cover: num('cover', t.cover),
    bloom: flag('bloom', t.bloom),
    tilt: flag('tilt', t.tilt),
    grade: flag('grade', t.grade),
    octaves: num('octaves', t.octaves),
    envStep: num('envStep', t.envStep),
    detail: num('detail', t.detail),
    mist: flag('mist', t.mist),
    dof: flag('dof', t.dof),
  };
}
