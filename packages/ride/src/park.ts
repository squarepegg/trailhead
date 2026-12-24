import { Demo, hash32, type ProjectView } from '@viz/core';
import { type LineJump } from './aline.ts';
import type { TrailLine } from './lines.ts';
import { PARK_LINE, ParkLineBuilder, type ParkLine } from './parkline.ts';
import * as C from './chunks.ts';
import { DEMO_NOW, MAP, type Course, type Section, type SectionKind, type Stretch } from './course.ts';
import { Bike, NO_INPUT, TUNING } from './bike.ts';
import { Ground, PathBuilder, type Feature } from './ground.ts';
import { Plan } from './plan.ts';
import { A_LINE_RUSH } from './rush.ts';
import { B_LINE, CRANK_IT_UP, DEADFALL, DIRT_MERCHANT, GAUNTLET, MEADOW_RUN } from './downhill.ts';
import { WEAVES, type Track } from './tread.ts';
import { CREW } from './rivals.ts';
import { LONG_RIDES } from './long-rides.ts';
import { NATURAL_RIDES } from './natural-rides.ts';
import { KNIFE_EDGE } from './knife-edge.ts';
import { EXTREME_RIDES } from './extreme-rides.ts';
import { RIOT } from './riot.ts';
import { ROCK_LAB } from './rock-lab.ts';
import { forkCourse } from './forks.ts';
import type { Difficulty } from './mountain.ts';
import { wildCourse, type Wild } from './wild.ts';

/**
 * A bike park: trails modelled on real Whistler Bike Park lines, each its own course with its own grade, style and features. The
 * numbers each one is modelled on are Trailforks' (`real`), read 2026-12-13. A game trail drops more than the real one: the game's air
 * drag is about twice a real rider's, so it takes more fall to carry the same speed. `park.test.ts` holds each trail to its grade.
 */
export type TrailGrade = Stretch['rating'];

/** What a trail is like on the mountain: Trailforks' numbers for the section it is modelled on. */
export interface RealTrail {
  /** Metres along the trail, metres of descent, average and steepest grade (rise over run, as a fraction). */
  length: number;
  drop: number;
  avg: number;
  max: number;
  /** What Trailforks lists on it. */
  features: string;
  /** The Trailforks page. */
  source: string;
}

export interface Trail {
  id: string;
  name: string;
  grade: TrailGrade;
  /** Downhill races use steering and tyre contact; the replica park stays side-on. */
  downhill?: boolean;
  track?: Track;
  wild?: Wild;
  secret?: { name: string; x0: number; x1: number; side: number; offset: number };
  /** A marked fast line beside the rideable main tread, with a shared practice run-in. */
  choice?: { line: TrailLine; approach: number; safe: string };
  /** What riding it is about, for the chooser. */
  about: string;
  real: RealTrail | null;
  /** `PARK_LINE` values for this trail's jumps (the rest are `PARK_LINE`'s). */
  line: Partial<ParkLine>;
  /**
   * Whether the line's reference rider brakes (before a kick-up it comes into too fast, and to each tech feature's `limit`). Without, a
   * jump that comes in fast gets a flat run-up to shed speed: forgiving, a blue. With, the trail stays steep and speed is the rider's job.
   */
  brake: boolean;
  /** The trail's colour in the world (tint, ghost). */
  hue: number;
  build: (t: TrailBuilder) => void;
}

const BRAKE = { ...NO_INPUT, brake: true };
const PEDAL = { ...NO_INPUT, pedal: true };

/** Speed the trail's reference rider starts at, at the gate. */
export const GATE_SPEED = 12;

/** Draws a trail: a line builder for its jumps and faces, and tech features drawn straight onto the path. */
export class TrailBuilder {
  readonly p: PathBuilder;
  readonly L: ParkLineBuilder;
  readonly sections: (Section & { label: string })[] = [];
  /** Slope the cursor is on (rise over run; downhill is negative). */
  m: number;
  readonly #seed: number;
  #n = 0;

  constructor(p: PathBuilder, line: ParkLine, brake: boolean, seed: number) {
    this.p = p;
    this.m = p.slope;
    this.L = new ParkLineBuilder(p, GATE_SPEED, undefined, line, { brake });
    this.#seed = seed;
  }

  /** 0..1, the same for the same trail every build. */
  rnd(): number {
    return hash32(`${this.#seed}:${this.#n++}`) / 4294967296;
  }

  /** A named part of the trail: its grade is what it actually drops over its length. */
  section(kind: Exclude<SectionKind, 'drop-in'> | 'drop-in', label: string, build: () => void): void {
    const x0 = this.p.x;
    const y0 = this.p.y;
    build();
    this.sections.push({ kind, x0, x1: this.p.x, grade: (y0 - this.p.y) / (this.p.x - x0), label });
  }

  /** Ease onto slope `m` over `blend` metres (a rollover or a compression), then `len` metres straight on it. */
  go(m: number, len: number, blend = 6): void {
    const p = this.p;
    if (Math.abs(m - this.m) > 1e-3) p.blendTo(blend, m, this.m);
    p.line(p.x + len, p.y + m * len);
    this.m = m;
  }

  /** Through a compression to flat, the bottom a kick-up rises from. */
  bottom(w = 6): void {
    const p = this.p;
    if (this.m < -0.01) p.spline([[p.x, p.y, this.m], [p.x + w, p.y + (this.m * w) / 2, 0]]);
    else if (this.m > 0.01) p.blendTo(w, 0, this.m);
    this.m = 0;
  }

  /** The line's roll-in: over the crest and down `PARK_LINE.rollIn` into the first compression. */
  rollIn(): void {
    this.p.slope = this.m;
    this.L.rollIn();
    this.m = 0;
  }

  /** One of the line's measured jumps (`ParkLineBuilder.jump`), from the bottom of a compression. */
  jump(...kinds: LineJump[]): void {
    for (const k of kinds) {
      this.bottom();
      this.L.jump(k);
      this.m = 0;
    }
  }

  /** A flatter turn with a berm, then a face down into the next compression. */
  berm(len?: number, grade?: number): void {
    this.bottom();
    this.L.berm(len, grade === undefined ? undefined : -grade);
    this.m = 0;
  }

  /** Over a rollover sized for the speed here onto a face of slope `m`, down `len` metres of it, and through a compression. */
  face(m: number, len: number): void {
    this.L.face(m, len, this.m);
    this.m = 0;
  }

  /**
   * A steep chute: a short, sharp roll onto slope `m`, `len` metres of it, dirt or bare rock. `limit` is the speed to come in at:
   * on rock the brakes barely bite (`TUNING.rockGrip`), so what you bring in is what you leave with, and more.
   */
  chute(m: number, len: number, rock = false, blend = 3): void {
    const x0 = this.p.x;
    this.go(m, len, blend);
    if (rock) this.p.rocks.push({ x0: x0 + 1, x1: this.p.x });
    this.#measured({ kind: 'chute', x0, x1: this.p.x });
  }

  /**
   * Roots across the line for `len` metres on the slope here, about `gap` apart: each a ridge `h` high with a steep face uphill and the
   * trail a step lower behind it. Slow, you roll them; fast, each one kicks you off the ground and the next lands you hard.
   */
  roots(len: number, h: number, gap: number): void {
    const p = this.p;
    const m = this.m;
    const x0 = p.x;
    while (p.x < x0 + len) {
      const run = gap * (0.6 + 0.8 * this.rnd());
      p.line(p.x + run, p.y + m * run);
      const x = p.x;
      const y = p.y;
      const k = h * (0.6 + 0.7 * this.rnd());
      for (const [dx, f] of [[0.1, 0.55], [0.22, 0.95], [0.32, 1], [0.45, 0.7], [0.6, 0.1], [0.75, -0.25]] as const) p.line(x + dx, y + m * dx + k * f);
    }
    p.line(p.x + 2, p.y + 2 * m);
    this.#measured({ kind: 'roots', x0, x1: p.x });
  }

  /**
   * A rock garden: `n` blocks of bare rock down the slope here. Each is a rounded lip `rise` high, a step of `drop` (give or take a
   * third) and a flat pad `pad` metres long to land on. Slow, you roll off each step onto its pad; fast, a lip throws you past the pad
   * onto the face of the next block. The brakes barely bite on rock (`TUNING.rockGrip`): be at its limit before the first block.
   */
  garden(n: number, rise: number, drop: number, pad: number): void {
    const p = this.p;
    const m = this.m;
    const x0 = p.x;
    p.line(p.x + 2, p.y + 2 * m);
    for (let i = 0; i < n; i++) {
      const r = rise * (0.6 + 0.8 * this.rnd());
      const d = drop * (0.7 + 0.6 * this.rnd());
      const w = pad * (0.8 + 0.4 * this.rnd());
      p.spline([[p.x, p.y, m * 0.3], [p.x + 1.4 * r + 0.4, p.y + r, 0.5]]);
      p.line(p.x + 0.2, p.y);
      p.line(p.x + d / 4, p.y - d);
      p.line(p.x + w, p.y + m * 0.3 * w);
    }
    p.line(p.x + 3, p.y + 3 * m * 0.5);
    p.rocks.push({ x0, x1: p.x });
    this.#measured({ kind: 'garden', x0, x1: p.x });
    this.m = m * 0.5;
  }

  /** A ledge: a short flat top, a near-vertical face `h` metres down, onto a landing of slope `land` for `len` metres. Rock. */
  ledge(h: number, land: number, len: number): void {
    const p = this.p;
    const x0 = p.x;
    p.blendTo(2, -0.05, this.m);
    p.line(p.x + 1.5, p.y - 0.08);
    const lip = p.x;
    p.line(p.x + h / 4, p.y - h);
    const foot = p.x;
    p.line(p.x + 1, p.y + land);
    p.line(p.x + len, p.y + land * len);
    this.m = land;
    p.rocks.push({ x0, x1: foot + 1 });
    this.#measured({ kind: 'ledge', x0, x1: p.x, lip, zone: { x0: foot + 1, x1: p.x } });
  }

  /**
   * A wooden bridge over a gully: a deck from the ground here, `len` metres at the slope here, over a ditch that falls away under it,
   * ending `h` metres above the trail: a drop off its end onto a landing of slope `land`.
   */
  bridge(len: number, h: number, land: number): void {
    const p = this.p;
    const m = this.m;
    const x0 = p.x;
    const y0 = p.y;
    const xs: number[] = [];
    const ys: number[] = [];
    for (let u = 0; u <= len + 1e-9; u += 0.5) {
      xs.push(x0 + u);
      ys.push(y0 + m * u);
    }
    p.decks.push({ xs, ys });
    // The gully under the deck, and the trail coming out of it `h` under the deck's end.
    const ye = y0 + m * len - h;
    p.spline([[x0, y0, m], [x0 + len * 0.45, Math.min(y0 + m * len * 0.45, ye) - 2.5, 0], [x0 + len + 0.5, ye, land]]);
    p.line(p.x + 8, p.y + land * 8);
    this.m = land;
    this.#measured({ kind: 'bridge', x0, x1: p.x, lip: x0 + len, zone: { x0: x0 + len + 1, x1: p.x } });
  }

  /**
   * Measure a tech feature's limit (`Feature.limit`) and add it: the speeds a rider can enter it at and come out on two wheels, riding
   * in from up to 15 m before it at that speed and braking whenever over it. The limit is near the top of the widest such window, 1 m/s
   * under. A feature no speed gets through is a broken trail: building it throws.
   */
  #measured(f: Feature): void {
    const ok = this.window(f);
    let best: [number, number] | null = null;
    let from: number | null = null;
    for (let i = 0; i <= ok.length; i++) {
      if (i < ok.length && ok[i]!.ok) from ??= ok[i]!.v;
      else if (from !== null) {
        const to = ok[i - 1]!.v;
        if (!best || to - from > best[1] - best[0]) best = [from, to];
        from = null;
      }
    }
    if (!best) throw new Error(`${f.kind} at x=${f.x0.toFixed(0)} cannot be ridden at any speed`);
    f.limit = Math.max(best[0], best[1] - 1);
    f.window = best;
    this.p.features.push(f);
  }

  /** For each entry speed from 1.5 to 20 m/s in halves: whether a rider holding it gets through `f` (see `#measured`). */
  window(f: Feature): { v: number; ok: boolean; why: string }[] {
    const p = this.p;
    const m = this.m;
    const g = new Ground([...p.xs, p.x + 60], [...p.ys, p.y + 60 * m], p.pits, p.decks, p.rocks, p.cases);
    const before = p.features.filter((o) => o.x1 <= f.x0).reduce((a, o) => Math.max(a, o.x1), -Infinity);
    const start = Math.max(f.x0 - 15, before + 1, p.xs[0]! + 1);
    const out: { v: number; ok: boolean; why: string }[] = [];
    for (let v = 1.5; v <= 20; v += 0.5) {
      const b = new Bike(g, { ...TUNING }, start, v);
      let slow = 0;
      let why = '';
      for (let i = 0; i < 120 * 30; i++) {
        b.step(b.speed > v + 0.3 ? BRAKE : PEDAL);
        slow = b.speed < 1 ? slow + 1 / 120 : 0;
        if (b.crashed) why = b.crashCause ?? 'crash';
        else if (b.y < g.height(b.x) - 10 || (b.y < g.line(b.x) - 3.5 && g.pits.some((q) => b.x > q.x0 && b.x < q.x1))) why = 'fell';
        else if (slow > 1.5) why = 'stalled';
        if (why || (b.x > f.x1 + 6 && b.grounded)) break;
      }
      out.push({ v, ok: !why && b.x > f.x1, why });
    }
    return out;
  }

  /** A wood or dirt chunk from `chunks.ts` on the slope here (they start and end on `p.slope`). */
  chunk(fn: (p: PathBuilder) => void, measure = false): void {
    this.p.slope = this.m;
    const n = this.p.features.length;
    fn(this.p);
    if (measure) for (const f of this.p.features.splice(n)) this.#measured(f);
    this.m = this.p.slope;
  }
}

/** Which ride style a trail's stretch reports, for the renderers that key on it. */
const STYLE: Record<TrailGrade, Stretch['style']> = { green: 'flow', blue: 'flow', black: 'send', 'double-black': 'tech', pro: 'send' };

/** A solo skills line, separate from the nine mountain replicas. */
export const HIGH_ROAD: Trail = {
  id: 'high-road', name: 'High Road', grade: 'black', real: null,
  about: 'Hop onto three raised decks and land their drops cleanly.',
  line: {}, brake: false, hue: 36,
  build(t) {
    for (const [label, grade] of [['Warm-up', 0.09], ['Step it up', 0.14], ['Last chance', 0.2]] as const) {
      t.section('flow', label, () => {
        t.go(-grade, 38, 12);
        t.chunk(C.fork);
      });
    }
  },
};

export const DOWNHILL: readonly Trail[] = [MEADOW_RUN, CRANK_IT_UP, B_LINE, A_LINE_RUSH, DIRT_MERCHANT, DEADFALL, GAUNTLET];
export const RIDES: readonly Trail[] = [...LONG_RIDES, ...NATURAL_RIDES, KNIFE_EDGE, ...EXTREME_RIDES, RIOT, ...DOWNHILL, ROCK_LAB];

export const TRAILS: readonly (Trail & { real: RealTrail; grade: Exclude<TrailGrade, 'green'> })[] = [
  {
    id: 'crank-it-up',
    name: 'Crank It Up',
    grade: 'blue',
    about: 'Wide berms, rollable tables and a wallride. Smooth and forgiving: you can case anything.',
    real: { length: 1193, drop: 106, avg: 0.079, max: 0.305, features: 'berms, jumps, wallride', source: 'https://www.trailforks.com/trails/crank-it-up-upper/' },
    line: { lipSpeed: 9, minRise: 0.5, maxRise: 1.2, climb: 0.08, short: 3, long: 3.5, rollIn: 0.3, rollInLen: 10, maxLand: 0.4, stepDrop: 1, face: 0.3, faceLen: 8, bermLen: 24, bermGrade: 0.05 },
    brake: false,
    hue: 210,
    build: (t) => {
      t.section('drop-in', 'Start gate', () => t.rollIn());
      t.section('flow', 'Upper berms', () => {
        t.jump('table', 'table');
        for (let i = 0; i < 2; i++) {
          t.berm();
          t.jump('table', 'table');
        }
      });
      t.section('flow', 'Wallride', () => {
        t.berm();
        t.go(-0.08, 6);
        t.chunk(C.wallride);
        t.face(-0.3, 8);
      });
      t.section('send', 'Lower tables', () => {
        t.jump('table', 'table');
        t.berm();
        t.jump('table', 'table', 'stepdown');
        t.berm();
        t.jump('table', 'table');
      });
    },
  },
  {
    id: 'b-line',
    name: 'B-Line',
    grade: 'blue',
    about: 'Steeper than Crank It Up, with small tables, rollers to pump and rock rolls. No gaps.',
    real: { length: 1195, drop: 140, avg: 0.109, max: 0.394, features: 'berms, small tables, rock sections, no gaps', source: 'https://www.trailforks.com/trails/bline-upper/' },
    line: { lipSpeed: 9.5, minRise: 0.5, maxRise: 1.5, climb: 0.1, short: 3, long: 3.5, rollIn: 0.4, rollInLen: 10, maxLand: 0.45, stepDrop: 1, face: 0.35, faceLen: 10, bermLen: 22, bermGrade: 0.05, rockFace: 0.45, rockLen: 6 },
    brake: false,
    hue: 200,
    build: (t) => {
      t.section('drop-in', 'Start gate', () => t.rollIn());
      t.section('flow', 'Tables', () => {
        t.jump('table', 'table');
        t.berm();
        t.jump('table', 'table', 'table');
      });
      t.section('pump', 'Rollers', () => {
        t.berm();
        t.go(-0.12, 4);
        t.chunk((p) => C.rollers(p, 4, 12, 0.7));
        t.face(-0.35, 10);
      });
      t.section('tech', 'Rock rolls', () => {
        t.jump('rockroll', 'table');
        t.berm();
        t.jump('rockroll', 'table');
      });
      t.section('send', 'Lower tables', () => {
        t.berm();
        t.jump('table', 'table', 'stepdown');
      });
    },
  },
  {
    id: 'a-line',
    name: 'A-Line',
    grade: 'black',
    about: 'The jump line: big tables and step-downs one after another, a rock roll, berms between sets. Hold your speed and send it.',
    real: { length: 1171, drop: 138, avg: 0.118, max: 0.302, features: 'tables, step-downs, rock roll, drop, berms', source: 'https://www.trailforks.com/trails/aline-upper/' },
    line: { lipSpeed: 12, maxRise: 4, climb: 0.15, long: 1.8, bermLen: 20, bermGrade: 0.03, face: 0.45 },
    brake: false,
    hue: 20,
    build: (t) => {
      t.section('drop-in', 'Roll-in', () => t.rollIn());
      t.section('send', 'Upper tables', () => {
        t.jump('table', 'table', 'table', 'stepdown');
      });
      t.section('send', 'Rock roll', () => {
        t.berm();
        t.jump('rockroll', 'table', 'table');
      });
      t.section('send', 'Middle', () => {
        t.berm();
        t.jump('table', 'stepdown', 'table', 'drop');
      });
      t.section('send', 'Lower tables', () => {
        t.berm();
        t.jump('table', 'table', 'stepdown', 'table');
      });
    },
  },
  {
    id: 'freight-train',
    name: 'Freight Train',
    grade: 'black',
    about: 'Bigger and faster than A-Line: huge tables, a bridge drop, a wallride and step-downs. Brake to the speed each lip is built for.',
    real: { length: 910, drop: 100, avg: 0.109, max: 0.262, features: 'tables, step-ups and step-downs, berms, drops, wallrides, bridges', source: 'https://www.trailforks.com/trails/freight-train-upper/' },
    line: { lipSpeed: 14, maxRise: 2.5, short: 1, long: 1.2, landLen: 3, compress: 5, bermLen: 20, bermGrade: 0.03, face: 0.45 },
    brake: true,
    hue: 0,
    build: (t) => {
      t.section('drop-in', 'Roll-in', () => t.rollIn());
      t.section('send', 'Tables', () => {
        t.jump('table', 'table', 'stepdown');
      });
      t.section('flow', 'Wood', () => {
        t.berm();
        t.go(-0.1, 6);
        t.bridge(18, 1.5, -0.4);
        t.go(-0.08, 6, 6);
        t.chunk(C.wallride);
        t.face(-0.45, 10);
      });
      t.section('send', 'Drops', () => {
        t.jump('drop');
        t.face(-0.55, 8);
        t.jump('table');
        t.face(-0.55, 8);
        t.jump('stepdown');
      });
      t.section('send', 'Lower tables', () => {
        t.berm();
        t.jump('table', 'table');
        t.face(-0.55, 8);
        t.jump('table', 'stepdown');
      });
    },
  },
  {
    id: 'duffman',
    name: 'Duffman',
    grade: 'black',
    about: 'Short, steep and rooty: a chute, root sections, a rock face and a bridge. Slow down before the roots and pick your line.',
    real: { length: 323, drop: 52, avg: 0.155, max: 0.407, features: 'roots, rocks, bridges, rock face, steep', source: 'https://www.trailforks.com/trails/duffman-upper/' },
    line: { lipSpeed: 11, maxRise: 3 },
    brake: true,
    hue: 120,
    build: (t) => {
      t.section('drop-in', 'Chute', () => {
        t.go(-0.12, 6);
        t.chute(-0.45, 14);
        t.go(-0.2, 8, 6);
      });
      t.section('tech', 'Roots', () => {
        t.roots(30, 0.22, 2);
        t.go(-0.28, 6, 4);
        t.roots(24, 0.25, 1.8);
      });
      t.section('tech', 'Rock face', () => {
        t.go(-0.15, 6, 6);
        t.chute(-0.55, 10, true);
        t.go(-0.12, 12, 6);
        t.bridge(14, 1, -0.35);
      });
      t.section('tech', 'Lower roots', () => {
        t.go(-0.25, 10, 4);
        t.roots(30, 0.22, 2);
        t.chute(-0.4, 12);
        t.go(-0.2, 10, 6);
        t.roots(20, 0.2, 2.5);
      });
    },
  },
  {
    id: 'dirt-merchant',
    name: 'Dirt Merchant',
    grade: 'double-black',
    about: 'A steep drop-in, then step-downs, drops and gaps over deep pits. Short and you are in the pit; too fast and you land on flat.',
    real: { length: 497, drop: 54, avg: 0.102, max: 0.322, features: 'drop-in, step-downs, 3 to 5 ft drops, gaps, big hip', source: 'https://www.trailforks.com/trails/dirt-merchant/' },
    line: { lipSpeed: 13.5, maxRise: 2.5, short: 1, long: 1, landLen: 2, compress: 5, pit: 7, rollIn: 0.65, rollInLen: 14, stepDrop: 2.5, bermLen: 22, bermGrade: 0.03 },
    brake: true,
    hue: 30,
    build: (t) => {
      t.section('drop-in', 'Drop-in', () => t.rollIn());
      t.section('send', 'Step-downs', () => {
        t.jump('stepdown', 'stepdown', 'drop');
      });
      t.section('send', 'Gaps', () => {
        t.berm();
        t.jump('gap', 'gap', 'stepdown', 'gap');
      });
      t.section('send', 'Drops', () => {
        t.berm();
        t.jump('drop', 'gap', 'drop', 'stepdown');
      });
    },
  },
  {
    id: 'joyride',
    name: 'Joyride',
    grade: 'double-black',
    about: 'Freeride: a rock slab, a ledge drop, a skinny, a wallride, jumps, then a rock face over 60% into a rock garden.',
    real: { length: 468, drop: 94, avg: 0.198, max: 0.515, features: 'rock slabs, rock face, wood features, drops, jumps, wallride', source: 'https://www.trailforks.com/trails/upper-joyride/' },
    line: { lipSpeed: 12, maxRise: 3, short: 1, long: 1.6, pit: 6, stepDrop: 2.5, face: 0.5 },
    brake: true,
    hue: 280,
    build: (t) => {
      t.section('drop-in', 'Rock slab', () => {
        t.go(-0.15, 6);
        t.chute(-0.55, 16, true);
        t.go(-0.15, 10, 6);
      });
      t.section('tech', 'Ledge', () => {
        t.ledge(2.5, -0.5, 6);
        t.go(-0.12, 10, 6);
      });
      t.section('flow', 'Wood', () => {
        t.chunk((p) => C.skinny(p, 12, 1.8), true);
        t.go(-0.08, 6, 6);
        t.chunk(C.wallride);
        t.face(-0.5, 8);
      });
      t.section('send', 'Jumps', () => {
        t.jump('stepdown', 'drop', 'gap');
      });
      t.section('tech', 'Rock face', () => {
        t.go(-0.2, 4, 6);
        t.chute(-0.65, 12, true, 2);
        t.go(-0.12, 12, 8);
        t.go(-0.4, 3, 4);
        t.garden(6, 0.5, 1.2, 3);
        t.go(-0.25, 6, 4);
      });
    },
  },
  {
    id: 'schleyer',
    name: 'Schleyer',
    grade: 'double-black',
    about: 'The steepest and roughest: roots, rock gardens, ledges, a rock face near 60%, a skinny and a bridge drop.',
    real: { length: 641, drop: 116, avg: 0.181, max: 0.599, features: 'rock garden, rock face, drops, skinny, bridge, roots', source: 'https://www.trailforks.com/trails/schleyer/' },
    line: { lipSpeed: 11, maxRise: 3, stepDrop: 2.5 },
    brake: true,
    hue: 100,
    build: (t) => {
      t.section('drop-in', 'Roots', () => {
        t.go(-0.25, 6);
        t.roots(36, 0.25, 1.8);
      });
      t.section('tech', 'Rock garden', () => {
        t.go(-0.4, 4, 4);
        t.garden(8, 0.5, 1.2, 3);
        t.go(-0.2, 8, 4);
        t.ledge(1.8, -0.5, 6);
        t.go(-0.15, 8, 6);
      });
      t.section('tech', 'Rock face', () => {
        t.chute(-0.62, 14, true, 2);
        t.go(-0.12, 14, 8);
        t.chunk((p) => C.skinny(p, 10, 1.5), true);
        t.go(-0.3, 6, 6);
        t.roots(30, 0.25, 1.8);
      });
      t.section('tech', 'Ledges', () => {
        t.ledge(1.5, -0.45, 6);
        t.go(-0.12, 8, 6);
        t.bridge(16, 1.5, -0.45);
        t.go(-0.15, 6, 6);
        t.ledge(2.2, -0.5, 6);
        t.go(-0.15, 8, 6);
      });
      t.section('tech', 'Lower garden', () => {
        t.go(-0.27, 14, 4);
        t.garden(8, 0.5, 1.2, 3);
        t.go(-0.3, 6, 4);
        t.roots(30, 0.25, 1.8);
        t.go(-0.35, 10, 4);
      });
    },
  },
  {
    id: 'crabapple',
    name: 'Crabapple Hits',
    grade: 'pro',
    about: 'The pro line: six huge gaps, the last about 20 metres. Each lip is built for one speed: brake to it or go home in the pit.',
    real: { length: 452, drop: 60, avg: 0.132, max: 0.368, features: 'all jumps, the biggest about 65 ft', source: 'https://www.trailforks.com/trails/crabapple-hits/' },
    line: { lipSpeed: 15, maxRise: 2.5, short: 1.6, long: 0.6, pit: 8, rollIn: 0.6, rollInLen: 22, tableDrop: 1, stepDrop: 3, landLen: 2, compress: 3 },
    brake: true,
    hue: 0,
    build: (t) => {
      t.section('drop-in', 'Roll-in', () => t.rollIn());
      // Each hit: a steep face down into the compression, a kick-up and a gap over a pit. Off the face you carry more speed than the lip
      // wants: brake to it in the compression, or you overshoot the landing into the next face.
      t.section('send', 'Hits', () => {
        for (const [v, k] of [[15, 'gap'], [15, 'gap'], [15.5, 'gap'], [16, 'gap'], [16, 'stepdown'], [16.5, 'gap']] as const) {
          t.L.L.lipSpeed = v;
          t.jump(k);
          t.face(-0.6, 8);
        }
      });
    },
  },
];

export function trailById(id: string | null | undefined): Trail | undefined {
  return id === HIGH_ROAD.id ? HIGH_ROAD : RIDES.find(t => t.id === id) ?? TRAILS.find(t => t.id === id);
}

/** Rival pace (heat) and the sign's rating by grade. */
const HEAT: Record<TrailGrade, number> = { green: 1, blue: 2, black: 5, 'double-black': 8, pro: 12 };

/** A trail's course: a short run to the gate, the trail, and a run-out. One stretch, its sections the trail's. */
export function buildTrail(trail: Trail, event?: Course['event'], difficulty: Difficulty = 'simulation'): Course {
  const p = new PathBuilder(-0.08);
  p.xs = [-60];
  p.ys = [60 * 0.08];
  p.line(0, 0);
  p.line(20, -20 * 0.08);
  const t = new TrailBuilder(p, { ...PARK_LINE, ...trail.line }, trail.brake, hash32(trail.id));
  const x0 = p.x;
  trail.build(t);
  if (trail.track?.slabs) p.rocks.push(...trail.track.slabs);
  t.section('finish', 'Run-out', () => {
    t.bottom();
    t.go(-0.04, 40);
  });
  const ground = new Ground(p.xs, p.ys, p.pits, p.decks, p.rocks, p.cases);
  const view: ProjectView = {
    path: `whistler/${trail.id}`,
    name: trail.name,
    firstSeen: DEMO_NOW,
    lastTouched: DEMO_NOW,
    url: trail.real?.source ?? `?trail=${trail.id}`,
    hue: trail.hue,
    size: 1,
    events: 0,
    stage: 'descent',
    progress: 0,
    heat: HEAT[trail.grade],
  };
  const sections = t.sections;
  const drop = (heightAt(p, x0) - heightAt(p, p.x)) / (p.x - x0);
  const steepest = maxPitch(ground, p.features, x0, p.x);
  const stretch: Stretch = {
    view,
    x0,
    x1: p.x,
    fresh: false,
    dormant: false,
    kickers: p.features.filter((f) => f.lip !== undefined).length,
    rolls: 0,
    rating: trail.grade,
    pitch: steepest,
    grade: drop,
    dropIn: 'steep',
    style: STYLE[trail.grade],
    extras: [],
    sections,
    trail,
  };
  // Respawn at the start of each section, at the speed the line was built for there (the reference rider's): a rider put back at a
  // standstill above a gap built for 15 m/s would only fall into it again.
  const racing = trail.downhill;
  const turns = racing ? p.features.filter(f => f.kind === 'berm') : p.features;
  // Restart before the braking bumps or on the berm exit, never at the foot of
  // a jump without its run-in. The park reference rider doesn't steer or scrub.
  const natural = trail.track?.natural;
  const roll = natural?.relief?.find(f => f.kind === 'rock');
  const checkpoints = trail.id === RIOT.id ? [0, 279, 427, 575, 700, 810, 1100, 1298, 1430, 1635, 1980, 2149, 2290] : racing
    ? [0, ...turns.flatMap(f => [f.x0 - (natural ? 20 : 12), f.x1]), ...roll ? [roll.x0 - 22] : []]
    : [0, ...sections.slice(1, -1).map((s) => s.x0)];
  const respawn = racing ? checkpoints.map((_, i) => natural && i % 2 ? 8 : GATE_SPEED)
    : [GATE_SPEED, ...t.L.speedsAt(checkpoints.slice(1)).map((v) => (Number.isFinite(v) ? v : GATE_SPEED))];
  // Keep the fixed demo heat ordering for the starting grid and classic repo riders.
  const size = racing ? CREW.length : MAP.maxStretches;
  // Nobody in the way while you read the rock.
  const field = trail.id === HIGH_ROAD.id || roll ? [] : new Demo(DEMO_NOW).snapshot(DEMO_NOW).sort((a, b) => b.lastTouched - a.lastTouched || a.name.localeCompare(b.name)).slice(0, size);
  if (racing) field.forEach((v, i) => {
    const { name, hue } = CREW[i]!;
    v.name = name;
    v.hue = hue;
  });
  // Only A-Line has the short, linked S-bends between the larger banks.
  const plan = new Plan(ground.length, turns, hash32(trail.id), trail.id === A_LINE_RUSH.id ? WEAVES : undefined, trail.track?.swing, natural?.turns);
  if (trail.wild && difficulty !== 'simulation') {
    trail = { ...trail, wild: wildCourse(trail.wild, difficulty, trail.grade, ground.length) };
  }
  const course: Course = { ground, stretches: [stretch], features: p.features, plan, checkpoints, respawn, trail, field, event };
  if (trail.id === RIOT.id) course.detour = forkCourse(course);
  return course;
}

/**
 * Steepest downhill pitch a rider rolls between x0 and x1, over any 10 m (about what a GPS trace like Trailforks' resolves). Spans a rider flies
 * (a pit, a jump from its lip to its landing, a ledge's face) are not pitches, so no window that touches one counts.
 */
export function maxPitch(g: Ground, features: readonly Feature[], x0: number, x1: number, over = 10): number {
  const air = [...g.pits, ...features.filter((f) => f.lip !== undefined && f.zone).map((f) => ({ x0: f.lip!, x1: f.zone!.x0 }))];
  let best = 0;
  for (let x = x0; x + over <= x1; x += 0.5) {
    if (air.some((a) => a.x0 < x + over && a.x1 > x)) continue;
    best = Math.max(best, (g.height(x) - g.height(x + over)) / over);
  }
  return best;
}

function heightAt(p: PathBuilder, x: number): number {
  let i = 0;
  while (i < p.xs.length - 2 && p.xs[i + 1]! < x) i++;
  const t = Math.min(1, Math.max(0, (x - p.xs[i]!) / (p.xs[i + 1]! - p.xs[i]!)));
  return p.ys[i]! + (p.ys[i + 1]! - p.ys[i]!) * t;
}

export type { Feature };
