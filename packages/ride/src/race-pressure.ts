import { linesFor } from './lines.ts';
import { enhanced } from './pressure.ts';
import type { Run } from './run.ts';

interface Sector {
  name: string;
  x0: number;
  x1: number;
  d: number;
  entry?: number;
  start?: number;
  crashes?: number;
  sampled?: boolean;
  triple?: boolean;
}
interface Gate {
  x: number;
  section?: number;
  sector?: Sector;
  rider?: number;
  ghost?: number;
}

function delta(seconds: number): string {
  return Math.abs(seconds) < .005 ? '0.00 s' : `${seconds > 0 ? '+' : ''}${seconds.toFixed(2)} s`;
}

/** First passage only: a remount costs time at future gates, never rewrites history. */
export class RacePressure {
  run?: Run;
  ghost?: Run;
  split?: number;
  sector?: number;
  cue = '';
  result = '';
  lead = '';
  pass = 0;
  #order = 0;
  #rank = 0;
  #riderGate = 0;
  #ghostGate = 0;
  #passUntil = 0;
  #sectorUntil = 0;
  #metres = 0;
  #target?: Sector;
  #gap = NaN;
  #next = 0;
  #gates: Gate[] = [];
  #lines: Sector[] = [];
  #splitLabel = '';
  // Only the current course and setup, in this tab. No forecast until the rider
  // has actually ridden both routes without crashing between the same gates.
  #course?: Run['course'];
  #condition?: Run['condition'];
  #setup?: Run['setup'];
  readonly #best = new Map<string, { main: number; alternate: number }>();

  reset() {
    this.run = this.ghost = undefined;
    this.split = this.sector = undefined;
    this.cue = this.result = this.lead = this.#splitLabel = '';
    this.#order = this.pass = this.#passUntil = this.#sectorUntil = this.#metres = this.#next = 0;
    this.#rank = this.#riderGate = this.#ghostGate = 0;
    this.#gap = NaN;
    this.#target = undefined;
    this.#gates.length = this.#lines.length = 0;
  }

  #start(run: Run, ghost?: Run) {
    this.reset();
    this.run = run;
    this.ghost = ghost;
    const trail = run.rush!.trail;
    if (this.#course !== run.course || this.#condition !== run.condition || this.#setup !== run.setup) {
      this.#best.clear();
      this.#course = run.course;
      this.#condition = run.condition;
      this.#setup = run.setup;
    }
    for (const { name, x0, x1, d, kind } of linesFor(trail, run.course.plan))
      this.#lines.push({ name, x0, x1, d, triple: kind === 'triple' });
    const secret = trail.secret;
    if (secret) this.#lines.push({ ...secret, d: secret.side });
    this.#lines.sort((a, b) => a.x0 - b.x0);
    for (const line of this.#lines) line.sampled = run.bike.x > line.x0;
    if (!ghost) return;
    const sections = run.course.stretches[0]!.sections;
    for (let i = 1; i < sections.length; i++) this.#gates.push({ x: sections[i]!.x0, section: i });
    for (const sector of this.#lines) this.#gates.push({ x: sector.x0, sector }, { x: sector.x1, sector });
    this.#gates.sort((a, b) => a.x - b.x);
    // A comparison attached mid-ride has no samples for earlier crossings.
    const start = Math.max(run.bike.x, ghost.bike.x);
    while (this.#next < this.#gates.length && this.#gates[this.#next]!.x < start) this.#next++;
    this.#riderGate = this.#ghostGate = this.#next;
  }

  #sample(line: Sector, run: Run): void {
    const { bike, rush, crashes } = run;
    if (line.start === undefined) {
      line.start = bike.time;
      line.crashes = crashes;
    }
    if (bike.x < line.x1) return;
    line.sampled = true;
    if (!rush || rush.wipeout || crashes !== line.crashes || rush.failedLine === line.name || rush.activeLine === line.name) return;
    const tookLine = rush.trail.secret?.name === line.name ? rush.secret :
      rush.completedLine === line.name || (line.triple && rush.completedLine === 'Clover triple');
    let best = this.#best.get(line.name);
    if (!best) this.#best.set(line.name, best = { main: Infinity, alternate: Infinity });
    const route = tookLine ? 'alternate' : 'main';
    best[route] = Math.min(best[route], bike.time - line.start);
  }

  tick(run: Run, ghost?: Run) {
    if (!enhanced || !run.rush || run.practice || run.party || run.event || run.over || (run.activity && run.activity.kind !== 'living')) {
      if (this.run) this.reset();
      return;
    }
    if (ghost && (ghost.course !== run.course || ghost.condition !== run.condition || ghost.practice || ghost.dead)) ghost = undefined;
    if (this.run !== run || this.ghost !== ghost) this.#start(run, ghost);
    const { x, time } = run.bike;
    let metres = 0;
    for (let i = 0; i < this.#lines.length; i++) {
      const line = this.#lines[i]!;
      if (line.x0 <= x) {
        if (!line.sampled) this.#sample(line, run);
        continue;
      }
      if (line.x0 - x <= 40) {
        metres = Math.ceil(line.x0 - x);
        if (line !== this.#target || metres !== this.#metres) {
          this.#target = line;
          const best = this.#best.get(line.name);
          const side = line.d < 0 ? 'LEFT' : 'RIGHT';
          this.cue = best && Number.isFinite(best.main + best.alternate)
            ? `${side} ${metres} m · ${delta(best.alternate - best.main)} vs main`
            : `RISK · ${line.name} ${side} · ${metres} m`;
        }
      }
      break;
    }
    if (!metres) this.cue = '';
    this.#metres = metres;
    if (!ghost) {
      if (!run.rivals.length) return;
      const rank = run.rank;
      if (this.#rank && rank !== this.#rank) {
        this.pass = Math.sign(this.#rank - rank);
        this.#passUntil = time + 1.2;
        this.lead = `${this.pass > 0 ? 'UP TO' : 'DOWN TO'} P${rank}`;
      }
      this.#rank = rank;
      if (time >= this.#passUntil) {
        this.pass = 0;
        this.lead = rank === 1 ? 'LEADING' : '';
      }
      return;
    }
    const other = ghost.bike;
    const gap = x - other.x;
    const order = ghost.over ? -1 : gap > .5 ? 1 : gap < -.5 ? -1 : 0;
    if (order && this.#order && order !== this.#order) {
      this.pass = order;
      this.#passUntil = time + 1.2;
    }
    if (order) this.#order = order;
    const rounded = ghost.over ? -Infinity : Math.round(gap * 10);
    if (rounded !== this.#gap || (this.pass && time >= this.#passUntil)) {
      this.#gap = rounded;
      if (time >= this.#passUntil || gap * this.pass < 0) this.pass = 0;
      this.lead = ghost.over ? 'GHOST FINISHED' : this.pass > 0 ? 'PASSED GHOST' : this.pass < 0 ? 'GHOST PASSED' : !rounded ? 'LEVEL · GHOST' :
        `${rounded > 0 ? 'LEAD' : 'TRAIL'} GHOST ${(Math.abs(rounded) / 10).toFixed(1)} m`;
    }
    // The leader can cross several gates before the other bike reaches the first.
    while (this.#riderGate < this.#gates.length && x >= this.#gates[this.#riderGate]!.x)
      this.#gates[this.#riderGate++]!.rider = time;
    while (this.#ghostGate < this.#gates.length && other.x >= this.#gates[this.#ghostGate]!.x)
      this.#gates[this.#ghostGate++]!.ghost = other.time;
    while (this.#next < this.#riderGate && this.#next < this.#ghostGate) {
      const gate = this.#gates[this.#next++]!;
      const diff = gate.rider! - gate.ghost!;
      const line = gate.sector;
      if (!line) {
        this.split = diff;
        this.#splitLabel = `SPLIT ${gate.section}  ${delta(diff)}`;
      } else if (gate.x === line.x0) line.entry = diff;
      else if (line.entry !== undefined) {
        // Compare the same stretch even if one rider chose the safe route.
        this.sector = diff - line.entry;
        this.result = `${line.name} sector  ${delta(this.sector)}`;
        this.#sectorUntil = time + 2.5;
      }
    }
    if (time >= this.#sectorUntil) {
      this.sector = undefined;
      this.result = this.#splitLabel;
    }
  }
}
