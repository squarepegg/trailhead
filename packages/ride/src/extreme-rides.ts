import { glide, pitch, ride, type Leg, type Side } from './long-rides.ts';
import type { Natural } from './tread.ts';
import { TROUGH } from './rush.ts';

// A long roll onto bedrock, then a broad concave transition to keep the
// wheels under load. The last metres are still downhill into the takeoff.
function face(length: number, grade: number, exit: number): Leg {
  return s => {
    const x0 = s.x, x1 = x0 + length - 42;
    s.slabs.push({ x0: x0 + 11, x1 });
    s.x += length;
    return t => {
      pitch(t, x1, grade, 32);
      t.p.features.push({ kind: 'chute', x0, x1 });
      pitch(t, x1 + 42, exit, 41);
    };
  };
}

// Solid tops have a rollable deck. The knuckle starts a steepening catch
// slope: more speed buys distance, but there's a real bottom to overshoot.
export function sender(rise: number, ramp: number, deck: number, catchGrade: number, reach: number, ravine = false): Leg {
  return s => {
    const x0 = s.x, trough = x0 + TROUGH, lip = trough + ramp;
    const knuckle = lip + deck, end = lip + reach;
    s.x = end + 28;
    return t => {
      const p = t.p, low = p.y + TROUGH * t.m / 2, top = low + rise;
      p.spline([[x0, p.y, t.m], [trough, low, 0], [lip, top, 2 * rise / ramp]]);
      const landing = ravine ? top - 8 : top;
      if (ravine) {
        p.line(lip + .35, top + .05);
        p.line(lip + 3, top - 28);
        p.line(knuckle - 2, top - 31);
        p.line(knuckle, landing);
        p.pits.push({ x0: lip + .35, x1: knuckle });
      } else {
        p.spline([[lip, top, 2 * rise / ramp], [lip + 2, top + .6, 0], [knuckle - 2, top + .3, -.04], [knuckle, top, -.22]]);
        p.cases.push({ x0: lip + 1, x1: knuckle });
      }
      const catchY = landing - 6 * catchGrade;
      p.spline([[knuckle, landing, -.22], [knuckle + 9, catchY, -catchGrade],
        [end, catchY - (end - knuckle - 9) * catchGrade, -catchGrade]]);
      p.features.push({ kind: ravine ? 'gap' : 'table', x0, lip, x1: end, zone: { x0: knuckle, x1: end } });
      t.m = -catchGrade;
      pitch(t, end + 28, .12, 27);
    };
  };
}

// Bearing is surveyed alongside the profile, never advanced on a retry.
function hillside(terrain: Natural['terrain'], bearing: number) {
  const natural: Natural = { terrain, turns: [], traverses: [], gravel: [], loose: [] };
  function bend(length: number, to: number, grade: number, timber = false): Leg {
    return s => {
      const x0 = s.x + 28, x1 = x0 + length;
      natural.turns.push({ x0, x1, from: bearing, to });
      if (timber) (natural.walls ??= []).push({ x0, x1, side: to > bearing ? -1 : 1 });
      bearing = to;
      s.x = x1 + 15;
      return t => {
        pitch(t, x0, grade, 24);
        pitch(t, x1 + 15, grade);
        t.p.features.push({ kind: 'berm', x0, x1 });
      };
    };
  }
  return { natural, bend };
}

function afterburn() {
  const { natural, bend } = hillside('summit', -.64);
  natural.bigAir = true;
  natural.banks = { x0: 0, x1: Infinity };
  natural.traverses.push({ x0: 32, x1: 110, side: 1 });
  return ride({ id: 'afterburn', name: 'Afterburn', hue: 15, grade: 'double-black',
    style: 'Big air', minutes: '1–2', width: 1.85, swing: 0, natural,
    about: 'Four giant tabletops. Brake to 80 km/h before the ramp. Release Space up the face, tap X in flight and match the landing.' },
  ['drop-in', 'Redline', glide(16, -.03), face(124, 1.4, .33), sender(4.3, 12, 15, .68, 76)],
  ['flow', 'Over the saddle', bend(62, .85, .12), glide(68, .63), sender(3.5, 10, 12, .55, 49)],
  ['send', 'Hang time', glide(48, .52), sender(4.8, 11, 16, .7, 57), bend(55, -.72, .08)],
  ['send', 'The last chair', face(140, 1.23, .37), sender(5.2, 14, 19, .76, 79), glide(63, .09)]);
}

function crossing(length: number, height: number, half: number, side: Side, bend = 0): Leg {
  return glide(length + 36, .16, (s, start) => {
    const x0 = start + 18, x1 = x0 + length;
    s.obstacles.push({ kind: 'bridge', x0, x1, half, d: side * .49, rise: height, bend });
    if (bend) s.bypass(x0, x1, side);
  });
}

function sawtooth() {
  const { natural, bend } = hillside('forest', -.7);
  return ride({ id: 'sawtooth', name: 'Sawtooth', hue: 175, grade: 'double-black',
    style: 'North Shore · Wall rides', minutes: '1–2', width: 1.65, swing: 0, natural,
    about: 'Ride the high bridges or slip past on dirt. Enter wide, carry speed onto the striped timber walls and carve back down before the end.' },
  ['drop-in', 'The trestle', glide(40, .28), crossing(67, 3.6, .94, 1), bend(63, .93, .14, true)],
  ['tech', 'Switchblade', glide(39, .41), bend(36, -.52, .09), crossing(56, 2.25, .65, -1, -.43)],
  ['flow', 'Velodrome', bend(71, 1.23, .17, true), bend(58, -.46, .11, true)],
  ['send', 'Canopy run', crossing(86, 4.6, .83, -1), glide(41, .32), bend(55, .89, .15, true), glide(51, .19)]);
}

export const EXTREME_RIDES = [afterburn(), sawtooth()];
