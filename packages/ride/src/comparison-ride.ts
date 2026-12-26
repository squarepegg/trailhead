import type { StorageLike } from '@viz/core';
import type { Activity } from './activity.ts';
import { rememberBridgeExit, type BridgeLine } from './bridge-memory.ts';
import { trailVersion } from './living-track.ts';
import type { Run } from './run.ts';
import type { TrailComparison } from './trail-comparison.ts';
import './comparison-ride.css';

export type ComparisonSide = 'current' | 'previous';
export type { BridgeLine } from './bridge-memory.ts';
export const BRIDGE_LINES: Record<BridgeLine, string> = { dirt: 'Dirt roll', timber: 'Broken timber' };
export interface ComparisonSession {
  offer: TrailComparison;
  tried: Set<ComparisonSide>;
  exits: Partial<Record<BridgeLine, number>>;
  backToBoard: () => void;
  backLabel?: string;
}
export interface ComparisonAttempt {
  session: ComparisonSession;
  side: ComparisonSide;
  goal?: BridgeLine;
}

// Wayfinding and the active comparison live in this visit, not in the survey or the recording.
export const comparisonAttempts = new WeakMap<Activity, ComparisonAttempt>();

/** Finish only a clean, classified pass. Both lines share the same section exit. */
function bridgeExit(run: Run): { line: BridgeLine; kph: number } | undefined {
  const choice = run.course.trail?.choice;
  const rush = run.rush;
  if (!choice || !rush || !run.over || run.dead || run.crashes || rush.failedLine || rush.activeLine) return;
  return { line: rush.completedLine === choice.line.name ? 'timber' : 'dirt', kph: Math.round(run.bike.speed * 3.6) };
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, text: string, css?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.textContent = text;
  if (css) node.className = css;
  return node;
}

export function comparisonReceipt(run: Run, attempt: ComparisonAttempt,
    retry: (side: ComparisonSide, goal?: BridgeLine) => void, store?: StorageLike): HTMLElement {
  const { session, side } = attempt;
  const { offer, exits, tried } = session;
  const root = element('section', '', 'comparison-receipt');
  const actions = element('div', '', 'comparison-actions');
  function action(label: string, go: () => void) {
    const button = element('button', label, actions.childElementCount ? undefined : 'primary');
    button.type = 'button';
    // A thumb released after the finish may click at the old steering position.
    let pressed = false;
    button.onpointerdown = () => { pressed = true; };
    button.onpointercancel = () => { pressed = false; };
    button.onclick = event => {
      const activate = !event.detail || pressed;
      pressed = false;
      if (activate) go();
    };
    actions.append(button);
  }
  root.append(element('small', 'Unranked section', 'comparison-kicker'));
  if (offer.kind === 'bridge') {
    root.append(element('h2', 'Same bridge, two lines'));
    const exit = bridgeExit(run);
    if (exit) {
      exits[exit.line] = exit.kph;
      if (store) rememberBridgeExit(store, trailVersion(offer.current.survey.trail), exit.line, exit.kph);
    }
    const speeds = element('dl', '', 'comparison-speeds');
    for (const line of ['dirt', 'timber'] as const) {
      const speed = exits[line];
      speeds.append(element('dt', BRIDGE_LINES[line]), element('dd', speed === undefined ? 'No clean exit yet' : `${speed} km/h`));
    }
    root.append(speeds);
    const { dirt, timber } = exits;
    const gap = dirt !== undefined && timber !== undefined ? timber - dirt : undefined;
    const summary = !exit ? 'No clean exit this run. Retry to add a reading.' : gap === undefined
      ? `${BRIDGE_LINES[exit.line]} recorded. Try the other line from the same start.`
      : gap === 0 ? 'Same speed at the exit on your two runs.'
      : `${BRIDGE_LINES[gap > 0 ? 'timber' : 'dirt']} carried ${Math.abs(gap)} km/h more on your runs.`;
    root.append(element('p', summary));
    const last = exit?.line;
    if (last && (dirt === undefined || timber === undefined)) {
      const other = last === 'dirt' ? 'timber' : 'dirt';
      action(`Try ${BRIDGE_LINES[other]}`, () => retry('current', other));
    }
    action('Retry the bridge', () => retry('current', attempt.goal));
  } else {
    const finished = run.over && !run.dead;
    if (finished) tried.add(side);
    const landmark = side === 'previous' && offer.previous ? offer.previous.landmark : offer.current.landmark;
    root.append(element('h2', 'Ride what changed'), element('strong', `${side === 'previous' ? 'Old edition' : 'Current edition'} · ${landmark.name}`));
    root.append(element('p', offer.detail));
    root.append(element('p', !finished ? 'Section not finished.' : tried.size === 2
      ? 'Both sections ridden. Which approach would you take again?'
      : 'Section complete. No lap time or ghost was saved.'));
    if (side === 'current' && offer.previous) action('Ride the old section', () => retry('previous'));
    action('Try this section', () => retry('current'));
    if (side === 'previous') action('Ride the old section', () => retry('previous'));
  }
  action(session.backLabel ?? 'Back to the Village board', session.backToBoard);
  root.append(actions);
  return root;
}
