import type { Desk } from './activity.ts';
import { BIKES } from './bikes.ts';
import { branches, loadJourney, nextGoal, paths, saveName, stage, type Branch, type Journey } from './journey-data.ts';
import { badge, KITS, type RiderId } from './rider-kit.ts';
import { readSetup } from './workshop.ts';

const motifs: Record<Branch, string> = {
  racer: 'M11 35V8M12 10Q18 6 24 10T37 10V24Q30 28 24 24T12 24M20 11V23M29 13V25M13 17Q18 13 24 17T36 17',
  freerider: 'M4 31L15 15L20 21L28 7L44 31ZM22 18L27 16L30 20L34 18M12 36H36',
  stylist: 'M24 5L29 17L42 18L32 27L35 40L24 33L13 40L16 27L6 18L19 17Z',
  builder: 'M11 32L29 14M24 9L34 19L39 14L29 4ZM9 26L17 34L12 40Q4 40 4 32Z',
};

function kitId(last: string): RiderId {
  try {
    const selected = globalThis.localStorage?.getItem('trailhead.ride2.rider');
    if (selected && Object.hasOwn(KITS, selected)) return selected as RiderId;
  } catch (e) {
    if (!(e instanceof DOMException)) throw e;
  }
  return Object.hasOwn(KITS, last) ? last as RiderId : 'local';
}

/** The clubhouse shows the same pennants as the journey, without the goal board. */
export function trophyCase(desk: Desk, journey?: Journey): HTMLElement {
  const data = journey ?? loadJourney();
  const id = kitId(data.kit);
  const bike = readSetup();
  const root = document.createElement('div');
  root.className = 'journey';
  root.innerHTML = `<div class="welcome">
    <canvas width="120" height="120" aria-hidden="true"></canvas>
    <small>${journey ? 'Rider journey' : 'Clubhouse'} / Local rider</small><h2 dir="auto"></h2>
    <p>${KITS[id].name} kit · ${bike ? BIKES[bike.bike].name : 'Stock loaner'}</p>
    <button class="primary" data-album>Ride photos</button><button data-more>${journey ? 'Bike shop' : 'Rider journey'}</button>
  </div>`;
  const name = root.querySelector('h2')!;
  name.textContent = data.name;
  const ctx = root.querySelector('canvas')!.getContext('2d');
  if (ctx) {
    ctx.translate(60, 60);
    ctx.scale(1.15, 1.15);
    badge(ctx, id);
  }
  root.querySelector<HTMLButtonElement>('[data-album]')!.onclick = () => desk.show('studio');
  root.querySelector<HTMLButtonElement>('[data-more]')!.onclick = () => desk.show(journey ? 'shop' : 'journey');
  if (journey) {
    const form = document.createElement('form');
    form.innerHTML = `<label>Rider name<input maxlength="24" autocomplete="off" required dir="auto"></label>
      <button>Save name</button><small role="status">Use a nickname. Saved in this browser.</small>`;
    const input = form.querySelector('input')!;
    input.value = data.name;
    form.onsubmit = e => {
      e.preventDefault();
      form.querySelector('small')!.textContent = saveName(input.value);
      name.textContent = loadJourney().name;
    };
    root.append(form);
  }
  const heading = document.createElement('h3');
  heading.textContent = 'Trophy shelf';
  const caption = document.createElement('p');
  caption.textContent = journey ? 'Pick any path. One great lap can earn all three stages. Your best stage stays on the shelf.' :
    data.awards.length ? 'Your highest stage on each path.' : 'Finish a park race or ride a marked route for your first pennant.';
  root.append(heading, caption);
  const rack = document.createElement('div');
  rack.className = 'pennants';
  for (const branch of branches) {
    const level = stage(data, branch);
    if (!journey && !level) continue;
    const path = paths[branch];
    const card = document.createElement('section');
    card.dataset.stage = String(level);
    card.innerHTML = `<div><svg aria-hidden="true" viewBox="0 0 48 61"><path d="M1 1H47V59L24 48L1 59Z"/><path d="${motifs[branch]}"/></svg>
      <small>${path.title} · ${level}/3</small><strong>${path.ranks[level - 1] ?? 'Open path'}</strong></div>`;
    if (journey) {
      const detail = document.createElement('p');
      const goal = nextGoal(data, branch);
      detail.textContent = goal ? `Next · ${goal}` : `Mastered · ${path.goals[2]}`;
      const button = document.createElement('button');
      button.textContent = path.action;
      button.onclick = () => desk.show(path.page);
      card.append(detail, button);
    }
    rack.append(card);
  }
  root.append(rack);
  return root;
}
