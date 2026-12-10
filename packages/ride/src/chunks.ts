import { PathBuilder } from './ground.ts';

/** Baseline slope between features: a steady 5.7 degrees down, so riders carry speed through the whole course. */
export const S0 = -0.1;
/** The speed (m/s) at a lip that jumps are drawn for. Landings stay clean from about 0.75x to 1.4x of it. */
export const DESIGN_SPEED = 14;
const G = 9.81;

/** Rolling bumps: `rolls` crest-and-trough pairs. */
export function rollers(p: PathBuilder, rolls: number, roll = 16, amp = 0.9): void {
  const x0 = p.x;
  const y0 = p.y;
  const a = roll / 2;
  const knots: [number, number, number][] = [[x0, y0, S0]];
  for (let i = 0; i < rolls; i++) {
    knots.push([x0 + (2 * i + 1) * a, y0 + S0 * (2 * i + 1) * a + amp, S0], [x0 + (2 * i + 2) * a, y0 + S0 * (2 * i + 2) * a, S0]);
  }
  p.spline(knots);
  p.features.push({ kind: 'rollers', x0, x1: p.x });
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
}

/**
 * A jump with a landing built from its own flight arc: the surface follows the arc for a design-speed rider, `clear`
 * metres under it, then continues on the arc's tangent. Any rider within a range of speeds lands on a slope that is
 * nearly parallel to their flight, so landings are clean by construction. A pit swaps the arc for a hole and a wall.
 */
export function jump(p: PathBuilder, o: JumpOptions, kind: 'kicker' | 'drop' | 'gap'): void {
  const x0 = p.x;
  const y0 = p.y;
  const clear = o.clear ?? 0.45;
  if (o.ramp > 0) p.spline([[x0, y0, S0], [x0 + o.ramp, y0 + S0 * o.ramp + o.lipHeight, o.lipSlope]]);
  else p.spline([[x0, y0, S0], [x0 + 5, y0 + S0 * 2.5, 0]]);
  const lx = p.x;
  const ly = p.y;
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
  const lin = o.landLen ?? 9;
  p.line(lx + uL + lin, ly + arc(uL) - clear + mL * lin);
  p.blendTo(12, S0, mL);
  p.features.push({ kind, x0, x1: p.x, lip: lx });
}

/** Step-up kicker into an arc landing. */
export const kicker = (p: PathBuilder, lipHeight = 1.6): void =>
  jump(p, { ramp: 8, lipHeight, lipSlope: 0.7, landAt: 18 }, 'kicker');

/** Flat edge into a steep arc landing. */
export const drop = (p: PathBuilder): void => jump(p, { ramp: 0, lipHeight: 0, lipSlope: 0, landAt: 11 }, 'drop');

/** A big kicker over a hole: needs speed to clear. */
export const gap = (p: PathBuilder): void => jump(p, { ramp: 9, lipHeight: 2, lipSlope: 0.7, landAt: 19, pit: true, clear: 1.4, speed: 12, landLen: 22 }, 'gap');

/** Short planks with holes between them. */
export function bridge(p: PathBuilder, gaps = 2, gapLen = 3.2, plank = 6): void {
  const x0 = p.x;
  p.line(p.x + 4, p.y + S0 * 4);
  for (let i = 0; i < gaps; i++) {
    const x = p.x;
    const y = p.y;
    // The far side sits a little lower, so a wheel lands on the plank instead of catching its edge.
    const yEnd = y + S0 * gapLen - 0.25;
    // Chamfered edges so a wheel rolls over them instead of hitting a corner.
    p.line(x + 0.4, y - 0.4);
    p.line(x + 0.9, y - 4);
    p.line(x + gapLen - 0.9, yEnd - 4);
    p.line(x + gapLen - 0.4, yEnd - 0.4);
    p.line(x + gapLen, yEnd);
    p.pits.push({ x0: x, x1: x + gapLen });
    p.line(p.x + plank, p.y + S0 * plank);
  }
  p.features.push({ kind: 'bridge', x0, x1: p.x });
}
