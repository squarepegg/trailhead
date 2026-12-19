import { baseSafe, baseTerrain, dirt, lips, practice, practiceLip, pumpGates } from './base-terrain.ts';
import { LOCAL_NAMES } from './locals.ts';
import type { Recording } from './replay.ts';
import { loadCareer, saveCareer } from './sponsors.ts';

export function mechanic(rec?: Recording) {
  const lap = rec?.expect;
  if (!lap) return 'Mechanic: Bring me a run and I’ll take a look.';
  const marks = lap.crashes;
  const result = lap.finished ? `${lap.time.toFixed(1)} s` : `${Math.round(lap.x)} m`;
  if (marks) return `Mechanic: ${marks} spill${marks === 1 ? '' : 's'} in ${result}. Let’s check the shock and pads.`;
  if (lap.movePoints) return `Mechanic: ${lap.movePoints} trick points and no spills! Check the rims after those landings.`;
  return `Mechanic: Clean for ${result}. ${lap.finished ? 'Try a faster tyre next lap.' : 'Keep that line to the finish.'}`;
}

export const pumpRun = { x: 0, name: 'Pump lap', color: 0x1fc694 };
export const street = { x: -54, name: 'Skatepark', color: 0x2499fb };
export const challenges = [pumpRun, ...dirt, ...practice, street];
type Challenge = typeof pumpRun;

const target = (c: Challenge) => c === pumpRun ? 20 : c === street ? 6 : c.x > 60 ? 1 : 3;
const display = (c: Challenge, n: number) => c === street ? `${n.toFixed(1)} m` : c === pumpRun || c.x > 60 ? `${n.toFixed(2)} s` : `${n}/3`;
const won = (c: Challenge, n: number) => c === pumpRun ? n <= target(c) : n >= target(c);

/** Ride into a line to take up the local's challenge. A pin reset, cutting the
 * infield or touching down between a lip and its catch breaks the attempt. */
export class BaseSessions {
  #best = loadCareer().best;
  revision = 0;
  #time = 0;
  #x = 0;
  #z = 0;
  #ground = true;
  #gate = -1;
  #start = 0;
  #grind?: number;
  #flight?: { x: number; z: number; start: number };
  #cleared = 0;
  #lineX = 0;
  #notice = '';
  #until = 0;

  earned(c: Challenge) {
    const n = this.#best[`base:${c.name}`];
    return n !== undefined && won(c, n);
  }

  show(c: Challenge) {
    const n = this.#best[`base:${c.name}`];
    this.#notice = `${c.name} · ${n === undefined ? 'No mark yet' : 'Best ' + display(c, n)} · Gold at ${display(c, target(c))}`;
    this.#until = this.#time + 3;
  }

  #finish(c: Challenge, n: number) {
    const key = `base:${c.name}`;
    const previous = this.#best[key];
    const improved = previous === undefined || (c === pumpRun ? n < previous : n > previous);
    if (improved) {
      const career = loadCareer();
      career.best[key] = n;
      this.#best = career.best;
      saveCareer(career);
      this.revision++;
    }
    this.#notice = `${c.name} · ${display(c, n)}${won(c, n) ? ' · Gold pennant!' : ''}${improved ? ' · New best' : ` · Best ${display(c, previous)}`}`;
    this.#until = this.#time + 3;
  }

  tick(t: number, x: number, z: number, ground: boolean, grinding: boolean) {
    const prevZ = this.#z;
    const reset = t < this.#time || Math.hypot(x - this.#x, z - prevZ) > 2.5;
    if (reset) {
      this.#gate = -1;
      this.#grind = this.#flight = undefined;
      this.#cleared = this.#until = 0;
    } else if (!ground && this.#ground && z > 45) {
      this.#flight = { x: this.#x, z: prevZ, start: this.#time };
    }
    this.#ground = ground;
    this.#time = t;
    this.#x = x;
    this.#z = z;
    if (z < 0) return '';

    let prompt = '';
    if (!baseTerrain.pump(x, z)) this.#gate = -1;
    else {
      if (!reset && Math.abs(x) < 5.5 && prevZ < 66 && z >= 66) {
        if (this.#gate === pumpGates.length) this.#finish(pumpRun, t - this.#start);
        this.#gate = 0;
        this.#start = t;
      }
      const gate = pumpGates[this.#gate];
      if (gate && Math.hypot(x - gate[0], z - gate[1]) < 6) this.#gate++;
      if (this.#gate >= 0) prompt = `${(t - this.#start).toFixed(1)} s / 20 · ${this.#gate}/${pumpGates.length} gates · Shift on downslopes`;
    }
    if (grinding) {
      this.#grind ??= z;
      prompt = `${LOCAL_NAMES.Technician}: Hold it! ${Math.abs(z - this.#grind).toFixed(1)} / 6 m`;
    } else if (this.#grind !== undefined) {
      // Use the last contact, not the distance after hopping off the rail.
      const distance = Math.abs(prevZ - this.#grind);
      if (distance > .1) this.#finish(street, distance);
      this.#grind = undefined;
    }
    const flight = this.#flight;
    if (ground) this.#flight = undefined;
    if (Math.abs(x - this.#lineX) > 5 || z < prevZ || z < 56) this.#cleared = 0;
    if (ground && flight) {
      if (baseSafe(x, z) && Math.abs(flight.x - x) < 8 && Math.abs(flight.z - practiceLip) < 3) {
        this.#finish(practice[x < 77 ? 0 : 1]!, t - flight.start);
      }
      for (const line of dirt) {
        if (Math.abs(x - line.x) > 4 || Math.abs(flight.x - line.x) > 4) continue;
        const i = lips.findIndex(lip => Math.abs(lip - flight.z) <= 2);
        if (i < 0) continue;
        const distance = z - lips[i]!;
        const clear = distance >= line.gap && distance < 16;
        this.#lineX = line.x;
        this.#cleared = clear ? (this.#cleared === i ? i + 1 : 1) : 0;
        if (clear) this.#finish(line, this.#cleared);
        else {
          this.#notice = `${LOCAL_NAMES.Sender}: Short! Pedal in and pop at the stripe.`;
          this.#until = t + 1.8;
        }
      }
    }
    if (t < this.#until) return this.#notice;
    if (prompt) return prompt;
    if (z > 44 && z < 130) {
      if (x < -32) return z < 80 ? `${LOCAL_NAMES.Technician}: Space before the rail. Grind 6 m!` : 'Twin bowls · Carve the walls or pop over the spine';
      if (x < 10) return `${LOCAL_NAMES.Local}: One lap under 20 s? Start at the checks, turn right.`;
      if (x < 60) return `${LOCAL_NAMES.Sender}: Clear three in a row. Space at the lip!`;
      return `${LOCAL_NAMES.Stylist}: Give me a second of air. Space to pop, hold F for a table!`;
    }
    return '';
  }
}
