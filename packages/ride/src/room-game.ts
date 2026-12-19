import type { Config, Heat, Mode } from '../rooms/wire.ts';
import type { Run } from './run.ts';
import type { Bank } from './freestyle.ts';

export const titles: Record<Mode, string> = {
  party: 'Party lap', follow: 'Follow the leader', sync: 'Synchronized tricks', bike: 'Game of BIKE', weekend: 'Race weekend',
};
export const instructions: Record<Mode, string> = {
  party: 'Drop together, trade lines and try to bring everyone home. No collisions.',
  follow: 'The first rider leads. Follow one second later. Stay 0–15 m behind and within 1 m of their line to score distance.',
  sync: 'Land the same first move within 0.8 s and 10 m of a friend. One point per partner per jump. Try X for a barspin.',
  bike: 'The caller sets the first move on the show jump. Others drop next to copy it. Miss a call or fail to set one: get a letter. BIKE is out. Last rider wins.',
  weekend: 'Set a name and meeting date, share the invite, then run a stage at a time. First earns one point per entrant, each lower place one fewer. Ties share rank.',
};

export function landedMove(r: Run, bank: Bank): string | undefined {
  if (!bank.airTime) return;
  if (r.activity?.trail === 'bike' && !r.course.features.some(f => f.lip !== undefined && bank.takeoffX >= f.x0 &&
    bank.takeoffX <= f.lip + 2 && bank.x > f.lip && bank.x <= f.x1)) return;
  return bank.names[0];
}

/** Server arrival, not time since each rider individually started. Match a
 * landing at most once per opponent, even on repeated tricks. */
export function syncBoard(heat: Heat): Map<string, number> {
  const scores = new Map<string, number>();
  const paired = heat.tricks.map(() => new Set<string>());
  for (let i = 0; i < heat.tricks.length; i++) {
    const a = heat.tricks[i]!;
    for (let j = i - 1; j >= 0; j--) {
      const b = heat.tricks[j]!;
      if (a.at - b.at > 800) break;
      if (a.id === b.id || a.move !== b.move || Math.abs(a.x - b.x) > 10 || paired[i]!.has(b.id) || paired[j]!.has(a.id)) continue;
      paired[i]!.add(b.id);
      paired[j]!.add(a.id);
      scores.set(a.id, (scores.get(a.id) ?? 0) + 1);
      scores.set(b.id, (scores.get(b.id) ?? 0) + 1);
    }
  }
  return scores;
}

/** The high-water mark survives respawns and leader disconnects. Stopping
 * beside the leader or repeating a good corner cannot earn extra metres. */
export class Following {
  #furthest = 2;
  #metres = 0;
  score = 0;
  gap?: number;
  onLine = false;

  track(r: Run, leader?: Run) {
    const x = r.bike.x;
    this.gap = leader ? leader.bike.x - x : undefined;
    this.onLine = !!leader && !r.rush!.wipeout && !leader.rush!.wipeout && this.gap! >= 0 && this.gap! <= 15 &&
      Math.abs(r.rush!.offset - leader.rush!.offset) <= 1;
    const end = Math.min(r.finishX, x);
    if (end <= this.#furthest) return;
    if (this.onLine) this.#metres += end - this.#furthest;
    this.#furthest = end;
    this.score = Math.round(100 * this.#metres / (r.finishX - 2));
  }
}

export function weekendBoard(heats: readonly Heat[], race: Config) {
  const entries = new Map<string, { name: string; points: number; wins: number; finishes: number }>();
  let stages = 0;
  for (const heat of heats) {
    if (heat.mode !== 'weekend' || heat.weekend !== race.weekend || heat.date !== race.date) continue;
    stages++;
    const finishers = heat.results.filter(r => !r.dead);
    for (const { id, name } of heat.riders) {
      const line = entries.get(id) ?? { name, points: 0, wins: 0, finishes: 0 };
      const time = finishers.find(r => r.id === id)?.time;
      if (time !== undefined) {
        line.finishes++;
        const faster = finishers.filter(r => r.time < time).length;
        if (!faster) line.wins++;
        line.points += heat.riders.length - faster;
      }
      entries.set(id, line);
    }
  }
  return { stages, rows: [...entries.values()].sort((a, b) => b.points - a.points || b.wins - a.wins) };
}
