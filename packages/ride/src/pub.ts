import type { Desk } from './activity.ts';
import { loadJourney, rivalry, type Journey } from './journey-data.ts';
import { LOCAL_NAMES } from './locals.ts';
import { trailById } from './park.ts';
import { loadCareer, saveCareer } from './sponsors.ts';
import './pub.css';

type Local = keyof typeof LOCAL_NAMES;
/** `flow` is glasses per second once the tap is fully open, so every order has its own rhythm. */
export const ORDERS: readonly { who: Local; drink: string; color: string; flow: number; tip: string }[] = [
  { who: 'Racer', drink: 'Race Day 0.0%', color: '#f0c04c', flow: .45, tip: 'I’m racing tomorrow. Line up with us on any park trail.' },
  { who: 'Local', drink: 'Shortcut Pale', color: '#e39a35', flow: .5, tip: 'Follow the green jersey at a fork. I know the quick way.' },
  { who: 'Sender', drink: 'Big Table Lager', color: '#f5d466', flow: .64, tip: 'Pull it fast! Same way you should hit the tables.' },
  { who: 'Technician', drink: 'Wet Root Stout', color: '#3a2219', flow: .34, tip: 'Patience. Stout is like roots: stay light and don’t rush.' },
  { who: 'Stylist', drink: 'Barspin Ginger Beer', color: '#d98a4a', flow: .56, tip: 'It’s the pour that counts. Finish it with some style.' },
];
export const LINE = .88;
const BEST = 'pub:round';

/** Fill after holding the tap, from 0 to 1 at the brim. The tap takes a moment to open. */
export function poured(seconds: number, flow: number): number {
  return Math.min(1, flow * seconds * seconds / (seconds + .35));
}

/** Ten on the line, falling away on both sides. A spilled drink scores nothing. */
export function judge(level: number): { points: number; verdict: string } {
  if (level >= 1) return { points: 0, verdict: 'All over the bar!' };
  const off = level - LINE;
  const points = Math.max(0, Math.round(10 - Math.max(0, Math.abs(off) - .02) * 55));
  return { points, verdict: points === 10 ? 'Right on the line!' : off > 0 ? 'A bit full.' : points > 6 ? 'Just shy.' : 'Short measure!' };
}

/** What a local has to say about your last few races together. */
export function banter(data: Journey, who: Local): string | undefined {
  const { latest, comeback, wins, losses } = rivalry(data, who);
  if (!latest) return;
  const trail = trailById(latest.trail)!.name;
  const tally = `You ${wins}, me ${losses} lately.`;
  if (comeback) return `You got me back on ${trail}. Fair play. ${tally}`;
  return latest.won ? `You had me on ${trail}. I want a rematch. ${tally}` : `I had you on ${trail}. Better luck next time. ${tally}`;
}

export function pubPanel(desk: Desk): HTMLElement {
  const root = document.createElement('div');
  root.className = 'pub';
  root.innerHTML = `<div class="welcome"><small>Main Street / Open late</small><h2>Last Lap Pub</h2>
      <p>Five locals, five orders. Hold the tap and let go on the line.</p>
      <button data-telly></button><button data-street>Back to Main Street</button></div>
    <div class="pub-bar">
      <div class="pub-glass" aria-hidden="true"><i></i><b></b></div>
      <section><small class="pub-who"></small><h3></h3><p class="pub-talk"></p>
        <p class="pub-verdict" role="status"></p>
        <button class="primary pub-tap" aria-description="Hold to pour, let go on the line. Space or Enter also works."></button>
        <button class="primary" data-next hidden></button></section>
    </div>
    <ol class="pub-round"></ol><p class="pub-best"></p>`;
  const find = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const tap = find<HTMLButtonElement>('.pub-tap'), next = find<HTMLButtonElement>('[data-next]');
  const glass = find('.pub-glass'), beer = find('.pub-glass i'), verdict = find('.pub-verdict');
  const journey = loadJourney();

  const pb = desk.highlight?.(), tape = pb ?? desk.latest?.();
  const telly = find<HTMLButtonElement>('[data-telly]');
  const watch = desk.watch;
  if (tape && watch) {
    telly.textContent = `Telly · ${pb ? 'personal best' : 'last run'}`;
    telly.onclick = () => watch(tape, 'pub');
  } else {
    telly.textContent = 'Film room';
    telly.onclick = () => desk.show('studio');
  }
  find('[data-street]').onclick = () => desk.explore!('base');

  let turn = 0, total = 0, start: number | undefined;
  const chips = ORDERS.map(({ who }) => {
    const chip = document.createElement('li');
    chip.innerHTML = `<small>${LOCAL_NAMES[who]}</small><strong></strong>`;
    find('.pub-round').append(chip);
    return chip;
  });
  function showBest() {
    const best = loadCareer().best[BEST];
    find('.pub-best').textContent = best === undefined ? 'No house record yet.' : `House record · ${best} / ${ORDERS.length * 10}`;
  }
  function fill(level: number) { beer.style.height = `${level * 100}%`; }
  function order() {
    const { who, drink, color, tip } = ORDERS[turn]!;
    find('.pub-who').textContent = `${LOCAL_NAMES[who]} · order ${turn + 1} of ${ORDERS.length}`;
    find('h3').textContent = drink;
    find('.pub-talk').textContent = `“${banter(journey, who) ?? tip}”`;
    glass.style.setProperty('--drink', color);
    verdict.textContent = '';
    tap.textContent = 'Hold to pour';
    tap.hidden = false;
    next.hidden = true;
    chips.forEach((chip, i) => chip.classList.toggle('now', i === turn));
    fill(0);
  }
  function newRound() {
    turn = total = 0;
    for (const chip of chips) chip.querySelector('strong')!.textContent = '–';
    order();
  }
  const level = () => poured((performance.now() - start!) / 1000, ORDERS[turn]!.flow);
  function stop() {
    start = undefined;
    tap.classList.remove('held');
  }
  function serve() {
    if (start === undefined) return;
    const amount = level();
    stop();
    // A tap that barely wet the glass is a slip, not a serving.
    if (amount < .05) return fill(0);
    fill(amount);
    const { points, verdict: call } = judge(amount);
    total += points;
    chips[turn]!.querySelector('strong')!.textContent = String(points);
    turn++;
    let text = `${call} ${points} / 10.`;
    if (turn === ORDERS.length) {
      const career = loadCareer(), best = career.best[BEST];
      text += ` Round done: ${total} / ${ORDERS.length * 10}.`;
      if (total > (best ?? 0)) {
        career.best[BEST] = total;
        saveCareer(career);
        text += ' New house record!';
      }
      showBest();
    }
    verdict.textContent = text;
    next.textContent = turn < ORDERS.length ? `Next: ${LOCAL_NAMES[ORDERS[turn]!.who]}` : 'Another round';
    next.hidden = false;
    next.focus({ preventScroll: true });
    tap.hidden = true;
  }
  /** Losing the touch or the window is not letting go: give the same order another try. */
  function cancel() {
    if (start === undefined) return;
    stop();
    fill(0);
  }
  function flow() {
    if (start === undefined || !root.isConnected) return;
    const amount = level();
    if (amount >= 1) return serve();
    fill(amount);
    requestAnimationFrame(flow);
  }
  function pour() {
    if (start !== undefined || tap.hidden) return;
    start = performance.now();
    tap.classList.add('held');
    requestAnimationFrame(flow);
  }

  tap.onpointerdown = e => {
    if (e.button !== 0) return;
    e.preventDefault();
    tap.focus({ preventScroll: true });
    tap.setPointerCapture(e.pointerId);
    pour();
  };
  tap.onpointerup = serve;
  tap.onpointercancel = tap.onlostpointercapture = tap.onblur = cancel;
  tap.oncontextmenu = e => e.preventDefault();
  tap.onkeydown = e => {
    if (e.code !== 'Space' && e.code !== 'Enter') return;
    e.preventDefault();
    if (!e.repeat) pour();
  };
  tap.onkeyup = e => {
    if (e.code !== 'Space' && e.code !== 'Enter') return;
    e.preventDefault();
    serve();
  };
  next.onclick = () => {
    if (turn < ORDERS.length) order();
    else newRound();
    tap.focus({ preventScroll: true });
  };
  showBest();
  newRound();
  return root;
}
