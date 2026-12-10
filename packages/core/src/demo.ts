import { DAY_MS } from './trail.ts';
import { buildViews } from './view.ts';
import type { ProjectInput, ProjectView } from './types.ts';

const NAMES = [
  'laceup', 'trailhead', 'brain', 'otel-kotlin', 'recipe-bot', 'synth-lab', 'ledger', 'hexgrid', 'tiny-wiki', 'pocket-dj',
  'garden-log', 'raycaster', 'spacetime-play', 'cli-tools', 'dotfiles', 'game-jam-7', 'rss-eater', 'bike-gps', 'mailsort', 'kanban-ugh',
  'shader-toys', 'budget', 'flashcards', 'weather-wall', 'rust-kata',
];

/** Fake projects across every stage, so the scene works without the collector. */
export class Demo {
  #items: ProjectInput[];

  constructor(now = Date.now()) {
    const rand = mulberry(42);
    this.#items = NAMES.map((name, i) => {
      const firstSeen = now - (i < 4 ? 2 + rand() * 8 : 30 + rand() * 300) * DAY_MS;
      // Last activity spreads from "today" out past the pub threshold.
      const lastDays = i < 6 ? rand() * 1.5 : Math.pow(rand(), 1.6) * 90;
      const bursts = i < 6 ? 12 : 1 + Math.floor(rand() * 4);
      const activity = Array.from({ length: bursts }, (_, k) => ({
        ts: now - (lastDays + k * rand() * 2) * DAY_MS,
        weight: rand() < 0.3 ? 3 : 0.3 * 3,
      }));
      return { path: `/demo/${name}`, name, firstSeen, activity };
    });
  }

  snapshot(now = Date.now()): ProjectView[] {
    return buildViews(this.#items, now);
  }

  /** Someone commits to a long-forgotten project: it should ride back up. */
  poke(now = Date.now()): void {
    const sleepy = this.#items.filter((p) => now - Math.max(...p.activity.map((a) => a.ts), 0) > 20 * DAY_MS);
    const pick = sleepy[Math.floor(Math.random() * sleepy.length)];
    if (!pick) return;
    this.#items = this.#items.map((p) =>
      p === pick ? { ...p, activity: [...p.activity, ...Array.from({ length: 4 }, () => ({ ts: now, weight: 3 }))] } : p,
    );
  }
}

function mulberry(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
