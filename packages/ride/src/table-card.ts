import type { TableGoal, tableReading } from './table-practice.ts';
import { touchWords } from './thumbs.ts';
import './comparison-ride.css';
import './table-card.css';

type Reading = NonNullable<ReturnType<typeof tableReading>>;
type Result = { goal: TableGoal; reading?: Reading; previous?: Reading; failure?: string };
const TITLE: Record<TableGoal, string> = { low: 'Stay low', air: 'Pop for air' };

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string) {
  const node = document.createElement(tag);
  node.textContent = text ?? '';
  return node;
}

export function tableCard(ride: (goal: TableGoal) => void, back: (event: MouseEvent) => void, result?: Result): HTMLElement {
  const root = el('section');
  root.className = 'comparison-receipt table-card';
  const kicker = el('small', result ? 'Unranked section' : 'Same move, bigger jump · Unranked');
  kicker.className = 'comparison-kicker';
  root.append(kicker, el('h2', 'Upper table'));
  const actions = el('div');
  actions.className = 'comparison-actions';
  function action(label: string, go: (event: MouseEvent) => void, retry = false) {
    const button = el('button', label);
    button.type = 'button';
    if (!actions.childElementCount) button.className = 'primary';
    if (retry) button.dataset.retry = '';
    // Don't let a thumb releasing on the old cockpit activate the new receipt.
    let pressed = false;
    button.onpointerdown = () => { pressed = true; };
    button.onpointercancel = () => { pressed = false; };
    button.onclick = event => {
      const activate = !result || !event.detail || pressed;
      pressed = false;
      if (activate) go(event);
    };
    actions.append(button);
  }
  if (!result) {
    root.append(el('p', touchWords('Hold Space like on Meadow Run. Stay low over the lip, or release up the face for air.')),
      el('p', 'Same start and exit. Landing assist is on; no lap time or medal.'));
    action(TITLE.low, () => ride('low'));
    action(TITLE.air, () => ride('air'));
  } else {
    const { goal, reading, previous, failure } = result;
    if (reading) {
      if (reading.approach) root.append(el('p', reading.approach));
      const metrics = el('dl');
      metrics.className = 'comparison-speeds table-metrics';
      for (const [name, value] of [['Exit speed', `${Math.round(reading.kph)} km/h`], ['Airtime', `${reading.airtime.toFixed(2)} s`], ['Landing', reading.landing]] as const) {
        metrics.append(el('dt', name), el('dd', value));
      }
      root.append(metrics);
      if (previous) root.append(el('p', `Previous pass: ${Math.round(previous.kph)} km/h · ${previous.airtime.toFixed(2)} s in the air.`));
    } else root.append(el('p', `${failure ?? 'Section not finished'}. No exit reading.`));
    const other = goal === 'low' ? 'air' : 'low';
    action(TITLE[other], () => ride(other));
    action('Retry this approach', () => ride(goal), true);
  }
  action('Back to Summit', back);
  root.append(actions);
  return root;
}
