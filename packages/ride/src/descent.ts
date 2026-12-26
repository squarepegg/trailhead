import { descentMergeLabel, descentSeed, hash32, idleDays, isQuiet, QUIET_DAYS } from '@viz/core';
import { sectionAt, type SectionKind } from './course.ts';
import { log2 } from './fmath.ts';
import type { LivingTrail } from './living-data.ts';
import { glide, pitch, pump, ride, type Leg, type Side } from './long-rides.ts';
import type { Trail, TrailBuilder } from './park.ts';
import { hit, TROUGH } from './rush.ts';
import type { Run } from './run.ts';
import type { Natural } from './tread.ts';

/**
 * A repo's descent. The repo picks which thrills it gets, never how much: every trail has a drop, a rhythm, a signature, a breather
 * and a finale. The shipped survey also picks an authored kit: the original park and backcountry, or the Spillway.
 */
export { idleDays, isQuiet, QUIET_DAYS } from '@viz/core';
/** An untouched trail wears into a new shape this often. */
const WEAR_DAYS = 28;
/** The canyon's narrowest and widest (m). At the widest a rider who never pumps, pops late or tucks still lands; one who brakes does not. */
const CANYON = { min: 16, max: 28 } as const;

const wear = (t: LivingTrail) => Math.floor(idleDays(t) / WEAR_DAYS);

/** Doubling the silence adds the same width again, up to the widest gap a rider can clear. */
export function canyonWidth(days: number): number {
  const u = Math.min(1, log2(Math.max(1, days / QUIET_DAYS)) / 5);
  return Math.round(CANYON.min + (CANYON.max - CANYON.min) * u);
}
export const canyonName = (t: LivingTrail) => `The ${idleDays(t).toLocaleString('en-US')}-Day Gap`;

/** What shapes the ground, and nothing else: a best time survives a commit or a CI run that moves no dirt. */
export function descentShape(t: LivingTrail): string {
  const quiet = isQuiet(t);
  if (t.descent === 'spillway') return `spillway.${quiet ? 'silt' : 'running'}.${spillwayBand(t, quiet)}`;
  const shape = quiet ? `quiet.${wear(t) % 3}.${canyonWidth(idleDays(t))}` : `park.${t.merges % SITES}.${t.prs!.map(p => p.number).join('.')}`;
  return t.descent === 'lines' ? `lines.${shape}` : shape;
}

type Part = [SectionKind, string, ...Leg[]];
const BRIDGE = { length: 30, rise: 2.7, half: 1.05, d: .5 } as const;

/** A roll onto bedrock, then a long dish that loads the bike before the lip. Past 1 in 1 a panicked brake goes over the bars. */
function face(length: number, grade: number, exit: number): Leg {
  return s => {
    const x0 = s.x, x1 = x0 + length - 42;
    s.slabs.push({ x0: x0 + 11, x1 });
    s.x += length;
    return t => {
      pitch(t, x1, grade, 36);
      t.p.features.push({ kind: 'chute', x0, x1 });
      pitch(t, x1 + 42, exit, 41);
    };
  };
}

interface Leap { rise: number; deck: number; grade: number; reach: number; fall?: number; canyon?: boolean }
/** One big jump. The landing is long rather than exact, so speed and timing buy distance and hang, not permission to survive. */
function leap({ rise, deck, grade, reach, fall = 0, canyon }: Leap): Leg {
  return s => {
    const x0 = s.x, trough = x0 + TROUGH, lip = trough + 12, knuckle = lip + deck, end = knuckle + reach;
    s.x = end + 30;
    return t => {
      const p = t.p, low = p.y + TROUGH * t.m / 2, top = low + rise, land = top - fall;
      p.spline([[x0, p.y, t.m], [trough, low, 0], [lip, top, rise / 6]]);
      if (canyon) {
        p.line(lip + .35, top + .05);
        p.line(lip + 3, top - 30);
        p.line(knuckle - 2, land - 24);
        p.line(knuckle, land);
        p.pits.push({ x0: lip + .35, x1: knuckle });
      } else {
        p.spline([[lip, top, rise / 6], [lip + 2, top + .5, 0], [knuckle - 2, land + .3, -.04 - fall / deck], [knuckle, land, -.22]]);
        p.cases.push({ x0: lip + 1, x1: knuckle });
      }
      const catchY = land - 6 * grade;
      p.spline([[knuckle, land, -.22], [knuckle + 9, catchY, -grade], [end, catchY - (reach - 9) * grade, -grade]]);
      p.features.push({ kind: canyon ? 'gap' : 'table', x0, lip, x1: end, zone: { x0: knuckle, x1: end } });
      t.m = -grade;
      pitch(t, end + 30, .12, 29);
    };
  };
}

function backcountry(t: LivingTrail, seed: number): Trail {
  const natural: Natural = { terrain: 'summit', bigAir: true, banks: { x0: 0, x1: Infinity },
    turns: [], walls: [], traverses: [], gravel: [], loose: [] };
  const hand: Side = seed & 1 ? 1 : -1;
  let bearing = -.5 * hand;
  let choice: Trail['choice'];

  /** A banked bend to `to`. Timber puts the old wall ride on its outside. */
  function bend(length: number, to: number, grade: number, timber = false): Leg {
    return s => {
      const x0 = s.x + 26, x1 = x0 + length;
      natural.turns.push({ x0, x1, from: bearing, to });
      if (timber) natural.walls!.push({ x0, x1, side: to > bearing ? -1 : 1 });
      bearing = to;
      s.x = x1 + 14;
      return b => {
        pitch(b, x0, grade, 24);
        pitch(b, x1 + 14, grade);
        b.p.features.push({ kind: 'berm', x0, x1 });
      };
    };
  }
  /** Straight along the edge: rock on one side, the valley on the other. */
  const edge = (length: number, grade: number, side: Side): Leg => glide(length, grade, (_, x) => {
    natural.traverses.push({ x0: x + 8, x1: x + length - 8, side });
  });
  const roots = (length: number, grade: number): Leg => glide(length, grade, (s, x) => {
    for (let i = 0; i < 4; i++) s.roots.push({ x: x + length * (.3 + i * .13), skew: (i % 2 ? .7 : -.8) * hand });
  });

  // The deck climbs level while the hill falls away, and then there is no more deck. The dirt beside it rolls the same drop.
  const brokenBridge: Leg = s => {
    const x0 = s.x + 16, x1 = x0 + BRIDGE.length;
    const alternate = t.descent === 'lines';
    const d = hand * (alternate ? 1.22 : BRIDGE.d), half = alternate ? .78 : BRIDGE.half;
    s.obstacles.push({ kind: 'drop', x0, x1, d, half, rise: BRIDGE.rise });
    s.path.push({ x0, x1, d: alternate ? 0 : d, wood: d });
    if (alternate) {
      // Rotted boards left soft fill beside the deck. The dirt rolls through
      // without a jump, but the deck keeps you out of that drag.
      natural.loose.push({ x0: x0 + 4, x1: x1 + 3 });
      choice = { approach: x0 - 29, safe: 'Dirt roll', line: {
        name: 'Broken timber', kind: 'drop', x0, lip: x1, x1: x1 + 49, d, half, rise: 0, wood: true, carry: 3.2,
      } };
    }
    s.x = x1 + 58;
    return b => {
      pitch(b, x1 - 4, .17, 14);
      pitch(b, x1 + 34, .62, 14);
      pitch(b, x1 + 58, .16, 22);
    };
  };

  // Every month without a push, a different stretch of the middle falls apart.
  const worn: Part[] = [
    ['flow', 'Rotten velodrome', bend(60, .75 * hand, .24, true), bend(54, -.6 * hand, .22, true)],
    ['tech', 'Root cellar', bend(42, .55 * hand, .2), roots(46, .44), bend(46, -.55 * hand, .2)],
    ['tech', 'The ledge', bend(40, .45 * hand, .2), edge(48, .42, hand), bend(44, -.55 * hand, .2)],
  ];
  const days = idleDays(t);
  // Every canyon shares one landing slope, and a longer silence eats further down it: the flight and the touchdown stay the same.
  const gap = canyonWidth(days);
  const trail = ride({ id: 'living', name: t.race ? `${t.repo} · ${t.release!.tag} Cup` : t.repo,
    hue: seed % 360, grade: 'black', style: 'Abandoned backcountry', minutes: '1–2',
    width: 1.95, swing: 0, natural, about: `${t.owner}/${t.repo} · ${days.toLocaleString('en-US')} days without a push` },
  ['drop-in', 'Last commit', glide(8, .1), face(64, .82, .28), leap({ rise: 2.3, deck: 8, grade: .5, reach: 58 })],
  worn[(seed + wear(t)) % worn.length]!,
  ['send', 'The bridge that was', glide(18, .34), brokenBridge],
  ['flow', 'Lookout', bend(43, .6 * hand, .17), edge(22, .16, hand)],
  ['send', canyonName(t), face(86, .95, .3),
    leap({ rise: 3.2, deck: gap, fall: 12 - .7 * (CANYON.max - gap), grade: .7, reach: 78 + CANYON.max - gap, canyon: true })],
  ['flow', 'Echo', pump(.26), bend(36, -.35 * hand, .22)],
  ['send', t.race ? `${t.release!.tag} · First light` : 'First light',
    face(72, .9, .3), leap({ rise: 3, deck: 11, grade: .6, reach: 72 }), glide(32, .07)]);
  if (choice) trail.choice = choice;
  return trail;
}

const HOUSE = ['Warm hands', 'Second breakfast', 'Old faithful', 'No brakes', 'Last chair', 'Loose change'];
const SITES = 6;
const LINKED = [2, 4, 5];
/** As steep as a thumb can panic-brake on without going over the bars. */
const STEEP = -.8;
/** Low and fast, tall and floaty, or a step-down. Each one lands a rider who never touches the button. */
function leapOver(b: TrailBuilder, kind: number): void {
  b.chunk(p => hit(p, 1.4, kind === 2, kind === 1 ? 7 : 6));
}

/** After six merges, a new merge replaces the oldest jump without reordering the other five. */
function park(t: LivingTrail, seed: number): Trail {
  const pumps: number[] = [];
  const sites = Array.from({ length: SITES }, (_, slot) => {
    const index = (slot + SITES - t.merges % SITES) % SITES - (SITES - (t.prs?.length ?? 0));
    const pr = t.prs?.[index];
    const key = hash32(`${seed}:${pr?.number ?? `house-${slot}`}`);
    return { pr, key, label: pr ? descentMergeLabel(pr.number, key) : HOUSE[(seed + slot) % HOUSE.length]! };
  });
  const trail: Trail = {
    id: 'living', name: t.race ? `${t.repo} · ${t.release!.tag} Cup` : t.repo, grade: 'black', hue: seed % 360,
    downhill: true, real: null, line: {}, brake: true,
    about: `${t.owner}/${t.repo} · ${t.merges} merged PRs · groomed jump line`,
    track: { width: 1.55, shoulder: .9, swing: .4, rollers: pumps },
    build(b: TrailBuilder) {
      const p = b.p;
      const drop = () => b.go(STEEP, 16, 28);
      const bank = (length: number) => {
        b.go(-.12, 9, 22);
        const x0 = p.x;
        b.go(-.12, length);
        p.features.push({ kind: 'berm', x0, x1: p.x });
      };
      const jump = (slot: number) => {
        const { pr, key, label } = sites[slot]!;
        b.section('send', label, () => {
          // A linked jump only has the speed the last landing left. Give it a drop of its own, not a longer deck.
          const linked = LINKED.includes(slot);
          if (linked) b.go(STEEP, slot === 5 ? 4 : 8);
          leapOver(b, slot === 5 ? 1 : linked ? 0 : key % 3);
        });
        if (pr) b.sections.at(-1)!.pullRequest = pr.number;
      };
      b.section('drop-in', 'Green light', () => {
        b.go(-.14, 10);
        pumps.push(p.x);
        b.chunk(path => {
          const y = path.y, x = path.x, m = path.slope;
          path.spline([[x, y, m], [x + 3, y + 3 * m + .23, m], [x + 6, y + 6 * m, m], [x + 9, y + 9 * m + .18, m], [x + 12, y + 12 * m, m]], .15);
          path.features.push({ kind: 'swell', x0: x, x1: path.x });
        });
        drop();
      });
      jump(0);
      b.section('flow', 'Switch', () => { bank(34); drop(); });
      jump(1);
      jump(2);
      const approach = p.x + 9;
      b.section('flow', 'Station bend', () => { bank(38); drop(); });
      jump(3);
      if (t.descent === 'lines') {
        const { lip, x1 } = p.features.at(-1)!;
        trail.choice = { approach, safe: 'Wide berm', line: {
          name: 'Inside transfer', kind: 'transfer', x0: approach, commit: approach + 13,
          lip: lip!, x1, d: 1, half: .52, rise: 0, carry: 2.8,
        } };
      }
      jump(4);
      jump(5);
      b.section('flow', 'Breather', () => { bank(34); drop(); });
      b.section('send', t.race ? `${t.release!.tag} · Stadium` : 'Ship it', () => {
        leapOver(b, 2);
        b.go(STEEP, 4);
        leapOver(b, 1);
        b.go(-.18, 26, 18);
      });
    },
  };
  return trail;
}

const spillwayBand = (t: LivingTrail, quiet: boolean) => quiet ? wear(t) % 3 : t.merges % 6;

/** One flume, with a side deck above the bypass and interchangeable survey
 * profiles below the gate. Only the Tailrace wears or gains a new release lip. */
function spillway(t: LivingTrail, seed: number): Trail {
  const hand: Side = seed & 1 ? 1 : -1;
  const natural: Natural = { terrain: 'ridge', bigAir: true, banks: { x0: 0, x1: Infinity }, turns: [], traverses: [], gravel: [], loose: [] };
  let bearing = -.28 * hand;
  let choice: Trail['choice'];

  const levee = (length: number, to: number, grade: number): Leg => s => {
    const x0 = s.x + 18, x1 = x0 + length;
    natural.turns.push({ x0, x1, from: bearing, to });
    bearing = to;
    s.x = x1 + 16;
    return b => {
      pitch(b, x0, grade, 18);
      pitch(b, x1 + 16, grade);
      b.p.features.push({ kind: 'berm', x0, x1 });
    };
  };

  // The catwalk stays near level as the bypass bends down. Choose it from
  // its foot; steering back toward it after the silt starts cannot ride on.
  const gate: Leg = s => {
    const x0 = s.x + 27, lip = x0 + 27, x1 = lip + 62;
    const d = 1.36 * hand, half = .68;
    s.obstacles.push({ kind: 'drop', x0, x1: lip, d, half, rise: 3.24 });
    s.path.push({ x0, x1: lip, d: 0, wood: d });
    natural.loose.push({ x0: x0 + 3, x1: lip + 2 });
    choice = { approach: x0 - 31, safe: 'Bypass channel', line: {
      name: 'Service catwalk', kind: 'drop', x0, commit: x0 + 2, lip, x1: lip + 49, d, half, rise: 0, wood: true, carry: 3.2,
    } };
    s.x = x1;
    return b => {
      pitch(b, x0, .12);
      pitch(b, lip, .12);
      pitch(b, lip + 34, .53, 14);
      pitch(b, x1, .14, 22);
    };
  };

  // Each kit owns the same 154 m. Merges cycle the solid table's lip and
  // deck without moving the breather or the entrance to the plaza.
  const quiet = isQuiet(t), band = spillwayBand(t, quiet);
  let tailrace: Leg[];
  if (!quiet) {
    const deck = 8 + 1.6 * band;
    tailrace = [glide(48, .43), leap({ rise: 1.8 + .27 * band, deck, fall: .5, grade: .47, reach: 57 - deck })];
  } else if (band === 0) {
    tailrace = [face(82, .61, .22), glide(72, .12)];
  } else if (band === 1) {
    tailrace = [glide(42, .36), pump(.34, .5, .39), glide(32, .12)];
  } else {
    tailrace = [
      glide(54, .41, (_, x) => natural.gravel.push({ x0: x + 23, x1: x + 49 })),
      leap({ rise: 1.55, deck: 7, grade: .39, reach: 44 }),
    ];
  }
  const trail = ride({
    id: 'living', name: t.race ? `${t.repo} · ${t.release!.tag} Cup` : t.repo,
    hue: seed % 360, grade: 'blue', style: 'Spillway', minutes: '1–2', width: 2.12, swing: 0, natural,
    about: `${t.owner}/${t.repo} · ${quiet ? 'Silted spillway' : `${t.merges} merged PRs · running spillway`}`,
  },
  ['drop-in', 'Intake', glide(23, .12), face(89, .57, .18), levee(54, .3 * hand, .19)],
  ['tech', 'Sluice gate', glide(16, .18), gate],
  ['flow', 'Tailrace', ...tailrace],
  ['flow', 'Stillwater', levee(66, .04 * hand, .07), glide(30, .06)],
  ['flow', 'Spillway apron', glide(44, .035)]);
  trail.choice = choice;
  return trail;
}

/** Preview or riding cue for the optional line, before the rider commits to it. */
export function choiceHint(r: Run): string | undefined {
  const choice = r.course.trail?.choice, x = r.bike.x;
  if (!choice || x < choice.approach - 20 || x >= choice.line.lip || !r.bike.grounded) return;
  const { line, safe } = choice;
  if (line.wood && r.rush?.activeLine === line.name && x >= line.x0) return `${line.name} · Hold your line and roll off the end`;
  if (line.commit !== undefined && x >= line.commit) {
    if (r.rush?.activeLine !== line.name) return;
    return x >= line.lip - 19 ? `${line.name} · Release Crouch up the face` : `${line.name} · Hold the inside line`;
  }
  return `${safe} straight · ${line.d > 0 ? 'Right' : 'Left'}: ${line.name} (fast)`;
}

/** One line, and only while it can still change what the rider does. */
export function descentHint(r: Run): string {
  const x = r.bike.x, section = sectionAt(r.course.stretches[0]!, x);
  const name = section?.label ?? r.course.trail!.name;
  const boards = r.course.trail!.wild?.obstacles.find(o => o.kind === 'drop');
  if (!r.course.trail?.choice && boards?.kind === 'drop' && x > boards.x0 - 45 && x < boards.x0) return `${name} · ${boards.d > 0 ? 'Right' : 'Left'} for the boards, they end in mid-air`;
  const jump = r.line.features.find(f => f.lip !== undefined && x < f.lip && x > f.lip - 95);
  if (jump?.kind === 'gap') return `${name} · No brakes. Let go of Crouch at the lip`;
  return name;
}

export function descentTrack(t: LivingTrail, identity: string): Trail {
  // Salted apart from the older repo trails, so they never share a seed by accident.
  const seed = descentSeed(identity);
  if (t.descent === 'spillway') return spillway(t, seed);
  return isQuiet(t) ? backcountry(t, seed) : park(t, seed);
}
