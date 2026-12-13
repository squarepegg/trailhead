import { PathBuilder } from './ground.ts';
import { sin } from './fmath.ts';

/**
 * The default baseline slope (about 7 degrees down). A course gives each run its own baseline (`PathBuilder.slope`); every chunk
 * reads that and ends on it. This value is what tests and builders use when nothing else is given.
 */
export const S0 = -0.12;
/** The speed (m/s) at a lip that jumps are drawn for. Landings stay clean from about 0.75x to 1.4x of it. */
export const DESIGN_SPEED = 14;
const G = 9.81;
/** Bench after a steep pitch or a long landing: flatter than any baseline so the speed it built is shed before the next feature. */
const BENCH_SLOPE = -0.02;

/** Ease the trail from slope `from` onto the run's current baseline (`p.slope`) over `len` metres: the join between two sections of different grade. */
export function regrade(p: PathBuilder, from: number, len = 10): void {
  if (Math.abs(from - p.slope) < 1e-9) return;
  p.blendTo(len, p.slope, from);
}

/**
 * Rollers on a steep run. They are drawn for `grade` (12%). On steeper ground a rider coasts faster, and a crest of the same shape
 * throws them: at 23% a rider who does nothing (auto-pedalling) was in the air for half of every 14 m roller. So a roller on steeper ground is `rollStretch`
 * times longer (`stretch` 1: by the ratio of coasting speeds) and that times `lift` taller (so pumping it is still worth about as
 * much), which leaves that rider in the air about as much as on a 12% run. Mutable for `?tune` (R rebuilds the course).
 */
export const ROLL = { grade: 0.12, stretch: 1, lift: 0.5 };

/** How much longer a roller is on a run of `slope` than at `ROLL.grade`: coasting speed goes as the square root of the grade. */
export const rollStretch = (slope: number): number => {
  // A zero or negative grade or stretch (reachable from ?tune) leaves rollers at their 12% size.
  if (!(ROLL.grade > 0) || !(ROLL.stretch > 0)) return 1;
  return 1 + ROLL.stretch * (Math.sqrt(Math.max(1, -slope / ROLL.grade)) - 1);
};

/** Rolling bumps: `rolls` crest-and-trough pairs on an average downhill `slope` (default the course baseline). Rollers (not whoops or swells) stretch on steep ground (`rollStretch`). */
export function rollers(p: PathBuilder, rolls: number, roll = 14, amp = 0.9, kind: 'rollers' | 'whoops' | 'swell' = 'rollers', slope = p.slope): void {
  const x0 = p.x;
  const y0 = p.y;
  const k = kind === 'rollers' ? rollStretch(slope) : 1;
  const a = (roll / 2) * k;
  amp *= k ** ROLL.lift;
  const knots: [number, number, number][] = [[x0, y0, slope]];
  for (let i = 0; i < rolls; i++) {
    knots.push([x0 + (2 * i + 1) * a, y0 + slope * (2 * i + 1) * a + amp, slope], [x0 + (2 * i + 2) * a, y0 + slope * (2 * i + 2) * a, slope]);
  }
  p.spline(knots);
  p.features.push({ kind, x0, x1: p.x });
}

export interface JumpOptions {
  /** Ramp-in length and lip height above the baseline. 0 for a drop (flat edge, no ramp). */
  ramp: number;
  lipHeight: number;
  /** Lip slope (rise over run): 0 for a drop. */
  lipSlope: number;
  /** Where along the flight the designed landing is, metres past the lip. */
  landAt: number;
  /** If true the ground between lip and landing is a pit with a wall, not a continuous arc. */
  pit?: boolean;
  /** Length of the straight landing slope before easing back onto the baseline. */
  landLen?: number;
  /** Metres the landing surface sits under the design flight arc (default 0.45; pits use more so the wall top is generous). */
  clear?: number;
  /** Speed at the lip the flight arc is drawn for (default DESIGN_SPEED). */
  speed?: number;
  /** Metres of flat edge before the arc starts, when there is no ramp (default 5). 0 for a deck end. */
  edge?: number;
  /** The lip sits this far above the ground the run came in on (a deck end or a ledge). The landing follows the arc down to it, so the drop is the landing. */
  lipRise?: number;
  /** Slope the run enters on (default the baseline). */
  startSlope?: number;
}

/**
 * A jump with a landing built from its own flight arc: the surface follows the arc for a design-speed rider, `clear`
 * metres under it, then continues on the arc's tangent. Any rider within a range of speeds lands on a slope that is
 * nearly parallel to their flight, so landings are clean by construction. A pit swaps the arc for a hole and a wall.
 */
export function jump(p: PathBuilder, o: JumpOptions, kind: 'kicker' | 'drop' | 'bigdrop' | 'gap' | 'berm' | 'skinny' | 'stepup' | 'stepdown'): void {
  const x0 = p.x;
  const y0 = p.y;
  const clear = o.clear ?? 0.45;
  const rise = o.lipRise ?? 0;
  const startSlope = o.startSlope ?? p.slope;
  if (o.ramp > 0) p.spline([[x0, y0, startSlope], [x0 + o.ramp, y0 + p.slope * o.ramp + o.lipHeight, o.lipSlope]]);
  else if ((o.edge ?? 5) > 0) p.spline([[x0, y0, startSlope], [x0 + (o.edge ?? 5), y0 + p.slope * (o.edge ?? 5) * 0.5, 0]]);
  const lx = p.x;
  const ly = p.y + rise;
  const sl = o.ramp > 0 ? o.lipSlope : 0;
  const cos2 = 1 / (1 + sl * sl);
  const v = o.speed ?? DESIGN_SPEED;
  const kappa = G / (2 * v * v * cos2);
  const arc = (u: number) => sl * u - kappa * u * u;
  const arcSlope = (u: number) => sl - 2 * kappa * u;
  const uL = o.landAt;
  const uB = uL - Math.sqrt(clear / kappa);

  if (o.pit) {
    const floor = ly - 9;
    p.line(lx + 2.5, floor);
    // The wall's top is on the landing line, a little past where the line crosses the design arc, so the arc clears it.
    const uW = uB + 2;
    p.line(lx + uW - 1.5, floor);
    p.line(lx + uW, ly + arc(uL) - clear + arcSlope(uL) * (uW - uL));
    p.pits.push({ x0: lx, x1: lx + uW });
  } else if (rise > 0) {
    // A deck end or ledge: the ground stays on its own line until the arc's landing falls below it.
    const base = p.y;
    const n = Math.ceil(uL / 0.25);
    for (let i = 1; i <= n; i++) {
      const u = (uL * i) / n;
      p.line(lx + u, Math.min(base + p.slope * u, ly + arc(u) - clear));
    }
  } else {
    const a1 = 3.5;
    p.spline([[lx, ly, sl], [lx + a1, ly + arc(a1) - clear, arcSlope(a1)]]);
    const n = Math.ceil((uL - a1) / 0.5);
    for (let i = 1; i <= n; i++) {
      const u = a1 + ((uL - a1) * i) / n;
      p.line(lx + u, ly + arc(u) - clear);
    }
  }
  // Straight landing slope on the arc's tangent, then ease back onto the baseline.
  const mL = arcSlope(uL);
  const lin = o.landLen ?? 5;
  p.line(lx + uL + lin, ly + arc(uL) - clear + mL * lin);
  p.blendTo(9, p.slope, mL);
  p.features.push({ kind, x0, x1: p.x, lip: lx });
}

/** Step-up kicker into an arc landing. */
export const kicker = (p: PathBuilder, lipHeight = 1.6): void =>
  jump(p, { ramp: 8, lipHeight, lipSlope: 0.7, landAt: 18 }, 'kicker');

/** Flat edge into a steep arc landing. */
export const drop = (p: PathBuilder): void => jump(p, { ramp: 0, lipHeight: 0, lipSlope: 0, landAt: 11 }, 'drop');

/** A big kicker over a hole: needs speed to clear. */
export const gap = (p: PathBuilder): void => jump(p, { ramp: 9, lipHeight: 2, lipSlope: 0.7, landAt: 13, pit: true, clear: 1.2, speed: 10, landLen: 22 }, 'gap');

/**
 * A double: a kicker, a trough with steep walls, then a flat table and a drop. A rider with speed (and a pop at the lip) clears the
 * trough and lands on the table; one who is short lands in the trough or on the wall, which is a hard hit (a case, a stall, a crash),
 * and one who is only just short has to get out of the hole. Not fair to a rider who does nothing: that is the point.
 */
export function double(p: PathBuilder): void {
  const x0 = p.x;
  const y0 = p.y;
  const sl = 0.65;
  const v = 11;
  p.spline([[x0, y0, p.slope], [x0 + 8, y0 + p.slope * 8 + 1.3, sl]]);
  const lx = p.x;
  const ly = p.y;
  const kappa = (G * (1 + sl * sl)) / (2 * v * v);
  const uW = 13.5;
  const top = ly + sl * uW - kappa * uW * uW - 0.9;
  const floor = top - 2.6;
  p.line(lx + 1.5, floor);
  p.line(lx + uW - 1.2, floor);
  p.line(lx + uW, top);
  p.pits.push({ x0: lx, x1: lx + uW });
  p.line(lx + uW + 8, top + p.slope * 8);
  jump(p, { ramp: 0, lipHeight: 0, lipSlope: 0, landAt: 12, speed: v, edge: 3 }, 'drop');
  const tail = p.features.pop()!;
  p.features.push({ kind: 'double', x0, x1: tail.x1, lip: lx });
}

/** Short planks with holes between them. */
export function bridge(p: PathBuilder, gaps = 2, gapLen = 3.2, plank = 6): void {
  const x0 = p.x;
  p.line(p.x + 4, p.y + p.slope * 4);
  for (let i = 0; i < gaps; i++) {
    const x = p.x;
    const y = p.y;
    // The far side sits a little lower, so a wheel lands on the plank instead of catching its edge.
    const yEnd = y + p.slope * gapLen - 0.25;
    // Chamfered edges so a wheel rolls over them instead of hitting a corner.
    p.line(x + 0.4, y - 0.4);
    p.line(x + 0.9, y - 4);
    p.line(x + gapLen - 0.9, yEnd - 4);
    p.line(x + gapLen - 0.4, yEnd - 0.4);
    p.line(x + gapLen, yEnd);
    p.pits.push({ x0: x, x1: x + gapLen });
    p.line(p.x + plank, p.y + p.slope * plank);
  }
  p.features.push({ kind: 'bridge', x0, x1: p.x });
}

/** A whole step-down: a flat edge and a long arc landing 5 m or more below. Speed-forgiving because the landing is the arc. */
export const bigDrop = (p: PathBuilder): void => jump(p, { ramp: 0, lipHeight: 0, lipSlope: 0, landAt: 16, speed: 16 }, 'bigdrop');

/** A scoop to compress in, then a steep wall that throws you up: pump the dip, hit the wall. */
export function berm(p: PathBuilder): void {
  const x0 = p.x;
  const y0 = p.y;
  p.spline([[x0, y0, p.slope], [x0 + 11, y0 + p.slope * 11 - 3, 0]]);
  jump(p, { ramp: 9, lipHeight: 4, lipSlope: 0.85, landAt: 20, startSlope: 0, speed: 13 }, 'berm');
  p.features[p.features.length - 1]!.x0 = x0;
}

/** A raised plank: ramp up, a long narrow deck, and a step off its end onto an arc landing. Speed holds you on it; the end is a drop. */
export function skinny(p: PathBuilder, plank = 14, h = 2.4): void {
  const x0 = p.x;
  const y0 = p.y;
  const ramp = 8;
  const xs: number[] = [];
  const ys: number[] = [];
  // Ramp deck: eases from the ground up to deck height.
  const n = Math.ceil(ramp / 0.25);
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = x0 + ramp * t;
    xs.push(x);
    ys.push(y0 + p.slope * ramp * t + h * (3 * t * t - 2 * t * t * t));
  }
  const xe = x0 + ramp + plank;
  xs.push(xe);
  ys.push(y0 + p.slope * (ramp + plank) + h);
  p.decks.push({ xs, ys });
  // The ground runs on underneath; the deck end is the lip of a drop.
  p.line(xe, y0 + p.slope * (ramp + plank));
  jump(p, { ramp: 0, lipHeight: 0, lipSlope: 0, landAt: 11, edge: 0, lipRise: h, speed: 12 }, 'skinny');
  p.features[p.features.length - 1]!.x0 = x0;
}

/** Logs across the trail: roll them and lose speed, or pop over them. */
export function logs(p: PathBuilder, count = 3, spacing = 9, h = 0.3): void {
  const x0 = p.x;
  for (let i = 0; i < count; i++) {
    p.line(p.x + spacing, p.y + p.slope * spacing);
    const x = p.x;
    const y = p.y;
    for (const [dx, f] of [[0.12, 0.35], [0.3, 0.8], [0.55, 1], [0.8, 0.8], [0.98, 0.35], [1.1, 0]] as const) p.line(x + dx, y + p.slope * dx + h * f);
  }
  p.line(p.x + 4, p.y + p.slope * 4);
  p.features.push({ kind: 'logs', x0, x1: p.x });
}

/** A rhythm of short steep bumps. */
export const whoops = (p: PathBuilder, n = 5): void => rollers(p, n, 7, 0.8, 'whoops');

/** A long, big swell: terrain with a real shape. */
export const swell = (p: PathBuilder, amp: number): void => rollers(p, 1, 30, amp, 'swell');

/**
 * A drop-in: ease onto a steep pitch, hold it, ease out onto a bench. The descent is the point: it builds speed the rider has to
 * manage (brake on the face, carry it through the bench). Ends on the run's baseline (`p.slope`) like every chunk; `from` is the
 * slope the ground arrives on, when a new run with a different baseline starts here.
 */
export function steep(p: PathBuilder, slope = p.slope - 0.18, len = 30, kind: 'steep' | 'slab' = 'steep', from = p.slope): void {
  const x0 = p.x;
  p.blendTo(8, slope, from);
  const faceStart = p.x;
  p.line(p.x + len, p.y + slope * len);
  p.blendTo(12, BENCH_SLOPE, slope);
  const faceEnd = p.x;
  p.line(p.x + 22, p.y + BENCH_SLOPE * 22);
  p.blendTo(8, p.slope, BENCH_SLOPE);
  if (kind === 'slab') p.rocks.push({ x0: faceStart - 4, x1: faceEnd });
  p.features.push({ kind, x0, x1: p.x });
}

/** How much steeper than the run's baseline a rock slab is. */
export const SLAB_OVER = 0.22;

/** A rock slab: a steeper, shorter pitch of bare rock. Less grip than dirt, so it is braked on early and rolled straight. */
export const slab = (p: PathBuilder, from = p.slope): void => steep(p, p.slope - SLAB_OVER, 24, 'slab', from);

/** A table: a ramp onto a flat top and a drop-off landing. Roll it, pop it, or throw tricks off the end. */
export function table(p: PathBuilder): void {
  const x0 = p.x;
  const ramp = 7;
  p.spline([[x0, p.y, p.slope], [x0 + ramp, p.y + p.slope * ramp + 1.3, 0]]);
  p.line(p.x + 7, p.y);
  jump(p, { ramp: 0, lipHeight: 0, lipSlope: 0, landAt: 12, speed: 14, edge: 0 }, 'drop');
  const tail = p.features.pop()!;
  p.features.push({ kind: 'table', x0, x1: tail.x1, lip: tail.lip });
}

/**
 * The shapes of the stage (c) features. Mutable for `?tune` (R rebuilds the course). Heights in metres over the lip or the ground,
 * slopes as rise over run (negative is down).
 */
export const SHAPE = {
  /** Step-up: a kicker into a landing near the top of its arc, so the landing sits above the lip (a tabled step-up, A-Line style). */
  stepUpLip: 0.75,
  stepUpLand: 12,
  /** Step-down: a low kicker into a long arc landing well below the lip. */
  stepDownLip: 0.35,
  stepDownLand: 22,
  /** Rock roll: a rollover, a steep face of bare rock, then a compression back onto the run. */
  rockFace: -0.7,
  rockLen: 9,
  rockRollover: 8,
  rockOut: 12,
  /** Wallride: a wooden wall this high over the trail at its middle, this long. It holds you above `WALL.stickSpeed`. */
  wallHeight: 3,
  wallLen: 30,
  /** Manual pad: a low tabletop this high over the trail, with ramps this long and a top this long, ridden on the back wheel. */
  padHeight: 0.3,
  padRamp: 4,
  padLen: 10,
  /**
   * Fork: a deck (the high line) starts `forkHop` over the trail and runs `forkLen` at `forkSteeper` steeper than the run; the trail
   * (the low line) dips `forkDepth` under the baseline and runs over roots to `forkOut` under it, so the deck's end is a drop onto it.
   */
  forkHop: 0.45,
  forkLen: 32,
  forkSteeper: 0.04,
  forkDepth: 1.8,
  forkOut: 1.8,
  /** The low line rolls into its gully on the flight arc of a rider this fast (m/s), so only a faster one leaves the ground there. */
  forkRollSpeed: 18,
  /** Roots in the low line: this high, this far apart. */
  rootHeight: 0.15,
  rootGap: 1.6,
};

/**
 * A step-up: kick up onto a landing higher than the lip. The landing is the design arc near its top, filled in (a tabled step-up),
 * so a rider who is short rolls up its face and one who carries speed lands on top. The move: land on top (`zone`).
 */
export function stepUp(p: PathBuilder): void {
  const landAt = SHAPE.stepUpLand;
  jump(p, { ramp: 8, lipHeight: 1.4, lipSlope: SHAPE.stepUpLip, landAt, landLen: 6 }, 'stepup');
  const f = p.features[p.features.length - 1]!;
  // The top runs from just short of the design landing to where it eases back down onto the run.
  f.zone = { x0: f.lip! + landAt - 1, x1: f.x1 };
}

/** A step-down: a low kicker and a long arc landing well below the lip. Forgiving long and short. The move: land in the sweet spot (`zone`). */
export function stepDown(p: PathBuilder): void {
  const landAt = SHAPE.stepDownLand;
  jump(p, { ramp: 6, lipHeight: 0.8, lipSlope: SHAPE.stepDownLip, landAt, speed: 15, landLen: 8 }, 'stepdown');
  const f = p.features[p.features.length - 1]!;
  f.zone = { x0: f.lip! + landAt - 5, x1: f.lip! + landAt + 5 };
}

/**
 * A rock roll: roll over the top, down a steep face of bare rock and through the compression at the bottom. Brakes barely bite on
 * rock (`TUNING.rockGrip`), so it is ridden committed. The move: roll the face (`zone`) without touching the brake.
 */
export function rockRoll(p: PathBuilder): void {
  const x0 = p.x;
  const base = p.slope;
  p.line(p.x + 4, p.y + base * 4);
  const top = p.x;
  p.blendTo(SHAPE.rockRollover, SHAPE.rockFace, base);
  const face = p.x;
  p.line(p.x + SHAPE.rockLen, p.y + SHAPE.rockFace * SHAPE.rockLen);
  const bottom = p.x;
  p.blendTo(SHAPE.rockOut, base, SHAPE.rockFace);
  p.line(p.x + 6, p.y + base * 6);
  p.rocks.push({ x0: top - 1, x1: bottom + 3 });
  p.features.push({ kind: 'rockroll', x0, x1: p.x, zone: { x0: face - 2, x1: bottom } });
}

/**
 * A wallride: a wooden wall over the trail that rises to `SHAPE.wallHeight` and comes back down. It holds you only above
 * `WALL.stickSpeed`; slower and you slide off onto the dirt under it. The push-off is the wall's way down: pump it. The move: ride
 * the wall (`zone`) end to end.
 */
export function wallride(p: PathBuilder): void {
  const x0 = p.x;
  const y0 = p.y;
  const base = p.slope;
  const L = SHAPE.wallLen;
  const h = SHAPE.wallHeight;
  const xs: number[] = [];
  const ys: number[] = [];
  const n = Math.ceil(L / 0.25);
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    xs.push(x0 + L * t);
    ys.push(y0 + base * L * t + h * sin(Math.PI * t) ** 2);
  }
  p.decks.push({ xs, ys, wall: true });
  p.line(x0 + L, y0 + base * L);
  p.line(p.x + 6, p.y + base * 6);
  p.features.push({ kind: 'wallride', x0, x1: p.x, zone: { x0, x1: x0 + L } });
}

/**
 * A manual pad: a low tabletop with a ramp up, a top that follows the run, and a ramp down. Rolled, it is a bump. The move:
 * ride its top (`zone`) on the back wheel. `rock` makes it a slab of bare rock (tech sections).
 */
export function manualPad(p: PathBuilder, rock = false): void {
  const x0 = p.x;
  const base = p.slope;
  const h = SHAPE.padHeight;
  p.line(p.x + 3, p.y + base * 3);
  const ramp = SHAPE.padRamp;
  p.spline([[p.x, p.y, base], [p.x + ramp, p.y + base * ramp + h, base]]);
  const top = p.x;
  p.line(p.x + SHAPE.padLen, p.y + base * SHAPE.padLen);
  const end = p.x;
  p.spline([[p.x, p.y, base], [p.x + ramp, p.y + base * ramp - h, base]]);
  p.line(p.x + 6, p.y + base * 6);
  if (rock) p.rocks.push({ x0: top - ramp, x1: end + ramp });
  p.features.push({ kind: 'manual', x0, x1: p.x, zone: { x0: top, x1: end } });
}

/**
 * A fork: two lines through the same stretch. The high line is a deck that starts `SHAPE.forkHop` over the trail: hop onto it and it
 * runs smooth and fast to a drop off its end. Miss the hop and you ride the low line under it, down into a gully of roots and back
 * up, slower. The move: ride the deck (`zone`) and land its drop clean.
 */
export function fork(p: PathBuilder): void {
  const x0 = p.x;
  const base = p.slope;
  p.line(p.x + 6, p.y + base * 6);
  const xh = p.x;
  const yh = p.y;
  const L = SHAPE.forkLen;
  const xs: number[] = [];
  const ys: number[] = [];
  const n = Math.ceil(L / 0.5);
  for (let i = 0; i <= n; i++) {
    xs.push(xh + (L * i) / n);
    ys.push(yh + SHAPE.forkHop + ((base - SHAPE.forkSteeper) * L * i) / n);
  }
  p.decks.push({ xs, ys, hop: true });
  // The low line: rolls off into the gully on a fast rider's arc (so nobody is thrown into it), runs its floor over roots, and comes
  // out to `forkOut` under the baseline at the deck's end.
  const D = SHAPE.forkDepth;
  const kappa = G / (2 * SHAPE.forkRollSpeed ** 2);
  const uA = Math.sqrt((0.6 * D) / kappa);
  for (let u = 0.25; u <= uA; u += 0.25) p.line(xh + u, yh + base * u - kappa * u * u);
  const s = 2 * kappa * uA;
  p.spline([[p.x, p.y, base - s], [p.x + (0.8 * D) / s, yh + base * (p.x - xh + (0.8 * D) / s) - D, base]]);
  while (p.x + SHAPE.rootGap + 3 < xh + L) {
    p.line(p.x + SHAPE.rootGap - 0.6, p.y + base * (SHAPE.rootGap - 0.6));
    const rx = p.x;
    const ry = p.y;
    for (const [dx, f] of [[0.15, 0.6], [0.3, 1], [0.45, 0.6], [0.6, 0]] as const) p.line(rx + dx, ry + base * dx + SHAPE.rootHeight * f);
  }
  p.spline([[p.x, p.y, base], [xh + L, yh + base * L - SHAPE.forkOut, base]]);
  const rise = ys[ys.length - 1]! - p.y;
  jump(p, { ramp: 0, lipHeight: 0, lipSlope: 0, landAt: 12, edge: 0, lipRise: rise, speed: 14 }, 'drop');
  const tail = p.features.pop()!;
  p.features.push({ kind: 'fork', x0, x1: tail.x1, lip: tail.lip, zone: { x0: xh, x1: xh + L } });
}
