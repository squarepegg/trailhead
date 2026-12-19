import { conditionText, prCount, type Condition, type ProjectView } from '@viz/core';

/** How a trail condition (docs/TRAIL-CONDITIONS.md) shows on a rider. Pure, so it is tested without WebGL. */
export interface Decoration {
  /** The label's second glyph, after the stage's; '' when open. */
  glyph: string;
  /** Panel row name. */
  label: string;
  /** Off the bike, walking it down: the trail is closed. */
  walk: boolean;
  /** Never sent down the jump line. */
  flowOnly: boolean;
}

const DECORATION: Record<Condition, Decoration> = {
  closed: { glyph: '⛔', label: 'closed', walk: true, flowOnly: true },
  race: { glyph: '🏁', label: 'race day', walk: false, flowOnly: false },
  building: { glyph: '🚧', label: 'under construction', walk: false, flowOnly: false },
  overgrown: { glyph: '🌿', label: 'overgrown', walk: false, flowOnly: false },
  open: { glyph: '', label: 'open', walk: false, flowOnly: false },
};

/** The conditions the panel counts, most urgent first. Open isn't counted: it is everything else. */
export const SHOWN: readonly Exclude<Condition, 'open'>[] = ['closed', 'race', 'building', 'overgrown'];

export function decorationOf(condition: Condition | undefined): Decoration {
  return DECORATION[condition ?? 'open'];
}

/** The label's condition glyph with its detail: "🚧 3 PRs", "⛔", "🏁 v1.2.0". '' when open. */
export function conditionBadge(v: Pick<ProjectView, 'condition' | 'health'>): string {
  const d = decorationOf(v.condition);
  if (!d.glyph) return '';
  if (v.condition === 'building' && v.health?.openPrs) return `${d.glyph} ${prCount(v.health.openPrs)}`;
  if (v.condition === 'race' && v.health?.release) return `${d.glyph} ${v.health.release.tag}`;
  return d.glyph;
}

/** The tooltip line for a condition, or '' when open. */
export function conditionLine(v: Pick<ProjectView, 'condition' | 'health'>): string {
  return conditionText(v.condition, v.health);
}

/** How many riders are in each shown condition. */
export function conditionCounts(views: Iterable<Pick<ProjectView, 'condition'>>): Record<Exclude<Condition, 'open'>, number> {
  const counts = { closed: 0, race: 0, building: 0, overgrown: 0 };
  for (const v of views) if (v.condition && v.condition !== 'open') counts[v.condition]++;
  return counts;
}
