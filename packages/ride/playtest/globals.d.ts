import type { PerspectiveCamera } from 'three';
import type { Outcome, Recording } from '../src/replay.ts';
import type { Run } from '../src/run.ts';

/** What the game page exposes for headless checks (`__ride` in main.ts) and what the playtest's clock adds (`__clock`). */
declare global {
  interface Window {
    __ride: {
      readonly scene3d: { readonly canvas: HTMLCanvasElement; readonly camera: PerspectiveCamera; readonly course: Run['course'] | null };
      readonly run: Run | null;
      readonly playback: { done: boolean; tick: number; outcome(): Outcome } | null;
      readonly ticks: number;
      readonly toasts: string[];
      recording(): Recording | null;
      play(rec: unknown, name?: string): void;
      ride(rec: unknown): void;
    };
    __clock: {
      sync(): void;
      run(n: number, perFrame?: number): void;
      idle(): void;
    };
  }
}
