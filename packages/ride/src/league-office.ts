import type { Activity, Desk } from './activity.ts';
import { leagueTrail } from './league-course.ts';
import { advanced, calendar, entry, newBoard, nextRound, riderName, rounds, scoreHeat, seconds, stagger, teams, total, validBoard, validHeat, type Board, type Format } from './league-grid.ts';
import { CREW } from './rivals.ts';
import type { Run } from './run.ts';
import { SUPPORTED_PHYSICS } from './mountain.ts';

const key = `trailhead.league.v1.physics${SUPPORTED_PHYSICS}`;
let session: string | undefined;

export function loadBoard(): Board {
  try {
    const current = session ?? globalThis.localStorage?.getItem(key);
    const raw = current ?? globalThis.localStorage?.getItem('trailhead.league.v1');
    if (raw && raw.length < 5000) {
      const b: Board = JSON.parse(raw);
      if (validBoard(b)) return current ? b : { ...b, enduro: [], best: 0 };
    }
  } catch (e) {
    if (!(e instanceof SyntaxError || e instanceof DOMException)) throw e;
  }
  return newBoard();
}

function save(b: Board): string {
  const raw = JSON.stringify(b);
  try {
    localStorage.setItem(key, raw);
    session = undefined;
    return '';
  } catch (e) {
    if (!(e instanceof DOMException || e instanceof ReferenceError)) throw e;
    session = raw;
    return ' · Saved for this session only';
  }
}

// A saved recording holds the draw, never a live entry. Only the first real
// Run launched by the desk can redeem it, once, against the same standings.
let ticket: { activity: Activity; revision: number; run?: WeakRef<Run> } | undefined;

export function enterHeat(desk: Desk, b: Board, format: Format): void {
  if (loadBoard().revision !== b.revision) return desk.show('league');
  const activity = entry(b, format);
  if (!validHeat(activity)) return desk.show('league');
  ticket = { activity, revision: b.revision };
  desk.ride(activity);
}

export function admit(r: Run): void {
  if (ticket && !ticket.run && ticket.activity === r.activity && r.course.activity === r.activity &&
      r.bike.x === 2 && r.startSpeed === 12 && !r.setup && !r.initialRuts && !r.event && r.condition === r.activity.condition) {
    ticket.run = new WeakRef(r);
  }
}

export function submit(r: Run, order: number[], ticks: number): string {
  if (!ticket || ticket.run?.deref() !== r) return 'Exhibition · No live entry';
  const { activity, revision } = ticket;
  ticket = undefined;
  const b = loadBoard();
  const h = activity.league!;
  if (b.revision !== revision || !validHeat(activity) || r.activity !== activity || r.course.trail?.id !== activity.trail ||
      JSON.stringify(activity) !== JSON.stringify(entry(b, h.format))) return 'Draw changed · Return to the league desk';
  if (r.dead) {
    if (h.format !== 'knockout') return 'No result · Enter again';
    b.knockout = [];
    b.revision++;
    return `Out of the draw · Enter qualifying again${save(b)}`;
  }
  return scoreHeat(b, h, order, ticks) + save(b);
}

const formats: Record<Format, [string, string]> = {
  mass: ['Mass start', 'Twelve riders across a wide start line. Fight through the pack on Meadow Run.'],
  dual: ['Dual slalom', 'Blue lane, left of the divider. Steer between eight pairs of flags. A miss holds your bike for one second.'],
  eliminator: ['Eliminator', 'Last at each red checkpoint drops out. Four cuts, two riders left to sprint.'],
  enduro: ['Enduro', 'Three solo descents on the clock. Ride the connecting trails at your own pace. Only the descents add to your total.'],
  pursuit: ['Pursuit', 'Seed on Meadow Run. Start the chase in finish order, 0.65 s apart. First over the line wins.'],
  knockout: ['Knockout', 'Qualify in the top eight. Make the top four in heats and the top two in the semifinal. A DNF ends your draw.'],
  team: ['Team cup', 'Recruit one local below for three races. Both jerseys score: six points for first down to one for last.'],
};

function report(b: Board, format: Format, round: number): string {
  if (format === 'dual') return `Red lane · ${riderName(entry(b, format).league!.grid[1]!)}`;
  if (format === 'enduro') {
    const legs = b.enduro.map((ticks, i) => ticks ? `${leagueTrail(calendar.enduro[i]!).name} ${seconds(ticks)}` : 'Link ridden');
    if (legs.length) legs.push(`Total ${seconds(total(b.enduro))}`);
    if (b.best) legs.push(`Best ${seconds(b.best)}`);
    return legs.join(' · ');
  }
  if (format === 'team' && b.mate) return teams(b).map(t => `${t.name} ${t.points} pts`).join(' · ');
  if (format === 'pursuit' && b.pursuit.length) {
    if (!round) return `Last pursuit · ${b.pursuit[1]!.map(riderName).join(' / ')}`;
    return b.pursuit[0]!.map((id, i) => `${riderName(id)} +${(i * stagger).toFixed(2)} s`).join(' · ');
  }
  if (format === 'knockout') return b.knockout.map((order, i) => {
    if (i === 3) return `Champion · ${riderName(order[0]!)}`;
    return `${rounds[i]} P${order.indexOf(0) + 1}${advanced(order, i) ? '' : ' · Out'}`;
  }).join(' / ');
  return '';
}

function leg(format: Format, round: number): string {
  if (format === 'knockout') return rounds[round]!;
  if (format === 'pursuit') return round ? 'Chase' : 'Seeding race';
  if (format === 'enduro') return round % 2 ? 'Untimed link' : `Timed stage ${round / 2 + 1}/3`;
  if (format === 'team') return `Race ${round + 1}/3`;
  return 'Race';
}

export function leaguePanel(desk: Desk): HTMLElement {
  const b = loadBoard();
  const root = document.createElement('div');
  root.className = 'league';
  root.innerHTML = `<small>Trailhead / Local race series</small><h2>Mountain league</h2>
    <p>Stock bikes · Unranked. The field is scored when you finish: line crossings first, then distance down the trail. Series resume here.</p>
    <div class="grid" data-events></div><h2>Recruit a teammate</h2>
    <p>Your partner is locked for the cup. Rivals remember head-to-head results and may change their lines next time.</p>
    <div class="grid" data-recruits></div>`;
  const events = root.querySelector('[data-events]')!;
  const recruits = root.querySelector('[data-recruits]')!;
  for (const format of Object.keys(formats) as Format[]) {
    const round = nextRound(b, format), [title, about] = formats[format];
    const trail = leagueTrail(calendar[format][round]!);
    const card = document.createElement('section');
    const choose = format === 'team' && !b.mate;
    const status = report(b, format, round);
    card.innerHTML = `<small>${trail.name}</small><h3>${title}</h3><p>${about}</p>${status ? `<p><strong>${status}</strong></p>` : ''}
      <button data-format="${format}" class="${round || format === 'mass' ? 'primary' : ''}">${choose ? 'Choose partner' : `${leg(format, round)} · ${title}`}</button>`;
    card.querySelector('button')!.onclick = () => {
      if (choose) recruits.querySelector('button')!.focus();
      else enterHeat(desk, b, format);
    };
    events.append(card);
  }
  const locked = !!nextRound(b, 'team');
  CREW.forEach((local, i) => {
    const m = b.memory[i]!;
    const style = m.tactic === 1 ? 'Braking late' : m.tactic === -1 ? 'Protecting grip' : local.name;
    const signed = b.mate === i + 1;
    const card = document.createElement('section');
    card.style.borderTop = `5px solid hsl(${local.hue} 75% 55%)`;
    card.innerHTML = `<small>${style} · ${m.wins} W / ${m.losses} L</small><h3>${riderName(i + 1)}</h3>
      <p>${local.bio}</p><button ${locked || signed ? 'disabled' : ''}>${signed ? 'On your team' : locked ? 'Cup in progress' : `Recruit ${riderName(i + 1)}`}</button>`;
    card.querySelector('button')!.onclick = () => {
      if (loadBoard().revision !== b.revision) return desk.show('league');
      b.mate = i + 1;
      b.team = [];
      b.revision++;
      save(b);
      desk.show('league');
    };
    recruits.append(card);
  });
  return root;
}
