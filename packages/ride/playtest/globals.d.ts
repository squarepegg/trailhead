import type { Outcome, Recording } from '../src/replay.ts';

/** What the game and sandbox pages expose for headless checks (`__ride` in main.ts, `__sandbox` in sandbox-main.ts) and what the playtest's clock adds (`__clock`). */
declare global {
  interface Window {
    __ride: {
      readonly run: { crashes: number; over: boolean } | null;
      readonly playback: { done: boolean; tick: number; outcome(): Outcome } | null;
      readonly ticks: number;
      readonly toasts: string[];
      recording(): Recording | null;
      play(rec: unknown, name?: string): void;
      ride(rec: unknown): void;
    };
    __sandbox: {
      readonly tel: { laps: { time: number; outcome: string; pumps: number }[]; cycles: unknown[] };
      readonly mode: string;
      readonly toasts: string[];
    };
    __clock: {
      sync(): void;
      run(n: number, perFrame?: number): void;
      idle(): void;
    };
  }
}
