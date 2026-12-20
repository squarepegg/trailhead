import { DAY_MS, hash32, type ProjectView } from '@viz/core';
import type { Activity } from './activity.ts';
import type { Furniture } from './freestyle.ts';
import { arrivalSpeed, LINE, LINE_JUMPS, LineBuilder, type LineJump } from './aline.ts';
import { TUNING } from './bike.ts';
import * as C from './chunks.ts';
import { Ground, PathBuilder, type Feature } from './ground.ts';
import { Plan } from './plan.ts';
import { exp, log2 } from './fmath.ts';
import type { Trail } from './park.ts';
import type { CrewEvent } from './mountain.ts';
import { stretchConditionText } from './trail-condition.ts';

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
  /** Roll-in slope (rise over run, downhill) = run grade + 0.15 + 0.2 * (1 - exp(-heat / 6)): hot repos drop in steeper. Dormant ones use grade + `dormantPitch`. */
  pitchBase: 0.15,
  pitchRange: 0.2,
  dormantPitch: 0.08,
  heatScale: 6,
  /** A lap is the most recently touched repos. */
  maxStretches: 6,
  /** Heat at which a repo is hot: its second set gets one more jump at the end (`setsFor`). */
  threeFeatureHeat: 3,
  /** Run-in before the first repo. */
  startLen: 40,
} as const;

/** What a stretch is like to ride. Picked by a hash of the repo path: decoration, not repo data. */
export type Style = 'flow' | 'tech' | 'send' | 'woods';

/**
 * The fall line of a run (downhill rise over run, positive) by style; dormant repos get the mellow one whatever their style. The whole
 * run keeps this grade between its features: kick-ups rise off it, decks, berms and rollers follow it, landings fall steeper than it
 * and ease back onto it (`aline.ts`). A run's average comes out steeper still, from its landings. Mutable for `?tune` (R rebuilds).
 * Coasting top speed on a straight fall line (airDrag 0.6): 12% 12.6 m/s, 20% 16.4, 24% 17.9, 30% 19.9.
 */
export const GRADE: Record<Style | 'dormant', number> = {
  flow: 0.16,
  tech: 0.2,
  send: 0.2,
  woods: 0.15,
  dormant: 0.1,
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
  /** Slope of the opening roll-in, from heat (positive, downhill). */
  pitch: number;
  /** Fall line of the run (positive, downhill), from its style (`GRADE`). */
  grade: number;
  /** The opening drop-in: dirt, or rock for a tech stretch. */
  dropIn: 'steep' | 'slab';
  style: Style;
  /** The pool features the run placed, in order (berms included). Rollers and the roll-in are not in it. */
  extras: Extra[];
  /** The run as named sections, top to bottom: a drop-in, a pump section, one section per set of features, then a finish line. */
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
  /** Grade the section actually drops (positive, downhill): from the ground at its ends. */
  grade: number;
  /** A park trail's name for the section ("Rock garden"). */
  label?: string;
}

/** What a set of features in a run is called, by style: its sections and its sign. */
export const SET_KIND: Record<Style, Exclude<SectionKind, 'drop-in' | 'pump' | 'finish'>> = { flow: 'flow', tech: 'tech', send: 'send', woods: 'flow' };

export type Extra = 'berm' | 'skinny' | 'logs' | 'whoops' | 'bigdrop' | 'bridge' | 'drop' | 'double' | 'table' | 'stepup' | 'stepdown' | 'rockroll' | 'wallride' | 'manual' | 'fork' | 'gap';

/** Built features (`chunks.ts`) that a line places on its fall line between jumps. */
export type LineChunk = 'logs' | 'fork' | 'bridge' | 'wallride' | 'manual' | 'whoops';
/** One thing in a set: a jump of the line, a berm, or a built feature. */
export type Element = LineJump | LineChunk | 'berm';

/**
 * The pool: every extra a style's run places, and no other. Every run is a line on its fall line (`aline.ts`): a roll-in, the age
 * rollers, then sets of features with a berm before each set after the first (and before any jump the line comes into too fast).
 * The events set how many tables open the first set; a fresh repo ends it with a gap. A dormant run places one table between berms.
 */
export const STYLES: Record<Style, Extra[]> = {
  flow: ['berm', 'table', 'stepdown', 'rockroll', 'skinny', 'gap'],
  tech: ['berm', 'table', 'rockroll', 'skinny', 'stepdown', 'logs', 'fork', 'bridge', 'manual', 'whoops', 'gap'],
  send: ['berm', 'table', 'drop', 'stepdown', 'gap'],
  woods: ['berm', 'table', 'skinny', 'rockroll', 'wallride', 'logs', 'fork', 'bridge', 'gap'],
};
/** The built features a tech or woods run puts between its jumps, in the order the repo's hash rotates them. */
export const TECH: LineChunk[] = ['logs', 'fork', 'bridge'];
const STYLE_NAMES = Object.keys(STYLES) as Style[];

/** The two sets of a run, top to bottom. The second follows a berm. */
export function setsFor(style: Style | 'dormant', kickers: number, hot: boolean, fresh: boolean, turn = 0): Element[][] {
  if (style === 'dormant') return [['berm', 'table', 'berm']];
  const t = Array.from({ length: kickers }, () => 'table' as const);
  const gap: Element[] = fresh ? ['gap'] : [];
  const c = (i: number): LineChunk => TECH[(turn + i) % TECH.length]!;
  // A busy repo gets one more jump at the end of its second set.
  const more = (e: Element): Element[] => (hot ? [e] : []);
  switch (style) {
    case 'flow': {
      return [[...t, 'stepdown', ...gap], ['rockroll', 'table', fresh ? 'skinny' : 'stepdown', ...more('table')]];
    }
    case 'send': {
      return [[...t, 'drop', ...gap], ['stepdown', 'table', 'drop', ...more('stepdown')]];
    }
    case 'tech': {
      return [[...t, 'rockroll', c(0), 'skinny', ...gap], [c(1), 'rockroll', 'stepdown', ...more('skinny')]];
    }
    case 'woods': {
      return [[...t, 'wallride', 'skinny', ...gap], [c(0), 'table', 'rockroll', ...more('table')]];
    }
  }
}

const place = (p: PathBuilder, e: LineChunk): void => {
  switch (e) {
    case 'logs': return C.logs(p);
    case 'whoops': return C.whoops(p);
    case 'bridge': return C.bridge(p);
    case 'wallride': return C.wallride(p);
    case 'manual': return C.manualPad(p, true);
    case 'fork': return C.fork(p);
  }
};

const EXTRAS = new Set<string>(['berm', 'skinny', 'logs', 'whoops', 'bigdrop', 'bridge', 'drop', 'double', 'table', 'stepup', 'stepdown', 'rockroll', 'wallride', 'manual', 'fork', 'gap']);

export interface Course {
  activity?: Activity;
  furniture?: readonly Furniture[];
  event?: CrewEvent;
  ground: Ground;
  stretches: Stretch[];
  /** The repos that ride this course against the player, where they are not its stretches (a park trail is one stretch, ridden by the whole field). */
  field?: ProjectView[];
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
    const fresh = idle <= MAP.freshDays && !dormant;
    const hot = v.heat >= MAP.threeFeatureHeat;
    const kickers = kickersFor(v);
    const rolls = rollsFor(v);
    const h = hash32(v.path);
    const style = styleOf(v);
    const grade = gradeFor(style, dormant);
    const dropIn = style === 'tech' && !dormant ? 'slab' : 'steep';
    const pitch = dormant ? grade + MAP.dormantPitch : pitchFor(v, grade);
    const sections: Section[] = [];
    const drop = (a: number, b: number) => (heightAt(p, a) - heightAt(p, b)) / (b - a);
    const section = (kind: SectionKind, build: () => void) => {
      const sx = p.x;
      build();
      sections.push({ kind, x0: sx, x1: p.x, grade: drop(sx, p.x) });
    };
    // The whole run is one line down its fall line (`aline.ts`): a roll-in, the age rollers, the sets, a run-out.
    const L = new LineBuilder(p, arrivalSpeed(p), TUNING, LINE, grade);
    let jumps = 0;
    const element = (e: Element) => {
      if ((LINE_JUMPS as readonly string[]).includes(e)) {
        L.jump(e as LineJump);
        jumps++;
      } else if (e === 'berm') L.berm();
      else L.chunk((q) => place(q, e as LineChunk));
    };
    section('drop-in', () => L.rollIn(pitch, dropIn === 'slab'));
    section('pump', () => {
      L.rollers(rolls);
      if (style === 'tech' && !dormant) {
        element('manual');
        element('whoops');
      }
    });
    const sets = setsFor(dormant ? 'dormant' : style, kickers, hot, fresh, (h >>> 7) % TECH.length);
    sets.forEach((set, i) => {
      section(dormant ? 'flow' : SET_KIND[style], () => {
        if (i > 0) L.berm();
        set.forEach(element);
      });
    });
    section('finish', () => L.runOut(L.fall, 25));
    const extras = p.features.filter((f) => f.x0 >= x0 && EXTRAS.has(f.kind)).map((f) => f.kind as Extra);
    stretches.push({ view: v, x0, x1: p.x, fresh, dormant, kickers: jumps, rolls, pitch, grade, dropIn, style, extras, sections, rating: dormant ? 'green' : fresh ? 'black' : 'blue' });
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
    if (!r) return s.trail.about;
    return `${RATING_NAME[s.rating]} · ${s.sections.length - 1} sections · ${s.kickers} jumps · on the mountain ${r.length} m, ${r.drop} m down, ${Math.round(r.avg * 100)}% avg`;
  }
  const middle = s.sections.filter((k) => k.kind !== 'drop-in' && k.kind !== 'finish').map((k) => k.kind);
  const condition = stretchConditionText(s);
  return `${condition ? `${condition} · ` : ''}${s.style} · ${s.dropIn === 'slab' ? 'slab' : 'drop-in'} → ${[...middle, 'finish'].join(' → ')} · ${s.kickers} jumps${s.fresh ? ' · fresh gap' : ''}${s.dormant ? ' · dormant' : ''}`;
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
