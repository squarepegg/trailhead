import { conditionOf } from './condition.ts';
import { lastTouched, placeAll, DEFAULTS } from './trail.ts';
import type { Config, ProjectInput, ProjectView } from './types.ts';

/** FNV-1a, so a path keeps its colour and parking slot across runs. */
export function hash32(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function buildViews(
  items: readonly ProjectInput[],
  now: number,
  cfg: Config = DEFAULTS,
): ProjectView[] {
  const placements = placeAll(items, now, cfg);
  return items.map((p, i) => {
    const events = p.activity.length;
    const view: ProjectView = {
      ...placements[i]!,
      path: p.path,
      name: p.name,
      url: p.url ?? '',
      firstSeen: p.firstSeen,
      lastTouched: lastTouched(p),
      hue: hash32(p.path) % 360,
      size: 0.8 + 0.5 * Math.min(1, Math.log10(1 + events) / 3),
      events,
      activity: p.activity,
    };
    if (p.health) {
      view.health = p.health;
      view.condition = conditionOf(p.health, now);
    }
    return view;
  });
}
