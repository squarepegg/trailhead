import { DAY_MS, hash32, type ProjectView } from '@viz/core';
import { aLineRun, aLineSets, arrivalSpeed, LINE } from './aline.ts';
import * as C from './chunks.ts';
import { Ground, PathBuilder, type Feature } from './ground.ts';
import { Plan } from './plan.ts';
import { exp, log2 } from './fmath.ts';
import type { Trail } from './park.ts';

/** How repo fields become course. Every number here is a named mapping, not decoration. */
export const MAP = {
  /** events -> kickers in the jump train: 1 + floor(log2(1 + events) / 1.5), capped. */
  maxKickers: 3,
  /** age span (days between firstSeen and lastTouched) -> rollers: 1 + floor(sqrt(days) / 6), capped. They open the pump section, or the finish line on a run with none (send, woods). Old repos get long, easy flow. */
  maxRolls: 3,
  /** touched within this many days: the repo has a fresh line, a gap jump. */
  freshDays: 7,
  /** idle this long: dormant. A gentle drop-in, rollers and one small kicker only, so a quiet repo is mellow, never harder. */
  dormantDays: 60,
  /** Drop-in slope (rise over run, downhill) = run grade + 0.08 + 0.15 * (1 - exp(-heat / 6)): hot repos drop in steeper. Dormant ones use grade + `dormantPitch`. */
  pitchBase: 0.08,
  pitchRange: 0.15,
  dormantPitch: 0.05,
  heatScale: 6,
  /** Length of the steep face of a drop-in (m). */
  dropLen: 30,
  /** A lap is the most recently touched repos. With sections and the A-Line flow run a 6-repo lap is about 5 minutes (4 km on the demo). */
  maxStretches: 6,
  /** Heat at which a repo is hot: an extra tech feature, an extra send feature, an extra berm-and-table pair on a flow run. */
  threeFeatureHeat: 3,
  /** Run-in before the first repo. */
  startLen: 40,
} as const;

/** What a stretch is like to ride. Picked by a hash of the repo path: decoration, not repo data. */
export type Style = 'flow' | 'tech' | 'send' | 'woods';

/**
 * Baseline grade of a run (downhill rise over run, positive) by style; dormant repos get the mellow one whatever their style.
 * It is the baseline each section offsets from via SECTION_GRADE; a section's chunks sit on that sum and end on it. Mutable for `?tune` (R rebuilds the course).
 * Coasting top speed on each (measured, airDrag 0.6): 0.14 13.2 m/s, 0.16 14.1, 0.18 15.0, 0.20 15.8, 0.22 16.6.
 */
export const GRADE: Record<Style | 'dormant', number> = {
  flow: 0.18,
  tech: 0.21,
  send: 0.2,
  woods: 0.16,
  dormant: 0.14,
};

export interface Stretch {
  view: ProjectView;
  x0: number;
  x1: number;
  fresh: boolean;
  dormant: boolean;
  kickers: number;
  rolls: number;
  /** Trail rating on the sign: green dormant, blue normal, black fresh. A park trail (`park.ts`) carries its own grade. */
  rating: 'green' | 'blue' | 'black' | 'double-black' | 'pro';
  /** Slope of the opening drop-in, from heat (positive, downhill). */
  pitch: number;
  /** Baseline grade of the run (positive, downhill), from its style; each section sits on this plus its SECTION_GRADE offset. */
  grade: number;
  /** The opening drop-in: dirt, or rock for a tech stretch. */
  dropIn: 'steep' | 'slab';
  style: Style;
  /** The pool features the sections placed, in order. Kickers, rollers and the drop-in are not in it. */
  extras: Extra[];
  /** The run as named sections, top to bottom: a drop-in, then the style's mix, then a finish line. */
  sections: Section[];
  /** A park trail's stretch: the trail it is (`park.ts`). */
  trail?: Trail;
}

/** A named part of a run with its own grade. */
export type SectionKind = 'drop-in' | 'flow' | 'tech' | 'send' | 'pump' | 'finish';

export interface Section {
  kind: SectionKind;
  x0: number;
  x1: number;
  /** Baseline grade of this section (positive, downhill): the run's grade plus the section's offset. */
  grade: number;
  /** A park trail's name for the section ("Rock garden"). */
  label?: string;
}

/**
 * Grade of each section over the run's grade (positive is steeper). Mutable for `?tune` (R rebuilds the course).
 * Tech and send sit a little steeper; the pump section is flatter, so speed there comes from pumping. Coasting top speed
 * (airDrag 0.6): 8% 9.8 m/s, 10% 11.1, 12% 12.2, 15% 13.7, 23% 16.9.
 */
export const SECTION_GRADE: Record<Exclude<SectionKind, 'drop-in'>, number> = {
  flow: 0,
  tech: 0.02,
  send: 0.01,
  pump: -0.06,
  finish: 0,
};

/** Berm and table pairs in a flow section of a send or woods run (a flow run's flow section is its A-Line, `aline.ts`). */
export const FLOW_REPS = { short: 1 } as const;

/**
 * The middle of a run by style (between its drop-in and its finish line); the repo's hash rotates the order. Dormant runs are always
 * pump then flow. A flow run is an A-Line (`aline.ts`): its middle is one long flow section of jump sets.
 */
export const MIX: Record<Style, Exclude<SectionKind, 'drop-in' | 'finish'>[]> = {
  flow: ['flow'],
  tech: ['tech', 'pump'],
  send: ['send', 'flow'],
  woods: ['tech', 'flow'],
};

export type Extra = 'berm' | 'skinny' | 'logs' | 'whoops' | 'bigdrop' | 'bridge' | 'drop' | 'double' | 'table' | 'stepup' | 'stepdown' | 'rockroll' | 'wallride' | 'manual' | 'fork';

/**
 * The pool: every extra (an `Extra`) a style's run places, and no other; its sections decide where. Kickers, gaps and rollers are not
 * extras: the jump line (events) and the age rollers go on every run whatever its style. A dormant run places only berms from the pool.
 * `table` on the list is also what puts tables in the flow section and the finish line; `wallride` puts a wall in a flow section
 * without tables; `manual` puts a manual pad in the pump section (bare rock on a tech run). A flow run's list is its A-Line's jumps
 * (`aLineSets`): tables, step-downs, a rock roll, a skinny when fresh, and the berms between sets.
 */
export const STYLES: Record<Style, Extra[]> = {
  flow: ['berm', 'table', 'stepdown', 'rockroll', 'skinny'],
  tech: ['logs', 'skinny', 'bridge', 'rockroll', 'fork', 'whoops', 'manual'],
  send: ['bigdrop', 'double', 'drop', 'stepdown', 'berm', 'table'],
  woods: ['logs', 'skinny', 'bridge', 'rockroll', 'fork', 'berm', 'wallride'],
};
/** Features a tech section and a send section pick from, in the order the hash rotates. */
export const TECH: Extra[] = ['logs', 'rockroll', 'fork', 'skinny', 'bridge'];
export const SEND: Extra[] = ['stepdown', 'bigdrop', 'double', 'drop'];
const STYLE_NAMES = Object.keys(STYLES) as Style[];

const place = (p: PathBuilder, e: Extra): void => {
  switch (e) {
    case 'berm': return C.berm(p);
    case 'skinny': return C.skinny(p);
    case 'logs': return C.logs(p);
    case 'whoops': return C.whoops(p);
    case 'bigdrop': return C.bigDrop(p);
    case 'bridge': return C.bridge(p);
    case 'drop': return C.drop(p);
    case 'double': return C.double(p);
    case 'table': return C.table(p);
    case 'stepup': return C.stepUp(p);
    case 'stepdown': return C.stepDown(p);
    case 'rockroll': return C.rockRoll(p);
    case 'wallride': return C.wallride(p);
    case 'manual': return C.manualPad(p);
    case 'fork': return C.fork(p);
  }
};

export interface Course {
  ground: Ground;
  stretches: Stretch[];
  features: Feature[];
  /** The route from above: where the profile runs on the mountain. Only a 3D renderer reads it; the sim is the profile. */
  plan: Plan;
  /** Respawn points: the start of each stretch. */
  checkpoints: number[];
  /** Speed to respawn at each checkpoint (m/s); without, `RUN.respawnSpeed` everywhere. */
  respawn?: number[];
  /** Set when the course is one park trail (`park.ts`), not a lap of repos. */
  trail?: Trail;
}

export function kickersFor(v: ProjectView): number {
  return Math.min(MAP.maxKickers, 1 + Math.floor(log2(1 + v.events) / 1.5));
}

export function rollsFor(v: ProjectView): number {
  const days = Math.max(0, v.lastTouched - v.firstSeen) / DAY_MS;
  return Math.min(MAP.maxRolls, 1 + Math.floor(Math.sqrt(days) / 6));
}

/** Slope of a repo's drop-in on a run of `grade`: hotter is steeper. */
export function pitchFor(v: ProjectView, grade = -C.S0): number {
  return grade + MAP.pitchBase + MAP.pitchRange * (1 - exp(-Math.max(0, v.heat) / MAP.heatScale));
}

/** A repo's baseline grade: its style's, or the mellow one when dormant. */
export function gradeFor(style: Style, dormant: boolean): number {
  return dormant ? GRADE.dormant : GRADE[style];
}

/** Baseline grade (positive, downhill) of the section at x; the first or last run's grade before and after the stretches. */
export function gradeAt(c: Course, x: number): number {
  const s = stretchAt(c, x) ?? (x < (c.stretches[0]?.x0 ?? 0) ? c.stretches[0] : c.stretches[c.stretches.length - 1]);
  if (!s) return -C.S0;
  return sectionAt(s, x)?.grade ?? s.grade;
}

/** The section of a stretch that x is in. */
export function sectionAt(s: Stretch, x: number): Section | null {
  return s.sections.find((k) => x >= k.x0 && x < k.x1) ?? null;
}

/** Oldest repo first. One stretch per repo; its fields decide what is in it. */
export function buildCourse(views: readonly ProjectView[], now = Date.now()): Course {
  if (views.length === 0) throw new Error('no repos to build a course from');
  const recent = [...views].sort((a, b) => b.lastTouched - a.lastTouched || a.name.localeCompare(b.name)).slice(0, MAP.maxStretches);
  const sorted = recent.sort((a, b) => a.firstSeen - b.firstSeen || a.name.localeCompare(b.name));
  const styleOf = (v: ProjectView) => STYLE_NAMES[hash32(v.path) % STYLE_NAMES.length]!;
  const dormantOf = (v: ProjectView) => (now - v.lastTouched) / DAY_MS >= MAP.dormantDays;
  // The run-in is on the first run's grade.
  const p = new PathBuilder(-gradeFor(styleOf(sorted[0]!), dormantOf(sorted[0]!)));
  // Ground behind the start, so the camera never sees the edge of the world.
  p.xs = [-60];
  p.ys = [60 * -p.slope];
  p.line(0, 0);
  p.line(MAP.startLen, MAP.startLen * p.slope);
  const stretches: Stretch[] = [];
  const checkpoints: number[] = [0];
  for (const v of sorted) {
    const x0 = p.x;
    const idle = (now - v.lastTouched) / DAY_MS;
    const dormant = dormantOf(v);
    const fresh = idle <= MAP.freshDays;
    const hot = v.heat >= MAP.threeFeatureHeat;
    const kickers = dormant ? 1 : kickersFor(v);
    const rolls = rollsFor(v);
    const h = hash32(v.path);
    const style = styleOf(v);
    const grade = gradeFor(style, dormant);
    const pool = STYLES[style];
    const has = (e: Extra) => pool.includes(e);
    const extras: Extra[] = [];
    const put = (e: Extra) => {
      place(p, e);
      extras.push(e);
    };
    const sections: Section[] = [];
    const dropIn = style === 'tech' && !dormant ? 'slab' : 'steep';

    if (style === 'flow' && !dormant) {
      // An A-Line run: a real downhill line (`aline.ts`), not chunks on a baseline. Its sections are the roll-in, the jump sets
      // and the finish. The drop-in's and flow section's grades are what they actually drop; the finish is on the run's grade.
      const run = aLineRun(p, aLineSets(kickers, hot, fresh), arrivalSpeed(p), -grade);
      // The finish: the run-out, the age rollers, and a roller onto the baseline.
      C.rollers(p, rolls);
      C.rollers(p, 1, 12, 0.6);
      const drop = (a: number, b: number) => (heightAt(p, a) - heightAt(p, b)) / (b - a);
      for (const f of p.features) if (f.x0 >= x0 && (f.kind === 'berm' || run.jumps.includes(f.kind as never))) extras.push(f.kind as Extra);
      sections.push(
        { kind: 'drop-in', x0, x1: run.jumpsAt, grade: drop(x0, run.jumpsAt) },
        { kind: 'flow', x0: run.jumpsAt, x1: run.runOutAt, grade: drop(run.jumpsAt, run.runOutAt) },
        { kind: 'finish', x0: run.runOutAt, x1: p.x, grade },
      );
      stretches.push({ view: v, x0, x1: p.x, fresh, dormant, kickers: run.jumps.length, rolls, pitch: LINE.rollIn, grade, dropIn: 'steep', style, extras, sections, rating: fresh ? 'black' : 'blue' });
      checkpoints.push(p.x);
      continue;
    }

    // Drop-in: starts on the previous run's grade and lands on this run's, so runs of different grades join smoothly.
    let from = p.slope;
    p.slope = -grade;
    const pitch = dropIn === 'slab' ? grade + C.SLAB_OVER : dormant ? grade + MAP.dormantPitch : pitchFor(v, grade);
    if (dropIn === 'slab') C.slab(p, from);
    else C.steep(p, -pitch, MAP.dropLen, 'steep', from);
    sections.push({ kind: 'drop-in', x0, x1: p.x, grade });

    // The style's mix, rotated by the hash. The jump line (events -> kickers) and a fresh repo's gap go in the send section if
    // there is one, else in the finish line.
    const mix = dormant ? (['pump', 'flow'] as const) : MIX[style];
    const turn = dormant ? 0 : (h >>> 3) % mix.length;
    const middle = mix.map((_, i) => mix[(turn + i) % mix.length]!);
    const sends = middle.includes('send');
    let techAt = (h >>> 7) % TECH.length;
    let sendAt = (h >>> 11) % SEND.length;
    const jumpLine = (big: boolean) => {
      for (let i = 0; i < kickers; i++) {
        C.rollers(p, 1, 8, 0.5);
        C.kicker(p, big ? 1.6 : 1.1);
      }
      if (fresh) C.gap(p);
    };
    const section = (kind: Exclude<SectionKind, 'drop-in'>, build: () => void) => {
      const sx = p.x;
      from = p.slope;
      p.slope = -(grade + SECTION_GRADE[kind]);
      C.regrade(p, from);
      build();
      sections.push({ kind, x0: sx, x1: p.x, grade: -p.slope });
    };
    for (const kind of middle) {
      section(kind, () => {
        switch (kind) {
          case 'flow': {
            // Berm, table (a woods flow section: berm, wallride, berm; a dormant one: berm, roller, berm).
            const reps = dormant ? 1 : FLOW_REPS.short;
            for (let i = 0; i < reps; i++) {
              put('berm');
              if (has('table') && !dormant) put('table');
              else if (has('wallride') && !dormant) put('wallride');
              else C.rollers(p, 1, 12, 0.6);
            }
            if (dormant || !has('table')) put('berm');
            break;
          }
          case 'tech': {
            const n = hot ? 3 : 2;
            for (let i = 0; i < n; i++) {
              // A straight lead-in: a short roller here launches a rider at speed onto the next feature.
              if (i > 0) p.line(p.x + 10, p.y + 10 * p.slope);
              put(TECH[techAt++ % TECH.length]!);
            }
            break;
          }
          case 'send': {
            jumpLine(true);
            const n = hot ? 2 : 1;
            for (let i = 0; i < n; i++) {
              C.rollers(p, 1, 8, 0.5);
              put(SEND[sendAt++ % SEND.length]!);
            }
            break;
          }
          case 'pump':
            C.rollers(p, rolls);
            if (!dormant && has('manual')) {
              if (style === 'tech') {
                C.manualPad(p, true);
                extras.push('manual');
              } else put('manual');
            }
            if (!dormant) put('whoops');
            break;
        }
      });
    }
    // Finish line: the age rollers if no pump section took them, the jump line unless the send section had it, then a table where the
    // style has one, then a roller onto the baseline.
    section('finish', () => {
      if (!middle.includes('pump')) C.rollers(p, rolls);
      if (!sends) jumpLine(!dormant);
      if (has('table') && !dormant) {
        C.rollers(p, 1, 8, 0.5);
        put('table');
      }
      C.rollers(p, 1, 12, 0.6);
    });
    stretches.push({ view: v, x0, x1: p.x, fresh, dormant, kickers, rolls, pitch, grade, dropIn, style, extras, sections, rating: dormant ? 'green' : fresh ? 'black' : 'blue' });
    checkpoints.push(p.x);
  }
  // Finish run-out.
  p.line(p.x + 30, p.y + 30 * p.slope);
  checkpoints.pop();
  const ground = new Ground(p.xs, p.ys, p.pits, p.decks, p.rocks, p.cases);
  return { ground, stretches, features: p.features, plan: new Plan(ground.length, p.features, hash32(sorted.map((v) => v.path).join('|'))), checkpoints };
}

/** Height of the path built so far at x. */
function heightAt(p: PathBuilder, x: number): number {
  let i = 0;
  while (i < p.xs.length - 2 && p.xs[i + 1]! < x) i++;
  const t = Math.min(1, Math.max(0, (x - p.xs[i]!) / (p.xs[i + 1]! - p.xs[i]!)));
  return p.ys[i]! + (p.ys[i + 1]! - p.ys[i]!) * t;
}

/** The trail sign: style, how it drops in, its sections in order, jumps, and fresh or dormant. */
/** A trail rating as a sign says it. */
export const RATING_NAME: Record<Stretch['rating'], string> = { green: 'green', blue: 'blue', black: 'black diamond', 'double-black': 'double black diamond', pro: 'pro line' };

export function signText(s: Stretch): string {
  if (s.trail) {
    const r = s.trail.real;
    return `${RATING_NAME[s.rating]} · ${s.sections.length - 1} sections · ${s.kickers} jumps · on the mountain ${r.length} m, ${r.drop} m down, ${Math.round(r.avg * 100)}% avg`;
  }
  const middle = s.sections.filter((k) => k.kind !== 'drop-in' && k.kind !== 'finish').map((k) => k.kind);
  return `${s.style} · ${s.dropIn === 'slab' ? 'slab' : 'drop-in'} → ${[...middle, 'finish'].join(' → ')} · ${s.kickers} jumps${s.fresh ? ' · fresh gap' : ''}${s.dormant ? ' · dormant' : ''}`;
}

export function stretchAt(c: Course, x: number): Stretch | null {
  return c.stretches.find((s) => x >= s.x0 && x < s.x1) ?? null;
}

/**
 * The repos for a lap that includes `name` (matched case-insensitively), so a link from the dashboard can ride any repo, not only the
 * most recently touched ones: that repo plus the most recently touched others, up to `MAP.maxStretches`. All of `views` when `name`
 * matches none.
 */
export function lapWith(views: readonly ProjectView[], name: string): ProjectView[] {
  const want = name.toLowerCase();
  const target = views.find((v) => v.name.toLowerCase() === want);
  if (!target) return [...views];
  const others = views.filter((v) => v !== target).sort((a, b) => b.lastTouched - a.lastTouched || a.name.localeCompare(b.name));
  return [target, ...others.slice(0, MAP.maxStretches - 1)];
}

/** The stretch for repo `name` (case-insensitive), if the course has one. */
export function stretchOf(c: Course, name: string): Stretch | null {
  const want = name.toLowerCase();
  return c.stretches.find((s) => s.view.name.toLowerCase() === want) ?? null;
}

/** The clock the simulated repos are built at: one fixed instant, so the demo course is the same on every load (and in every test). */
export const DEMO_NOW = Date.UTC(2026, 0, 1);
