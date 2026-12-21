import { NO_INPUT, STEP } from './bike.ts';
import { cuts, gateRadius, gates, startOffset } from './league-course.ts';
import { riderName, rounds, seconds, stagger, type Heat } from './league-grid.ts';
import { admit, submit } from './league-office.ts';
import { stepRivals } from './rivals.ts';
import type { Run } from './run.ts';

export { leagueCourse } from './league-course.ts';
export { validHeat, type Heat } from './league-grid.ts';
export { leaguePanel } from './league-office.ts';

interface Starter {
  id: number;
  name: string;
  run: Run;
  gate: number;
  misses: number;
  crashes: number;
  behind: number;
  finish: number;
  out: number;
}
interface Race {
  heat: Heat;
  field: Starter[];
  player: Starter;
  tick: number;
  cut: number;
  message: string;
  until: number;
  priority: number;
  recorded: boolean;
}

// A rival has a Run too. Only the grid owner adjudicates crossings; a hold
// applies independently to each bike, without advancing its physics or stall.
const races = new WeakMap<Run, Race>();
const holds = new WeakMap<Run, number>();

export function leagueStart(r: Run): void {
  const heat = r.activity!.league!;
  let next = 0;
  const field = heat.grid.map((id, seed) => {
    const rival = id ? r.rivals[next++] : undefined;
    const run = rival ? rival.run : r;
    const starter: Starter = { id, name: riderName(id), run, gate: 0, misses: 0, crashes: 0, behind: 0, finish: 0, out: 0 };
    if (heat.format === 'enduro') return starter;
    if (heat.format === 'pursuit' && heat.round && seed) holds.set(run, Math.round(seed * stagger / STEP));
    if (heat.format === 'dual') {
      run.rush!.offset = id ? 2.6 : -2.6;
      if (rival) {
        const targetSpeed = 15 + heat.tactics[id - 1]!;
        rival.bot = lap => {
          const q = lap.rush!, goal = gates[starter.gate]?.d ?? 2.6;
          const error = goal - q.offset - q.heading * 4.5;
          return { ...NO_INPUT, pedal: true, brake: lap.bike.speed > targetSpeed, steer: error > .07 ? 1 : error < -.07 ? -1 : 0 };
        };
      }
    } else {
      const lane = startOffset(seed, heat.grid.length);
      run.rush!.offset = lane;
      if (rival) {
        const ride = rival.bot;
        rival.bot = lap => {
          const c = ride(lap), b = lap.bike, q = lap.rush!;
          // Spread across the start straight. On later straights return to
          // separate lines without overriding a rider's jump or bank choice.
          if (b.grounded && !q.takeoff && !lap.course.plan.turn(b.x, 10) && !q.activeLine) {
            const aim = lane * Math.max(.6, 1 - Math.max(0, b.x - 30) / 65) - q.offset - 4 * q.heading;
            c.steer = aim > .1 ? 1 : aim < -.1 ? -1 : 0;
          }
          return c;
        };
      }
    }
    return starter;
  });
  races.set(r, { heat, field, player: field.find(s => !s.id)!, tick: 0, cut: 0, message: '', until: 0, priority: 0, recorded: false });
  admit(r);
}

export function leagueHold(r: Run): boolean {
  const left = holds.get(r);
  if (!left) return false;
  if (left === 1) holds.delete(r);
  else holds.set(r, left - 1);
  r.bike.time += STEP;
  r.rush!.sprint = 0;
  if (r.rivals.length) {
    stepRivals(r.rivals, STEP);
    leagueStep(r);
  }
  return true;
}

function announce(race: Race, message: string, priority: number): void {
  if (race.tick < race.until && priority <= race.priority) return;
  race.message = message;
  race.priority = priority;
  race.until = race.tick + Math.round(1.55 / STEP);
}

function slalom(race: Race, s: Starter): void {
  const q = s.run.rush!;
  const side = s.id ? 1 : -1;
  // The central spine separates the two lanes even on a remount.
  if (q.offset * side < .42) {
    q.offset = side * (q.offset === 0 ? 2.6 : .42);
    q.heading = 0;
  }
  const gate = gates[s.gate];
  if (!gate || s.run.bike.x < gate.x) return;
  s.gate++;
  if (Math.abs(gate.d * side - q.offset) > gateRadius) {
    s.misses++;
    holds.set(s.run, Math.round(1 / STEP));
    announce(race, `${s.name} missed gate ${s.gate} · +1 s`, s.id ? 3 : 5);
  } else if (!s.id) announce(race, `Blue gate ${s.gate}/${gates.length} clean`, 2);
}

function eliminate(race: Race): void {
  const line = cuts[race.cut];
  if (line === undefined) return;
  let waiting = 0, last: Starter | undefined;
  for (const s of race.field) {
    if (s.out) continue;
    if (s.run.bike.x >= line) s.gate = race.cut + 1;
    if (s.gate === race.cut) waiting++;
    if (!last || s.run.bike.x < last.run.bike.x) last = s;
  }
  // Once all but one have made the checkpoint the result is irreversible.
  // Same-tick arrivals break by how far across the chalk they travelled.
  if (waiting > 1 || !last) return;
  last.out = race.field.length - race.cut++;
  last.run.lives = 0;
  last.run.over = true;
  announce(race, `${last.name} out at cut ${race.cut} · ${last.out - 1} left`, 6);
}

export function leagueStep(r: Run): void {
  const race = races.get(r);
  if (!race) return;
  const { field, heat } = race;
  race.tick++;
  for (const s of field) {
    if (s.out || s.finish) continue;
    const lap = s.run;
    if (heat.format === 'dual') slalom(race, s);
    if (lap.crashes > s.crashes) {
      s.crashes = lap.crashes;
      announce(race, `${s.name} down · ${lap.lastCrash ?? 'crash'}`, s.id ? 3 : 4);
    }
    if (lap.over && !lap.dead) {
      s.finish = race.tick;
      announce(race, `${s.name} across in ${seconds(s.finish)}`, 4);
    }
    if (!s.id) continue;
    // A bike length of hysteresis keeps close drafting from spamming calls.
    const gap = r.bike.x - lap.bike.x;
    if (Math.abs(gap) > 1 && Math.sign(gap) !== s.behind) {
      if (s.behind && !lap.rush!.wipeout && !r.rush!.wipeout) {
        announce(race, gap > 0 ? `You pass ${s.name}!` : `${s.name} slips past you!`, 1);
      }
      s.behind = Math.sign(gap);
    }
  }
  if (heat.format === 'eliminator') eliminate(race);
}

// Crossings before the snapshot beat riders still out on the course. Like
// ordinary downhill, a rival finishing on the player's tick wins the tie.
function compare(a: Starter, b: Starter): number {
  if (a.out || b.out) return a.out - b.out;
  if (a.finish || b.finish) return (a.finish || Infinity) - (b.finish || Infinity) || b.id - a.id;
  return b.run.bike.x - a.run.bike.x;
}

export function leagueRank(r: Run): number {
  const race = races.get(r);
  if (!race) return 1;
  let place = 1;
  for (const s of race.field) if (compare(s, race.player) < 0) place++;
  return place;
}

export function leagueHint(r: Run): string {
  const race = races.get(r);
  if (!race) return '';
  const { heat, player, tick, cut, field } = race;
  const { format, round } = heat;
  const hold = holds.get(r);
  if (hold) return `${format === 'dual' ? 'Missed gate · Hold' : 'Pursuit · Start in'} ${seconds(hold)}`;
  if (tick < race.until) return race.message;
  if (format === 'enduro') return round % 2 ? 'Untimed transfer · Ride to the next start' : `Enduro ${round / 2 + 1}/3 · ${seconds(tick)}`;
  const rank = `P${leagueRank(r)}/${field.length - cut}`;
  if (format === 'dual') {
    const gate = gates[player.gate];
    return `${rank} · ${gate ? `Blue ${player.gate + 1} · ${gate.d > 2.6 ? 'Outside' : 'Inside'} ${Math.ceil(gate.x - r.bike.x)} m` : 'Sprint!'} · ${player.misses} missed`;
  }
  if (format === 'eliminator') {
    const target = cuts[cut];
    return `${rank} · ${target === undefined ? 'Final sprint' : player.gate > cut ? 'Safe at this cut' : `Last out in ${Math.ceil(target - r.bike.x)} m`}`;
  }
  if (format === 'team') return `${rank} · Race ${round + 1}/3 with ${riderName(heat.mate)}`;
  if (format === 'knockout') return `${rank} · ${rounds[round]} · ${['Top 8', 'Top 4', 'Top 2', 'Win it'][round]}`;
  return `${rank} · ${format === 'mass' ? 'Mass start' : round ? 'Pursuit' : 'Seeding race'}`;
}

export function leagueFinish(r: Run): string {
  const race = races.get(r);
  if (!race || !r.over || race.recorded || !race.tick || Math.round(r.bike.time / STEP) !== race.tick ||
      (!r.dead && (!race.player.finish || r.bike.x < r.finishX))) return '';
  race.recorded = true;
  const { field, player, heat, tick } = race;
  const order = field.slice().sort(compare).map(s => s.id);
  const summary = submit(r, order, tick);
  if (r.dead) return `${player.out ? `Eliminated at checkpoint ${race.cut} · P${player.out}` : 'DNF'} · ${summary}`;
  if (heat.format === 'enduro') return summary;
  const place = order.indexOf(0) + 1;
  const lines = [`P${place}/${field.length} · ${seconds(tick)} · ${r.crashes} crashes`];
  if (heat.format === 'dual') lines.push(`Blue ${player.misses} missed · Red ${field[1]!.misses} missed`);
  for (const s of field) {
    if (!s.id || s.out) continue;
    if (s.finish && tick - s.finish <= .25 / STEP) {
      lines.push(s.finish === tick ? `Dead heat · ${s.name} wins the tie` : `Photo finish · ${s.name} ahead by ${seconds(tick - s.finish)}`);
      break;
    }
    if (!s.finish && s.run.bike.x < r.finishX && r.bike.x - s.run.bike.x < 3) {
      lines.push(`Photo finish · You edge ${s.name} by ${(r.bike.x - s.run.bike.x).toFixed(2)} m`);
      break;
    }
  }
  if (summary) lines.push(summary);
  lines.push(order.map(riderName).join(' / '));
  return lines.join('\n');
}
