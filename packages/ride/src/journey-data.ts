import type { Season } from './activity.ts';
import { validateBlueprint } from './blueprint.ts';
import { isGhostStart } from './challenge.ts';
import { REVIEWED } from './gallery.ts';
import { localName } from './locals.ts';
import { trailById } from './park.ts';
import type { Recording } from './replay.ts';
import { CREW } from './rivals.ts';
import type { Run } from './run.ts';

export const paths = {
  racer: {
    title: 'Racer', ranks: ['On the grid', 'Podium finisher', 'Pace setter'],
    goals: ['Finish a race with the five locals.', 'Finish in the top three against the locals.', 'Beat all five locals in one race.'],
    page: 'career', action: 'Race the locals',
  },
  freerider: {
    title: 'Freerider', ranks: ['Line scout', 'Wayfinder', 'Off-map guide'],
    goals: ['Finish a marked leg below the lift, a signature trail or a project ride.', 'Finish Hidden Cliffs or Fox Hollow. Try the left fork twice from the summit.', 'Clear Hidden Cliffs or Fox Hollow without crashing on that leg.'],
    page: 'freeride', action: 'Take a marked route',
  },
  stylist: {
    title: 'Stylist', ranks: ['First flourish', 'Crowd pleaser', 'Headliner'],
    goals: ['Bank a trick and finish the lap.', 'Bank 200 style points in one lap. Try the rail in Style Jam.', 'Bank 500 style points in one lap. Mix up moves for more points.'],
    page: 'festivals', action: 'Enter freestyle',
  },
  builder: {
    title: 'Builder', ranks: ['Dirt shaper', 'Line designer', 'Master digger'],
    goals: ['Change a feature or build from scratch, then finish “Ride full trail”.', 'Test a full design with three different feature types.', 'Use three feature types, add scenery and ride the full design crash-free.'],
    page: 'editor', action: 'Open trail builder',
  },
} as const;
export type Branch = keyof typeof paths;
export const branches = Object.keys(paths) as Branch[];
type Local = typeof CREW[number]['name'];
interface Award { branch: Branch; level: number; trail: string; at: number }
interface Race {
  at: number;
  trail: string;
  season?: Season;
  time: number;
  ahead: string[];
}
export interface Journey {
  name: string;
  kit: string;
  awards: Award[];
  races: Race[];
}

const key = 'trailhead.journey.v1';
const keep = 5;
const nickname = /^[\p{L}\p{M}\p{N} _.'’-]{1,24}$/u;
let session: Journey | undefined;

function validDate(at: number) { return Number.isSafeInteger(at) && Math.abs(at) <= 8640000000000000; }
function valid(data: Journey): boolean {
  return typeof data?.name === 'string' && nickname.test(data.name) && typeof data.kit === 'string' &&
    Array.isArray(data.awards) && data.awards.length <= branches.length * 3 && data.awards.every(a =>
      validDate(a?.at) && branches.includes(a.branch) && Number.isInteger(a.level) && a.level >= 1 && a.level <= 3 &&
      typeof a.trail === 'string' && a.trail.length <= 100) &&
    Array.isArray(data.races) && data.races.length <= keep && data.races.every(r =>
      validDate(r?.at) && Number.isFinite(r.time) && r.time > 0 && trailById(r.trail)?.downhill &&
      (!r.season || ['spring', 'autumn', 'winter'].includes(r.season)) && Array.isArray(r.ahead) &&
      r.ahead.length <= CREW.length && r.ahead.every(name => CREW.some(c => c.name === name)));
}

export function loadJourney(): Journey {
  if (session) return session;
  try {
    const raw = globalThis.localStorage?.getItem(key);
    if (raw && raw.length <= 8192) {
      const data: Journey = JSON.parse(raw);
      if (valid(data)) return data;
    }
  } catch (e) {
    if (!(e instanceof SyntaxError || e instanceof DOMException)) throw e;
  }
  return { name: 'Rider', kit: 'local', awards: [], races: [] };
}

function save(data: Journey): boolean {
  try {
    if (globalThis.localStorage) {
      localStorage.setItem(key, JSON.stringify(data));
      session = undefined;
      return true;
    }
  } catch (e) {
    if (!(e instanceof DOMException)) throw e;
  }
  session = data;
  return false;
}

export function journeyName(): string { return loadJourney().name; }

export function saveName(input: string): string {
  const name = input.trim();
  if (!nickname.test(name)) return 'Use up to 24 letters, numbers, spaces or simple punctuation.';
  const data = loadJourney();
  data.name = name;
  return save(data) ? 'Saved on this device.' : 'Saved for this session only.';
}

export function stage(data: Journey, branch: Branch): number {
  return data.awards.find(a => a.branch === branch)?.level ?? 0;
}
export function nextGoal(data: Journey, branch: Branch): string | undefined {
  return paths[branch].goals[stage(data, branch)];
}
export function title(a: Award): string { return paths[a.branch].ranks[a.level - 1]!; }

/** Each park race has the same five locals. Keep the result at the finish tick,
 * never project when a trailing rider might have crossed the line. */
export function rivalry(data: Journey, role: Local) {
  const [last, previous] = data.races;
  const latest = last && { ...last, won: !last.ahead.includes(role) };
  const comeback = !!latest?.won && !!previous?.ahead.includes(role);
  const wins = data.races.reduce((sum, r) => sum + Number(!r.ahead.includes(role)), 0);
  return { latest, comeback, wins, losses: data.races.length - wins };
}

function reversal(data: Journey): string {
  const [last, previous] = data.races;
  if (!last || !previous) return '';
  const beaten = previous.ahead.find(name => !last.ahead.includes(name));
  if (beaten) return `You turned the tables on ${localName(beaten)}`;
  const lost = last.ahead.find(name => !previous.ahead.includes(name));
  return lost ? `${localName(lost)} took the rematch` : '';
}

export function journeyWelcome(): string {
  const data = loadJourney();
  const latest = data.awards[0];
  if (!latest) return data.name === 'Rider' ? '' : `Welcome, ${data.name}.`;
  const result = data.races[0] && data.races[0].at >= latest.at ? reversal(data) : '';
  return `Welcome back, ${data.name} · ${title(latest)}${result ? `. ${result}.` : ''}`;
}

let stockLayouts: string[] | undefined;

/** A complete test of a non-stock layout is observable. Authorship of a
 * shared design is not, so the award is for testing, never publishing it. */
function designLevel(run: Run): number {
  const b = run.activity?.blueprint;
  if (!b || b.start !== undefined) return 0;
  stockLayouts ??= REVIEWED.map(d => JSON.stringify(validateBlueprint(d).pieces));
  if (stockLayouts.includes(JSON.stringify(validateBlueprint(b).pieces))) return 0;
  if (new Set(b.pieces.map(p => p.kind)).size < 3) return 1;
  return !run.crashes && b.pieces.some(p => p.decor.length) ? 3 : 2;
}

export function rememberJourney(r: Run, rec: Recording, rider: string): string {
  const kind = r.activity?.kind;
  if (!r.rush || !r.over || r.dead || !rec.expect?.finished || r.party || r.section !== undefined || kind === 'room' ||
      (r.practice && !kind) || rec.tuneEvents?.length || Object.keys(rec.run.tune).length || Object.keys(rec.course.tune).length) return '';
  // Full editor rides start at zero. A marked route carries speed through its forks.
  if (kind === 'custom' ? rec.run.at !== 0 || r.activity?.blueprint?.start !== undefined :
      kind === 'freeride' ? rec.run.at !== 2 : !isGhostStart(rec.run)) return '';
  const at = Date.parse(rec.recordedAt);
  const data = loadJourney();
  const trail = r.course.trail!;
  const race = (!kind || kind === 'weekly' || kind === 'season') && !r.event &&
    r.rivals.length === CREW.length && CREW.every(c => r.rivals.some(rival => rival.name === c.name));
  // One live ride per start instant. Re-opening a result must not displace a rematch.
  if (race && data.races[0] && at <= data.races[0].at) return '';
  const previous = data.awards[0];
  function earn(branch: Branch, level: number) {
    if (level > stage(data, branch)) data.awards.unshift({ branch, level, at, trail: kind === 'living' ? 'GitHub mountain' : trail.name });
  }
  const points = r.freestyle.total;
  if (points > 0) earn('stylist', points >= 500 ? 3 : points >= 200 ? 2 : 1);
  if (kind === 'custom') earn('builder', designLevel(r));
  if (kind === 'signature' || kind === 'living' || (kind === 'freeride' && trail.id !== 'summit')) {
    const hidden = kind === 'freeride' && (trail.id === 'hidden-cliffs' || trail.id === 'fox-hollow');
    earn('freerider', hidden ? r.crashes ? 2 : 3 : 1);
  }
  if (race) {
    const ahead = r.rivals.filter(c => r.rivalAhead(c)).map(c => c.name);
    data.races.unshift({ at, trail: trail.id, time: r.bike.time, ahead, season: r.activity?.season });
    if (data.races.length > keep) data.races.pop();
    earn('racer', ahead.length === 0 ? 3 : ahead.length < 3 ? 2 : 1);
  }
  const latest = data.awards[0];
  if (latest === previous && !race) return '';
  data.kit = rider;
  const news = latest && latest !== previous ? `${paths[latest.branch].title} · ${title(latest)}` : '';
  const memory = race ? reversal(data) : '';
  return [news, memory, save(data) ? '' : 'Journey saved for this session only'].filter(Boolean).join(' · ');
}
