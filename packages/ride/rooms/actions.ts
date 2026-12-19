import { validateBlueprint } from '../src/blueprint.ts';
import { DOWNHILL } from '../src/park.ts';
import { HOLD_TRICKS, TAP_TRICKS } from '../src/tricks.ts';
import { endHeat, startHeat } from './rules.ts';
import type { Action, Config, Member, Pose, RoomState } from './wire.ts';

export class Refusal extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

export function requireInput(ok: unknown, message = 'Invalid room action', status = 400): asserts ok {
  if (!ok) throw new Refusal(status, message);
}

function inRange(n: unknown, min: number, max: number): n is number {
  return typeof n === 'number' && n >= min && n <= max;
}

function validCrashes(n: number): boolean { return Number.isInteger(n) && inRange(n, 0, 10000); }

export function lobby(): RoomState {
  return { host: '', members: [], history: [], revision: 0,
    config: { mode: 'party', trail: DOWNHILL[0]!.id, weekend: 'Friends Cup' } };
}

function config(c: Config, state: RoomState): Config {
  requireInput(c && ['party', 'follow', 'bike', 'sync', 'weekend'].includes(c.mode), 'Unknown mode');
  requireInput(DOWNHILL.some(t => t.id === c.trail) || c.trail === 'bike' || (c.trail === 'custom' && state.blueprint),
    'Choose a trail or share a design first');
  requireInput(typeof c.weekend === 'string' && /^[\p{L}\p{N} _.'!-]{1,48}$/u.test(c.weekend) && c.weekend.trim(),
    'Name the weekend in 1–48 letters or numbers');
  if (c.date !== undefined) {
    requireInput(typeof c.date === 'string' && /^\d{4}-\d\d-\d\d$/.test(c.date) && Number.isFinite(Date.parse(c.date)) &&
      new Date(c.date).toISOString().slice(0, 10) === c.date, 'Use a real date (YYYY-MM-DD)');
  }
  return { mode: c.mode, trail: c.trail, weekend: c.weekend.trim(), date: c.date };
}

const bounds: Record<Exclude<keyof Pose, 'trick' | 'grounded'>, number> = {
  x: 100000, y: 100000, angle: 10000, vx: 1000, vy: 1000, time: 86400, ext: 10, offset: 100,
  heading: 100, carve: 100, whip: 100, drift: 100, weight: 100, bank: 100, yaw: 10000, crashes: 10000, wipeout: 10,
};
const fields = Object.keys(bounds) as (keyof typeof bounds)[];
const tricks = [...HOLD_TRICKS, ...TAP_TRICKS];

/** Poses are forwarded verbatim, so reject surplus keys, including on the optional trick. */
function validatePose(p: Pose): void {
  requireInput(p && typeof p.grounded === 'boolean' && Object.keys(p).length === fields.length + (p.trick ? 2 : 1));
  for (const key of fields) requireInput(inRange(p[key], -bounds[key], bounds[key]));
  requireInput(p.time >= 0 && p.wipeout >= 0 && validCrashes(p.crashes));
  const t = p.trick;
  if (!t) return;
  requireInput(tricks.includes(t.id) && inRange(t.p, 0, 2));
  for (const key of Object.keys(t)) {
    if (key === 'foot') requireInput(t.foot && ['one', 'none', 'can-can'].includes(t.foot));
    else if (key === 'dir' || key === 'tweak' || key === 'whip') requireInput(inRange(t[key], -2, 2));
    else if (key === 'scrub') requireInput(typeof t.scrub === 'boolean');
    else if (key === 'from') {
      const from = t.from;
      requireInput(from && Object.keys(from).length === 3 && HOLD_TRICKS.includes(from.id) &&
        inRange(from.dir, -2, 2) && inRange(from.tweak, -2, 2));
    } else requireInput(key === 'id' || key === 'p');
  }
}

/** A single synchronous transition after the request is fully read. Only the bearer token
 * selects the member and room. The client's simulation is trusted, never its identity. */
export function apply(state: RoomState, member: Member, action: Exclude<Action, { type: 'leave' }>, now: number): void {
  const { id } = member;
  const { heat } = state;
  if (action.type === 'config' || action.type === 'start' || action.type === 'end') {
    requireInput(state.host === id, 'Only the host can do that', 403);
  }
  if (action.type === 'role' || action.type === 'config' || action.type === 'edit' || action.type === 'start') {
    requireInput(!heat, 'End the heat first', 409);
    switch (action.type) {
      case 'role':
        requireInput(action.role === 'ride' || action.role === 'watch');
        member.role = action.role;
        return;
      case 'config':
        state.config = config(action.config, state);
        return;
      case 'edit': {
        requireInput(action.revision === state.revision, 'Another builder saved first. Load their revision before editing.', 409);
        let blueprint;
        try { blueprint = validateBlueprint(action.blueprint); }
        catch { throw new Refusal(400, 'Invalid trail design'); }
        requireInput(blueprint.start === undefined, 'Remove the practice start before sharing');
        state.blueprint = blueprint;
        state.revision++;
        return;
      }
      case 'start': {
        const next = startHeat(state, now);
        requireInput(next, state.config.mode === 'bike' ? 'BIKE needs at least two riders' : 'Choose a rider first', 409);
        state.heat = next;
        return;
      }
    }
  }
  requireInput(heat && heat.id === action.heat, 'This heat is no longer live', 409);
  if (action.type === 'end') return endHeat(state, heat);
  requireInput(heat.riders.some(m => m.id === id), 'You are watching this heat', 403);
  requireInput(!heat.results.some(r => r.id === id), 'Already finished', 409);
  switch (action.type) {
    case 'pose':
      requireInput(Number.isInteger(action.seq) && inRange(action.seq, 0, 2147483647));
      validatePose(action.pose);
      return;
    case 'trick': {
      const t = action.trick;
      requireInput(t && typeof t.move === 'string' && /^[\p{L}\p{N} °_'!+.-]{1,48}$/u.test(t.move) && t.move.trim() &&
        inRange(t.x, -100000, 100000) && inRange(t.time, 0, 86400));
      requireInput(now >= heat.startAt, 'Wait for the start', 409);
      requireInput(heat.tricks.filter(t => t.id === id).length < 24, 'Trick card full', 409);
      heat.tricks.push({ id, at: now, move: t.move.trim(), x: t.x, time: t.time });
      return;
    }
    case 'finish': {
      const f = action.finish;
      requireInput(f && typeof f.dead === 'boolean' && validCrashes(f.crashes) && inRange(f.score, 0, 1e9) &&
        inRange(f.follow, 0, 100) && inRange(f.time, 0, 86400));
      requireInput(f.dead || now >= heat.startAt, 'Wait for the start', 409);
      heat.results.push({ id, time: f.time, crashes: f.crashes, dead: f.dead, score: f.score, follow: f.follow });
      return;
    }
    default: throw new Refusal(400, 'Unknown action');
  }
}
