import { Vector2, type WebGLRenderer } from 'three';
import type { Quality } from './quality.ts';

export interface Summary {
  mean: number;
  /** The 99th-percentile sample: the hitch a player notices. */
  p99: number;
}

export function summarize(samples: readonly number[]): Summary {
  if (samples.length === 0) return { mean: 0, p99: 0 };
  const sorted = [...samples].sort((a, b) => a - b);
  const mean = samples.reduce((a, b) => a + b, 0) / samples.length;
  return { mean, p99: sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.99))]! };
}

/** Fixed-size window over the latest samples. */
function push(window: number[], value: number, size: number): void {
  window.push(value);
  if (window.length > size) window.shift();
}

const WINDOW = 120;
const MAX_PENDING = 8;

/** The parts of EXT_disjoint_timer_query_webgl2 used here; lib.dom has no type for it. */
interface TimerExtension {
  readonly TIME_ELAPSED_EXT: number;
  readonly GPU_DISJOINT_EXT: number;
}

/**
 * `?perf`: frame interval, CPU time of the JS frame, GPU time of the scene render (EXT_disjoint_timer_query_webgl2,
 * where the browser offers it) and `renderer.info`, averaged over the last 120 frames.
 */
export class Perf {
  readonly #renderer: WebGLRenderer;
  readonly #el = document.createElement('pre');
  readonly #gl: WebGL2RenderingContext;
  readonly #timer: TimerExtension | null;
  readonly #pending: WebGLQuery[] = [];
  readonly #interval: number[] = [];
  readonly #cpu: number[] = [];
  readonly #gpu: number[] = [];
  readonly #head: string;
  #last = 0;
  #started = 0;
  #shown = 0;

  constructor(renderer: WebGLRenderer, quality: Quality) {
    this.#renderer = renderer;
    // The composer renders several passes a frame; count them all.
    renderer.info.autoReset = false;
    this.#gl = renderer.getContext() as WebGL2RenderingContext;
    this.#timer = this.#gl.getExtension('EXT_disjoint_timer_query_webgl2') as TimerExtension | null;
    const debug = this.#gl.getExtension('WEBGL_debug_renderer_info');
    const gpu = debug ? String(this.#gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)) : 'unknown GPU';
    this.#head = `${gpu}\nq ${quality.tier}${quality.bench === null ? ' (forced)' : ` (auto, bench ${quality.bench.toFixed(2)} ms/layer)`}`;
    this.#el.id = 'perf';
    document.body.append(this.#el);
  }

  /** Start of a JS frame. */
  begin(): void {
    const now = performance.now();
    if (this.#last) push(this.#interval, now - this.#last, WINDOW);
    this.#last = this.#started = now;
  }

  /** End of a JS frame: refreshes the readout twice a second. */
  end(): void {
    const now = performance.now();
    push(this.#cpu, now - this.#started, WINDOW);
    this.#poll();
    if (now - this.#shown < 500) return;
    this.#shown = now;
    const frame = summarize(this.#interval);
    const cpu = summarize(this.#cpu);
    const gpu = summarize(this.#gpu);
    const { render } = this.#renderer.info;
    const size = this.#renderer.getDrawingBufferSize(new Vector2());
    this.#el.textContent = [
      this.#head,
      `${size.x}x${size.y} dpr ${this.#renderer.getPixelRatio()}`,
      `${frame.mean ? (1000 / frame.mean).toFixed(1) : '-'} fps  ${frame.mean.toFixed(1)} ms  p99 ${frame.p99.toFixed(1)}`,
      `cpu ${cpu.mean.toFixed(1)} ms  gpu ${this.#timer ? `${gpu.mean.toFixed(1)} ms  p99 ${gpu.p99.toFixed(1)}` : 'n/a'}`,
      `${render.calls} calls  ${(render.triangles / 1000).toFixed(0)}k tris`,
      `${this.#renderer.info.memory.geometries} geo  ${this.#renderer.info.memory.textures} tex`,
    ].join('\n');
  }

  /** Run the scene render between a GPU timer query and a fresh `renderer.info`. */
  gpu(render: () => void): void {
    this.#renderer.info.reset();
    if (!this.#timer) return render();
    const query = this.#gl.createQuery();
    this.#gl.beginQuery(this.#timer.TIME_ELAPSED_EXT, query);
    render();
    this.#gl.endQuery(this.#timer.TIME_ELAPSED_EXT);
    this.#pending.push(query);
    if (this.#pending.length > MAX_PENDING) this.#gl.deleteQuery(this.#pending.shift()!);
  }

  #poll(): void {
    const gl = this.#gl;
    while (this.#pending.length > 0) {
      const query = this.#pending[0]!;
      if (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) return;
      this.#pending.shift();
      // A disjoint timer (clock change, power event) invalidates the result.
      if (!gl.getParameter(this.#timer!.GPU_DISJOINT_EXT)) push(this.#gpu, gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6, WINDOW);
      gl.deleteQuery(query);
    }
  }
}
