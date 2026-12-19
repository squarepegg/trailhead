import type { Activity } from './activity.ts';
import { STEP } from './bike.ts';
import { localName } from './locals.ts';
import { CREW } from './rivals.ts';

// Bib zero is the player. The five locals have stable bibs in every discipline.
// Six visiting riders join them for the big grid and qualifying.
const guests = ['Pax', 'Luz', 'Ash', 'Taj', 'Ari', 'Noor'];
const full = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const locals = full.slice(0, 6);
export function riderName(id: number): string {
  return id === 0 ? 'You' : id <= CREW.length ? localName(CREW[id - 1]!.name) : guests[id - CREW.length - 1]!;
}

const meadow = 'meadow-run', crank = 'crank-it-up-rush', banks = 'b-line-rush';
export const calendar = {
  mass: [meadow],
  dual: ['twin-slalom'],
  eliminator: [banks],
  enduro: [meadow, 'orchard-link', crank, 'creek-link', banks],
  pursuit: [meadow, crank],
  team: [meadow, crank, banks],
  knockout: [meadow, crank, banks, meadow],
} as const;
export type Format = keyof typeof calendar;
export const rounds = ['Qualifying', 'Heats', 'Semifinal', 'Final'];
const bracket = [12, 8, 4, 2];
export const stagger = 0.65;

/** Complete, bounded simulation inputs. A recording can replay a final without
 * consulting the current tournament, signing anyone or changing the draw. */
export interface Heat {
  format: Format;
  round: number;
  grid: number[];
  tactics: number[];
  mate: number;
}

function integer(x: number, min: number, max: number): boolean {
  return Number.isInteger(x) && x >= min && x <= max;
}

function draw(grid: number[], size: number, max: number): boolean {
  if (!Array.isArray(grid) || grid.length !== size || !grid.includes(0)) return false;
  let seen = 0;
  for (const id of grid) {
    if (!integer(id, 0, max) || seen & (1 << id)) return false;
    seen |= 1 << id;
  }
  return true;
}

export function validHeat(a: Activity): boolean {
  const h = a?.league;
  if (a?.kind !== 'league' || !h || typeof h.format !== 'string' || !Object.hasOwn(calendar, h.format) ||
      a.condition !== 'bluebird' || Object.keys(a).some(k => !['kind', 'condition', 'league', 'trail'].includes(k)) ||
      Object.keys(h).some(k => !['format', 'grid', 'round', 'tactics', 'mate'].includes(k))) return false;
  const { round, format, grid, tactics, mate } = h;
  if (!integer(round, 0, calendar[format].length - 1) || calendar[format][round] !== a.trail ||
      !Array.isArray(tactics) || tactics.length !== CREW.length || !CREW.every((_, i) => integer(tactics[i]!, -1, 1)) ||
      !(format === 'team' ? integer(mate, 1, 5) : mate === 0)) return false;
  if (format === 'knockout') return draw(grid, bracket[round]!, 11);
  if (format === 'mass') return draw(grid, 12, 11);
  if (format === 'dual') return draw(grid, 2, 5) && grid[0] === 0;
  return draw(grid, format === 'enduro' ? 1 : 6, 5);
}

export interface Board {
  revision: number;
  memory: { wins: number; losses: number; tactic: number }[];
  // Only completed legs. Transfer legs are marked with zero, never a time.
  enduro: number[];
  best: number;
  pursuit: number[][];
  knockout: number[][];
  team: number[][];
  mate: number;
}

export function newBoard(): Board {
  return { revision: 0, memory: CREW.map(() => ({ wins: 0, losses: 0, tactic: 0 })),
    enduro: [], best: 0, pursuit: [], team: [], knockout: [], mate: 0 };
}

function legalRounds(history: number[][], format: 'knockout' | 'team' | 'pursuit'): boolean {
  if (!Array.isArray(history) || history.length > calendar[format].length) return false;
  let field = format === 'knockout' ? full : locals;
  for (let i = 0; i < history.length; i++) {
    const race = history[i]!;
    if (!draw(race, field.length, 11) || !race.every(id => field.includes(id))) return false;
    if (format === 'knockout') field = race.slice(0, bracket[i + 1]);
  }
  return true;
}

export function validBoard(b: Board): boolean {
  return !!b && integer(b.revision, 0, Number.MAX_SAFE_INTEGER) && Array.isArray(b.memory) && b.memory.length === CREW.length &&
    b.memory.every(m => !!m && integer(m.wins, 0, b.revision) && integer(m.losses, 0, b.revision - m.wins) && integer(m.tactic, -1, 1)) &&
    integer(b.mate, 0, 5) && integer(b.best, 0, 10800 / STEP) && Array.isArray(b.enduro) && b.enduro.length <= calendar.enduro.length &&
    b.enduro.every((t, i) => i % 2 ? t === 0 : integer(t, 1, 3600 / STEP)) &&
    legalRounds(b.pursuit, 'pursuit') && legalRounds(b.team, 'team') && (!b.team.length || !!b.mate) && legalRounds(b.knockout, 'knockout') &&
    b.revision >= b.team.length + b.pursuit.length + b.enduro.length + b.knockout.length;
}

export function advanced(order: number[], round: number): boolean {
  return order.indexOf(0) < (bracket[round + 1] ?? 1);
}

export function nextRound(board: Board, format: Format): number {
  if (format === 'mass' || format === 'dual' || format === 'eliminator') return 0;
  const n = board[format].length;
  if (n === calendar[format].length || (format === 'knockout' && n && !advanced(board.knockout[n - 1]!, n - 1))) return 0;
  return n;
}

export function entry(b: Board, format: Format): Activity {
  const round = nextRound(b, format);
  let grid = locals;
  if (format === 'mass') grid = full;
  if (format === 'enduro') grid = [0];
  if (format === 'dual') grid = [0, 1 + b.revision % CREW.length];
  if (format === 'knockout') grid = round ? b.knockout[round - 1]!.slice(0, bracket[round]) : full;
  if (format === 'pursuit' && round) grid = b.pursuit[0]!;
  return { kind: 'league', condition: 'bluebird', trail: calendar[format][round]!,
    league: { format, round, grid: grid.slice(), tactics: b.memory.map(m => m.tactic), mate: format === 'team' ? b.mate : 0 } };
}

export function teams(board: Board) {
  const rest = locals.filter(id => id !== 0 && id !== board.mate);
  const pairs = [[0, board.mate], rest.slice(0, 2), rest.slice(2)];
  return pairs.map(pair => {
    const points = board.team.reduce((score, order) => score + pair.reduce((sum, id) => sum + locals.length - order.indexOf(id), 0), 0);
    return { name: pair.map(riderName).join(' + '), points };
  }).sort((a, b) => b.points - a.points);
}

export function total(stages: number[]): number {
  return stages.reduce((a, b) => a + b, 0);
}
export const seconds = (ticks: number) => `${(ticks * STEP).toFixed(2)} s`;

/** Called only after matching the current entry, never while stepping or replaying. */
export function scoreHeat(b: Board, h: Heat, order: number[], ticks: number): string {
  const { round, format } = h;
  const rank = order.indexOf(0);
  b.revision++;
  order.forEach((id, i) => {
    const m = b.memory[id - 1];
    if (!m || id === h.mate) return;
    if (i > rank) {
      m.wins++;
      // After losing, try late braking; if that fails too, protect the next run.
      m.tactic = m.tactic === 1 ? -1 : 1;
    } else {
      m.losses++;
      m.tactic = 0;
    }
  });
  if (format === 'enduro') {
    if (!round) b.enduro = [];
    b.enduro.push(round % 2 ? 0 : ticks);
    const time = total(b.enduro);
    const done = b.enduro.length === calendar.enduro.length;
    if (done) b.best = b.best ? Math.min(time, b.best) : time;
    return `${done ? 'Enduro complete' : round % 2 ? 'Transfer complete · Untimed' : `Stage ${round / 2 + 1} · ${seconds(ticks)}`} · Total ${seconds(time)}`;
  }
  if (format === 'mass' || format === 'dual' || format === 'eliminator') return '';
  if (!round) b[format] = [];
  b[format].push(order);
  if (format === 'team') return teams(b).map(t => `${t.name} ${t.points} pts`).join(' · ');
  if (format === 'pursuit') return round ? `Pursuit winner · ${riderName(order[0]!)}` : `Your pursuit start · +${(rank * stagger).toFixed(2)} s`;
  if (round === rounds.length - 1) return `Champion · ${riderName(order[0]!)}`;
  return advanced(order, round) ? `Through to ${rounds[round + 1]}` : 'Out of the draw · Enter qualifying again';
}
