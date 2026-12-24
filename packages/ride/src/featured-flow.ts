import { raceClock } from './mountain.ts';
import './featured-flow.css';

export const FEATURED = ['event-flow', 'trailhead', 'a-line-rush'] as const;
export type FeaturedId = typeof FEATURED[number];
export type FeaturedRepo = Exclude<FeaturedId, 'a-line-rush'>;

export function featuredTitle(id: FeaturedId): string {
  return id === 'a-line-rush' ? 'A-Line' : id;
}

export type FeaturedAction = readonly [label: string, activate: () => void];

interface Card {
  id: FeaturedId;
  heading: string;
  state: string;
  /** A lap time (finish) or the best time on the selected setup/edition (drop). */
  time?: number;
  timeLabel?: string;
  detail: readonly string[];
  /** Status of a repo survey, independent of what changed on the trail. */
  notice?: string;
}

function node<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  el.textContent = text ?? '';
  return el;
}

/** Updates the snapshot copy without replacing the focused Drop in button. */
export function featuredCard(initial: Card, actions: readonly FeaturedAction[], more: readonly FeaturedAction[] = [],
    moreLabel = 'Film, analysis & more', report?: { action: FeaturedAction; prominent?: boolean }) {
  const root = node('section', 'receipt featured-card');
  const top = node('div', 'featured-ticket');
  const heading = node('small', 'featured-kicker');
  const title = node('h2', '', featuredTitle(initial.id));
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
  for (const [i, [label, activate]] of actions.entries()) {
    const button = node('button', i === 0 ? 'primary' : '', label);
    button.onclick = activate;
    row.append(button);
  }
  const back = report && node('button', 'featured-report', report.action[0]);
  if (back && report) back.onclick = report.action[1];
  if (back && report?.prominent) {
    root.append(top, back, row, detail, notice);
  } else {
    if (back) row.append(back);
    root.append(top, detail, notice, row);
  }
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
