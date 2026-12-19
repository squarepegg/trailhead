import type { Activity } from './activity.ts';
import type { SectionKind } from './course.ts';
import type { Furniture } from './freestyle.ts';
import { LOCAL_NAMES } from './locals.ts';
import type { TrailBuilder } from './park.ts';
import type { Run } from './run.ts';
import { hit } from './rush.ts';
import { evidence } from './school-tick.ts';
import type { Track } from './tread.ts';

/** A local's line is a sequence of key holds, by trail metre or seconds in flight.
 * The replay records the resulting keyboard inputs, never bike transforms. */
type Hold = [code: string, from: number, to: number, clock?: 'air'];
type Shape = (t: TrailBuilder, track: Track, furniture: Furniture[]) => void;
interface Lesson {
  id: string;
  title: string;
  goal: string;
  tip: string;
  shape: Shape;
  keys: Hold[];
  judge(run: Run): { passed: boolean; detail: string };
}
interface Discipline {
  name: string;
  section: SectionKind;
  coach: string;
  lessons: [Lesson, Lesson, Lesson];
}

// Two crests per feature, exactly the six-metre stroke period Rush judges.
function rollers(count: number, height = .15): Shape {
  return (t, track) => {
    const starts: number[] = [];
    track.rollers = starts;
    for (let i = 0; i < count; i++) {
      t.go(-.08, 12);
      const { p, m } = t, { x, y } = p;
      starts.push(x);
      p.spline([[x, y, m], [x + 3, y + 3 * m + height, m], [x + 6, y + 6 * m, m],
        [x + 9, y + 9 * m + height, m], [x + 12, y + 12 * m, m]]);
      p.features.push({ kind: 'swell', x0: x, x1: p.x });
    }
  };
}

function pump(id: string, title: string, count: number, tip: string): Lesson {
  const chain = count === 4;
  return {
    id, title, tip, shape: rollers(count),
    goal: chain ? 'Link all four pairs without touching either brake.' : count === 1 ? 'Earn a pump on a downslope.' : 'Link both pairs of rollers.',
    keys: Array.from({ length: count }, (_, i) => ['Space', 29 + 24 * i, 36 + 24 * i]),
    judge(r) {
      const braked = chain && evidence(r).braked;
      return { passed: r.flow.links >= count && !braked, detail: `${r.flow.links}/${count} pumps${braked ? ' · Brake used' : ''}` };
    },
  };
}

function corner(id: string, title: string, swing: number, goal: string, tip: string, keys: Hold[]): Lesson {
  return {
    id, title, goal, tip, keys,
    shape(t, track) {
      track.swing = swing;
      t.go(-.12, 10);
      const x0 = t.p.x;
      t.go(-.12, 32);
      t.p.features.push({ kind: 'berm', x0, x1: t.p.x });
    },
    judge(r) {
      const { steered, entry, exit } = evidence(r);
      const turn = steered >= 5 && exit > 0;
      const push = r.flow.last === 'BERM';
      const passed = turn && (id === 'corner' || (push && (id !== 'exit' || exit >= entry + .8)));
      const speed = exit ? `${entry.toFixed(1)} → ${exit.toFixed(1)} m/s` : `Steered ${Math.floor(steered)} m`;
      return { passed, detail: !turn && exit ? 'Steer into the bend for 5 m' : `${speed}${push ? ' · Driven' : ''}` };
    },
  };
}

function jump(runIn: number, gap: boolean): Shape {
  return t => {
    t.go(-1, runIn, 20);
    t.chunk(p => hit(p, 1.4, gap, 6, gap ? 8 : 0));
    t.go(-1, 3);
  };
}
const launch = (runIn: number, scrub = false): Hold[] => [
  ['Space', 38 + runIn, (scrub ? 62 : 48.5) + runIn], ['ArrowRight', .15, .39, 'air'],
];
function flight(id: string, title: string, runIn: number, goal: string, tip: string): Lesson {
  const scrub = id === 'scrub';
  return {
    id, title, goal, tip, shape: jump(runIn, id !== 'table'), keys: launch(runIn, scrub),
    judge(r) {
      const { entry, exit, line } = evidence(r);
      const clean = !!r.bike.last?.clean && r.flow.links > 0;
      const passed = clean && (scrub ? r.flow.last === 'SCRUB' && exit >= entry : line === 'POP');
      const speed = scrub && exit ? ` · ${entry.toFixed(1)} → ${exit.toFixed(1)} m/s` : '';
      return { passed, detail: `${line || 'Approach'} · ${clean ? 'Clean landing' : r.rush?.lastMiss ?? 'Aim past the deck'}${speed}` };
    },
  };
}

function manual(id: string, title: string, distance: number, tip: string): Lesson {
  const across = id === 'rollers';
  return {
    id, title, tip, goal: across ? 'Manual over both rollers, from 32 to 44 m.' : `Hold one continuous ${distance} m manual.`,
    keys: [across ? ['ArrowLeft', 27, 45] : ['ArrowLeft', 12, Math.max(19, 12 + distance)]],
    shape: across ? rollers(1, .14) : t => t.go(-.08, 16),
    judge(r) {
      const e = evidence(r);
      const metres = Math.floor(e.best * 10) / 10;
      return { passed: across ? e.across : e.best >= distance, detail: `${metres} m manual${across ? e.across ? ' · Both clear' : ' · Cover both crests' : ` / ${distance} m`}` };
    },
  };
}

function tricks(id: string, title: string, moves: string[], tip: string, keys: Hold[]): Lesson {
  return {
    id, title, tip, goal: `Land ${moves.join(' + ')} in one jump.`, shape: jump(7, false), keys: [...launch(7), ...keys],
    judge(r) {
      const bank = r.freestyle.banks.find(b => b.takeoffX >= 47 && b.takeoffX <= 64);
      return { passed: !!bank && moves.every(name => bank.names.includes(name)),
        detail: bank?.names.join(' + ') ?? r.rush?.lastMiss ?? 'No tricks banked' };
    },
  };
}

function skinny(id: string, title: string, offset: number, tip: string, keys: Hold[]): Lesson {
  return {
    id, title, tip, keys, goal: `Ride the entire ${offset ? 'right-hand' : 'centre'} skinny.`,
    shape(t, _, furniture) {
      t.go(-.08, 34);
      furniture.push({ kind: 'skinny', d: offset, x0: 32, x1: 54 });
    },
    judge(r) {
      const passed = r.freestyle.banks.some(b => b.names.includes('SKINNY'));
      return { passed, detail: passed ? '22 m skinny cleared' : r.freestyle.on ? r.freestyle.hud : 'Line up with the plank' };
    },
  };
}

const bonk: Lesson = {
  id: 'bonk', title: 'Nose bonk', goal: 'Bounce off the first crest. Land at 37–39 m, within 0.5 m of centre.',
  tip: 'Hold Space from 22 m, let go at 28 m to hop. Flick → then ← just before the front tyre taps dirt. Let go as it kicks you onto the stone.',
  shape(t, track, furniture) {
    rollers(1, .26)(t, track, furniture);
    t.p.rocks.push({ x0: 37, x1: 39 });
  },
  keys: [['Space', 22, 28], ['ArrowRight', 31.4, 32.6], ['ArrowLeft', 32.6, 34]],
  judge(r) {
    const { bonk, landing, offset } = evidence(r);
    return { passed: bonk >= 31.5 && bonk < 36 && landing >= 37 && landing <= 39 && offset <= .5,
      detail: landing ? `Bonk → ${landing.toFixed(1)} m · ${offset.toFixed(1)} m off centre` : bonk ? 'Bonk · Aim for stone' : 'Tap the crest nose first' };
  },
};

const bar: Hold = ['KeyX', .47, .56, 'air'];
export const disciplines: Discipline[] = [
  { name: 'Pumping', section: 'pump', coach: LOCAL_NAMES.Local, lessons: [
    pump('pump', 'Pump timing', 1, 'Hold Space before the crest. Release as the front wheel goes over, not on the climb. Missed it? Try the second hump.'),
    pump('rhythm', 'Find the rhythm', 2, 'Do one long squeeze per pair. Stand tall on the backside, then load again for the next pair.'),
    pump('chain', 'No-brake line', 4, 'Stay off S, ↓, E and B all the way to the finish. As speed builds, start each squeeze a little earlier.'),
  ] },
  { name: 'Cornering', section: 'flow', coach: LOCAL_NAMES.Racer, lessons: [
    corner('corner', 'Hold the berm', .4, 'Steer into the berm for at least 5 m and ride out.', 'Let the bank catch you. Hold A through the middle, then let go and look out of the turn.', [['KeyA', 41, 55]]),
    corner('drive', 'Press the bank', .5, 'Steer through the turn and earn a berm boost.', 'Press Space as you lean left with A. Release Space after the apex while the wall still supports you.', [['KeyA', 44, 60], ['Space', 48, 59]]),
    corner('exit', 'Faster out', .6, 'Drive the berm and exit at least 0.8 m/s faster than entry.', 'Wait for the outside bank. Hold A and Space together, stand up at 58 m, then unwind the bars.', [['KeyA', 46, 62], ['Space', 46, 58]]),
  ] },
  { name: 'Jumping', section: 'send', coach: LOCAL_NAMES.Sender, lessons: [
    flight('table', 'Clear the table', 7, 'Pop and land clean beyond the tabletop.', 'Load Space on the way down. Release just beyond the gold stripes. In the air, tap → for a quarter second to match the landing.'),
    flight('gap', 'Send the gap', 15, 'Pop the gap and land clean beyond the rollers.', 'Carry your speed down the chute. Release Space just up the face, then nudge → early in flight. Don’t hold it into a flip.'),
    flight('scrub', 'Scrub at speed', 29, 'Scrub the gap cleanly. Keep your lip speed through landing.', 'Stay tucked with Space past the lip instead of popping. Nudge → as you leave the ground. Straighten before touchdown.'),
  ] },
  { name: 'Balance', section: 'flow', coach: LOCAL_NAMES.Technician, lessons: [
    manual('manual', 'First 5 m', 5, 'Hold ← to lift the front tyre, then release. A and D steer instead of lifting.'),
    manual('balance', 'Balance point', 18, 'Hold ← longer. If the front climbs too high, feather the rear brake with B to bring it back.'),
    manual('rollers', 'Manual the rollers', 12, 'Start lifting at 27 m, well before the first roller. Keep the rear tyre planted until you pass the second.'),
  ] },
  { name: 'Freestyle', section: 'send', coach: LOCAL_NAMES.Stylist, lessons: [
    tricks('barspin', 'Barspin', ['BARSPIN'], 'Pop like the table drill. Nudge → to level out, tap X once airborne, then give the bars time to come round.', [bar]),
    tricks('pair', 'Two for one', ['BARSPIN', 'CAN-CAN'], 'Pop, nudge →, tap X. Wait until the bars come back, then tap C. Keep off the steering keys for a can-can.', [bar, ['KeyC', .94, 1.04, 'air']]),
    tricks('combo', 'Spin, whip, extend', ['360', 'WHIP', 'SUPERMAN'], 'Pop and nudge →. Tap Q, Z, Q in quick succession. Hold Y for a third of a second at the apex. Release early to catch the bike.',
      [['KeyQ', .25, .33, 'air'], ['KeyZ', .39, .51, 'air'], ['KeyQ', .46, .54, 'air'], ['KeyY', .91, 1.25, 'air']]),
  ] },
  { name: 'Technical', section: 'tech', coach: LOCAL_NAMES.Technician, lessons: [
    skinny('skinny', 'Ride the skinny', 0, 'Run straight onto the plank. Tap A lightly to counter the rightward lean. Small corrections beat a hard turn.', [['KeyA', 38, 39.3]]),
    skinny('offset', 'Thread the needle', .7, 'Move right with D, then straighten before the plank. Use tiny A or D taps to keep the load centred.', [['KeyD', 19, 25], ['KeyA', 36, 37.3]]),
    bonk,
  ] },
];

export const lessons = disciplines.flatMap(group => group.lessons.map((lesson, level) => ({ ...lesson, level, group })));
export type Drill = typeof lessons[number];
export function lessonFor(a?: Activity): Drill | undefined {
  if (a?.kind !== 'school' || a.trail !== 'school' || a.season !== undefined ||
      (a.condition !== undefined && a.condition !== 'bluebird')) return undefined;
  return lessons.find(l => l.id === a.lesson);
}
