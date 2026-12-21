import type { Activity, Desk, Season } from './activity.ts';
import { trophyCase } from './journey-club.ts';
import { LOCAL_NAMES, localName } from './locals.ts';
import { SKY, type Condition, type RideOptions } from './mountain.ts';
import { DOWNHILL, trailById } from './park.ts';
import { CREW } from './rivals.ts';
import type { Run } from './run.ts';
import { loadCareer, saveCareer, type Career, type Sponsor } from './sponsors.ts';

export const seasons: Record<Season, { name: string; trail: string; condition: Condition; surface: string }> = {
  autumn: { name: 'Leaf Peepers', trail: 'b-line-rush', condition: 'golden', surface: 'Loose leaves on the shoulders. Hold the centre.' },
  winter: { name: 'Frost Line', trail: 'meadow-run', condition: 'overcast', surface: 'Ice cuts grip. Start braking before the turn.' },
  spring: { name: 'Mud March', trail: 'crank-it-up-rush', condition: 'rain', surface: 'Heavy mud builds deep ruts. Keep your speed.' },
};

const contracts: { id: Sponsor; gear: string; task: string; met: (run: Run) => boolean }[] = [
  { id: 'pine', gear: 'Root Claw tyres', task: 'Finish B-Line without a crash.', met: r => r.course.trail!.id === 'b-line-rush' && !r.crashes },
  { id: 'peak', gear: 'Launch Coil suspension', task: 'Land two high lines in one race.', met: r => r.rush!.skips >= 2 },
  { id: 'storm', gear: 'Surge brakes', task: 'Finish crash-free after rain.', met: r => r.condition === 'rain' && !r.crashes },
];

// Tiny, single-colour linocuts. The same print is a faint guide before collection.
const stamps = [
  { id: 'owl', name: 'Night owl', task: 'Find a secret on a night ride.', art: 'M15 19l10 4 7-3 7 3 10-4-2 18-15 12-15-12z M22 30a4 4 0 1 0 8 0a4 4 0 1 0-8 0 M34 30a4 4 0 1 0 8 0a4 4 0 1 0-8 0 M29 37l3 4 3-4',
    met: (r: Run) => r.condition === 'night' && r.rush!.secret },
  { id: 'wings', name: 'Air mail', task: 'Take three high lines without a crash.', art: 'M32 43L13 22l15 4 4 8 4-8 15-4z M17 31l10 4m20-4-10 4M28 19l4-4 4 4',
    met: (r: Run) => !r.crashes && r.rush!.skips >= 3 },
  { id: 'crown', name: 'Last life', task: 'Win against all five after two crashes.', art: 'M18 39l-3-15 10 6 7-13 7 13 10-6-3 15z M19 45h26 M30 32h4',
    met: (r: Run) => r.crashes === 2 && r.rank === 1 && r.rivals.length === CREW.length },
  { id: 'peak', name: 'No return', task: 'Survive a hardcore descent.', art: 'M10 42l14-19 5 7 8-14 17 26z M22 36l7-6 5 3 5-6 7 5 M20 47h24',
    met: (r: Run) => r.activity?.kind === 'hardcore' },
  { id: 'weather', name: 'All weather', task: 'Finish all three seasonal races.', art: 'M16 36a7 7 0 0 1 3-13 11 11 0 0 1 21 2 7 7 0 0 1 5 12H16 M24 42l-3 5m13-5-3 5m13-5-3 5',
    met: (_: Run, data: Career) => Object.keys(seasons).every(id => data.best[id]) },
  { id: 'cup', name: 'Mountain gold', task: 'Earn a gold aggregate in a weekly championship.', art: 'M23 16h18v10q0 12-9 12t-9-12z M23 21H15q0 12 11 12m15-12h8q0 12-11 12 M32 38v8m-9 1h18',
    met: (_: Run, _data: Career, gold: boolean) => gold },
];

const weekMs = 7 * 86400000;
const monday = Date.UTC(1970, 0, 5);
// Gold par in seconds. Pick one distinct trail from each difficulty band.
const bands = [
  [['meadow-run', 29], ['crank-it-up-rush', 35], ['b-line-rush', 37]],
  [['a-line-rush', 48], ['deadfall', 42]],
  [['dirt-merchant-rush', 47], ['the-gauntlet', 60]],
] as const;
const skies: Condition[] = ['bluebird', 'overcast', 'golden', 'dusk', 'rain'];

export interface Tour {
  week: string;
  gold: number;
  stages: { kind: 'weekly'; trail: string; condition: Condition; stage: number; week: string }[];
}

export function weeklyTour(now: number): Tour {
  let index = Math.floor((now - monday) / weekMs);
  const week = new Date(monday + index * weekMs).toISOString().slice(0, 10);
  let gold = 0;
  const weather = Math.floor(index / 3);
  const stages = bands.map((band, stage) => {
    const [trail, target] = band[((index % band.length) + band.length) % band.length]!;
    index = Math.floor(index / band.length);
    gold += target;
    const condition = skies[Math.abs(weather + stage) % skies.length]!;
    return { kind: 'weekly', trail, stage, week, condition } as const;
  });
  return { week, stages, gold };
}

function standing(tour: Tour, times: number[]) {
  const total = times.reduce((sum, time) => sum + time, 0);
  const silver = Math.round(tour.gold * 1.15);
  const medal = times.length !== tour.stages.length ? '' : total <= tour.gold ? 'Gold' : total <= silver ? 'Silver' : 'Bronze';
  return { silver, medal, label: `${medal || `${times.length}/${tour.stages.length} stages`} · ${clock(total)} total` };
}

const clock = (time: number) => `${time.toFixed(3)} s`;

export function careerHint(a: Activity): string {
  if (a.kind === 'hardcore') return 'Hardcore · One life, no checkpoints or resets';
  if (a.kind === 'weekly') return `Weekly championship · Stage ${(a.stage ?? 0) + 1}/${bands.length} · Best time counts`;
  if (a.kind === 'season' && a.season) return `${seasons[a.season].name} · ${seasons[a.season].surface}`;
  return '';
}

/** Called once per live race. Never advance rivals past the recorded finish:
 * head-to-head ties use the same finish-tick ordering as Run.rank. */
export function careerFinish(run: Run, options: RideOptions): string {
  if (!run.rush || !run.over || run.practice || run.party || options.practice || options.party) return '';
  const a = run.activity;
  if (a && a.kind !== 'weekly' && a.kind !== 'season' && a.kind !== 'hardcore') return '';
  if (run.dead) return a?.kind === 'hardcore' ? 'Hardcore · Descent lost' : '';
  const data = loadCareer();
  const messages: string[] = [];
  const time = run.bike.time;
  let gold = false;
  if (a?.kind === 'weekly') {
    const tour = weeklyTour(Date.now());
    if (a.week !== tour.week) return 'Championship closed · New stages are open';
    const stage = a.stage, leg = stage === undefined ? undefined : tour.stages[stage];
    if (!leg || leg.trail !== run.course.trail!.id || leg.condition !== run.condition) return 'Off calendar';
    if (data.tour?.week !== tour.week) data.tour = { week: tour.week, times: [] };
    const times = data.tour.times;
    if (leg.stage > times.length) return 'Finish earlier stages first';
    const previous = times[leg.stage];
    if (previous === undefined || time < previous) times[leg.stage] = time;
    const result = standing(tour, times);
    gold = result.medal === 'Gold';
    messages.push(`Weekly · ${result.label}`);
    if (previous !== undefined) messages.push(time < previous ? `Gained ${clock(previous - time)}` : `Kept ${clock(previous)}`);
  } else if (a) {
    const id = a.kind === 'hardcore' ? `solo:${a.trail}` : a.season!;
    const previous = data.best[id];
    data.best[id] = Math.min(time, previous ?? Infinity);
    messages.push(`${a.kind === 'hardcore' ? 'Hardcore' : seasons[a.season!].name} · ${previous && time >= previous ? 'Best' : 'New best'} ${clock(data.best[id]!)}`);
  }
  for (const rival of run.rivals) {
    if (!Object.hasOwn(LOCAL_NAMES, rival.name)) continue;
    const record = data.rivals[rival.name] ??= { wins: 0, losses: 0 };
    if (run.rivalAhead(rival)) record.losses++;
    else record.wins++;
  }
  for (const c of contracts) if (!data.contracts.includes(c.id) && c.met(run)) {
    data.contracts.push(c.id);
    messages.push(`Unlocked ${c.gear}`);
  }
  for (const s of stamps) if (!data.stamps.includes(s.id) && s.met(run, data, gold)) {
    data.stamps.push(s.id);
    messages.push(`Stamp: ${s.name}`);
  }
  if (!saveCareer(data)) messages.push('Career saved for this session only');
  return messages.join(' · ');
}

function panel(): HTMLElement {
  const el = document.createElement('div');
  el.className = 'career';
  return el;
}

export function careerPanel(desk: Desk): HTMLElement {
  const data = loadCareer(), tour = weeklyTour(Date.now());
  const times = data.tour?.week === tour.week ? data.tour.times : [];
  const result = standing(tour, times);
  const el = panel();
  el.innerHTML = `<button data-club>Clubhouse · Stamps & sponsors</button>
    <h2>Weekly championship</h2>
    <p>Week of ${tour.week} · Resets Monday 00:00 UTC. Stock bikes, no assists. Ride in order, retry any completed stage. Your fastest times add up.</p>
    <p class="aggregate"><strong>${result.label}</strong> · Gold ≤ ${tour.gold} s · Silver ≤ ${result.silver} s · Bronze for finishing</p>
    <div class="grid">${tour.stages.map((a, i) => `<section><small>Stage 0${i + 1} · ${SKY[a.condition]}</small>
      <h3>${trailById(a.trail)!.name}</h3><button data-stage="${i}" ${i > times.length ? 'disabled' : i === times.length ? 'class="primary"' : ''}>
      ${i > times.length ? `Finish stage ${i} first` : times[i] ? `Retry · ${clock(times[i]!)}` : 'Race stage'}</button></section>`).join('')}</div>
    <h2>Seasonal races</h2><p>Race the locals on stock bikes. Collect all three finishes for the All weather stamp.</p>
    <div class="grid">${Object.entries(seasons).map(([id, e]) => `<section class="${id}"><small>${id.toUpperCase()} · ${trailById(e.trail)!.name}</small>
      <h3>${e.name}</h3><p>${e.surface}</p><button data-season="${id}">${data.best[id] ? `Beat ${clock(data.best[id]!)}` : 'Race'}</button></section>`).join('')}</div>
    <h2>Hardcore</h2><p>Solo, one life, one continuous descent. No checkpoints or resets.</p>
    <section><label>Descent <select>${DOWNHILL.map(t => {
      const best = data.best[`solo:${t.id}`];
      return `<option value="${t.id}">${t.name} · ${best ? clock(best) : t.grade}</option>`;
    }).join('')}</select></label> <button data-solo>Ride hardcore</button></section>`;
  el.querySelector<HTMLElement>('[data-club]')!.onclick = () => desk.show('clubhouse');
  el.querySelectorAll<HTMLButtonElement>('[data-stage]').forEach((b, i) => b.onclick = () => {
    if (weeklyTour(Date.now()).week !== tour.week) desk.show('career');
    else desk.ride(tour.stages[i]!);
  });
  el.querySelectorAll<HTMLButtonElement>('[data-season]').forEach(b => b.onclick = () => {
    const season = b.dataset.season as Season;
    const { trail, condition } = seasons[season];
    desk.ride({ kind: 'season', season, trail, condition });
  });
  el.querySelector<HTMLElement>('[data-solo]')!.onclick = () => desk.ride({ kind: 'hardcore', trail: el.querySelector('select')!.value, condition: 'bluebird' });
  return el;
}

export function clubhousePanel(desk: Desk): HTMLElement {
  const data = loadCareer();
  const el = panel();
  el.innerHTML = `<button data-tour>Weekly & seasonal races</button> <button data-shop>Bike shop</button>
    <h2>Mountain passport · ${data.stamps.length}/${stamps.length}</h2>
    <p>Cross the finish to collect stamps and gear. Practice and party laps don’t count.</p>
    <div class="grid">${stamps.map(s => {
      const earned = data.stamps.includes(s.id);
      return `<section class="print ${earned ? 'earned' : ''}"><svg aria-hidden="true" viewBox="0 0 64 64"><circle cx="32" cy="32" r="30"/><circle cx="32" cy="32" r="26" stroke-dasharray="2 4"/><path d="${s.art}"/></svg>
        <small>${earned ? 'Collected' : 'Missing'}</small><h3>${s.name}</h3><p>${s.task}</p></section>`;
    }).join('')}</div>
    <h2>Sponsor challenges</h2><div class="grid">${contracts.map(c => `<section><small>${c.id.toUpperCase()} · ${data.contracts.includes(c.id) ? 'Unlocked in shop' : 'Locked'}</small>
      <h3>${c.gear}</h3><p>${c.task}</p></section>`).join('')}</div>
    <h2>The locals</h2><p>Head to head · Your wins and losses in completed races.</p>
    <div class="grid">${CREW.map(c => {
      const record = data.rivals[c.name];
      return `<section style="border-top:5px solid hsl(${c.hue} 75% 55%)"><small>${c.name}</small><h3>${localName(c.name)} · ${Number(record?.wins ?? 0)} W / ${Number(record?.losses ?? 0)} L</h3><p>${c.bio}</p></section>`;
    }).join('')}</div>`;
  el.prepend(trophyCase(desk));
  el.querySelector<HTMLElement>('[data-tour]')!.onclick = () => desk.show('career');
  el.querySelector<HTMLElement>('[data-shop]')!.onclick = () => desk.show('shop');
  return el;
}
