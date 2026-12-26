import { liftMap, LIFT_LANDMARKS, LIFT_TRAIL_NAMES, type LiftPlace } from '@viz/core';
import { raceClock } from './mountain.ts';
import './featured-flow.css';

export const FEATURED = ['event-flow', 'trailhead', 'a-line-rush', 'streaming-ops'] as const;
export type FeaturedId = typeof FEATURED[number];
export type FeaturedRepo = Exclude<FeaturedId, 'a-line-rush'>;
export type FeaturedReceiptId = FeaturedId | 'meadow-run';

export function featuredTitle(id: FeaturedReceiptId): string {
  if (id === 'meadow-run') return 'Meadow Run';
  return id === 'event-flow' || id === 'streaming-ops' ? id : LIFT_TRAIL_NAMES[id];
}

export type FeaturedAction = readonly [label: string, activate: (event: MouseEvent) => void, retry?: boolean];

type Card = ({ id: FeaturedReceiptId; title?: string } | { id?: never; title: string }) & {
  heading: string;
  state: string;
  place?: LiftPlace;
  /** A lap time (finish) or the best time on the selected setup/edition (drop). */
  time?: number;
  timeLabel?: string;
  detail: readonly string[];
  waypoint?: string;
  summitExits?: boolean;
  /** Status of a repo survey, independent of what changed on the trail. */
  notice?: string;
};

function node<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  el.textContent = text ?? '';
  return el;
}

/** Updates the snapshot copy without replacing the focused Drop in button. */
export function featuredCard(initial: Card, actions: readonly FeaturedAction[], more: readonly FeaturedAction[] = [],
    moreLabel = 'Film, analysis & more', report?: { action: FeaturedAction; prominent?: boolean }) {
  const root = node('section', initial.place === 'summit' ? 'receipt featured-card featured-summit' : 'receipt featured-card');
  const top = node('div', 'featured-ticket');
  const heading = node('small', 'featured-kicker');
  const title = node('h2', '', initial.id === undefined ? initial.title : initial.title ?? featuredTitle(initial.id));
  const state = node('span', 'featured-state');
  const clock = node('div', 'featured-clock');
  const clockLabel = node('small', '');
  const clockValue = node('time', '');
  clock.append(clockValue, clockLabel);
  const result = node('div', 'featured-status');
  result.append(state, clock);
  top.append(heading, title, result);
  const detail = node('div', 'featured-detail');
  detail.setAttribute('aria-live', 'polite');
  const notice = node('small', 'featured-source');
  notice.setAttribute('role', 'status');
  const row = node('div', 'featured-actions');
  for (const [i, [label, activate, retry]] of actions.entries()) {
    const button = node('button', i === 0 ? 'primary' : '', label);
    if (retry) button.dataset.retry = '';
    button.onclick = activate;
    row.append(button);
  }
  const back = report && node('button', 'featured-report', report.action[0]);
  root.append(top);
  if (initial.waypoint) root.append(node('p', 'featured-waypoint', initial.waypoint));
  if (initial.summitExits) {
    const exits = node('div', 'featured-exits');
    exits.append(
      node('span', '', `← ${LIFT_TRAIL_NAMES.trailhead} · ${LIFT_LANDMARKS.trailhead.name}`),
      node('span', '', `${LIFT_TRAIL_NAMES['a-line-rush']} · ${LIFT_LANDMARKS['a-line-rush'].name} →`));
    root.append(exits);
  }
  if (back && report) {
    back.onclick = report.action[1];
    (report.prominent ? root : row).append(back);
  }
  const { id, place } = initial;
  if (place || id === 'streaming-ops' || id === 'event-flow') {
    const loop = node('div', 'featured-loop');
    loop.innerHTML = liftMap(place, id);
    root.append(row, loop);
    if (place === 'summit') root.append(notice);
    root.append(detail);
    if (place !== 'summit') root.append(notice);
  } else if (report?.prominent || initial.waypoint) root.append(row, detail, notice);
  else root.append(detail, notice, row);
  if (more.length) {
    const extras = node('details', 'featured-more');
    extras.append(node('summary', '', moreLabel));
    const tools = node('div', 'featured-tools');
    for (const [label, activate] of more) {
      const button = node('button', '', label);
      button.onclick = activate;
      tools.append(button);
    }
    extras.append(tools);
    root.append(extras);
  }
  const update = ({ heading: label, state: status, time, timeLabel, detail: lines, notice: message }: Card) => {
    heading.textContent = label;
    state.textContent = status;
    clock.hidden = time === undefined;
    clockValue.textContent = time === undefined ? '' : raceClock(time);
    clockLabel.textContent = timeLabel ?? '';
    detail.replaceChildren(...lines.filter(Boolean).map(line => node('p', '', line)));
    notice.textContent = message ?? '';
    notice.hidden = !message;
  };
  update(initial);
  return { root, update };
}
