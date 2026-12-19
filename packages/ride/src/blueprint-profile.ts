import { APPROACH, drawPiece, LIMITS, STEP_X, type Blueprint } from './blueprint.ts';
import type { Furniture } from './freestyle.ts';
import { PathBuilder } from './ground.ts';
import { Plan } from './plan.ts';

export interface Projection {
  starts: number[];
  length: number;
  drop: number;
  sx: number;
  sy: number;
}

/** Both graphs draw the collision polylines, not a schematic of the feature names.
 * Return the projection as well, so picking and sculpting use the displayed scale. */
export function profile(canvas: HTMLCanvasElement, b: Blueprint, focus?: number): Projection {
  const c = canvas.getContext('2d')!;
  const p = new PathBuilder(-.08);
  const furniture: Furniture[] = [];
  const piece = focus === undefined ? undefined : b.pieces[focus];
  const pieces = piece ? [piece] : b.pieces;
  const starts: number[] = [];
  for (const f of pieces) {
    starts.push(p.x);
    drawPiece(p, f, furniture);
  }
  const w = canvas.width, h = canvas.height;
  const left = piece ? APPROACH : 0;
  let hi = -Infinity, lo = Infinity;
  const measure = (xs: number[], ys: number[]) => {
    for (let i = 0; i < xs.length; i++) {
      if (xs[i]! < left) continue;
      hi = Math.max(hi, ys[i]!);
      lo = Math.min(lo, ys[i]!);
    }
  };
  measure(p.xs, p.ys);
  for (const deck of p.decks) measure(deck.xs, deck.ys);
  if (piece?.kind === 'earth') {
    // Keep a fixed datum under the pointer while a crest is being raised.
    hi = p.ys[p.xs.indexOf(left)]! + LIMITS.height[1] / 10;
    lo = p.y + LIMITS.height[0] / 10;
  }
  const sx = (w - 40) / (p.x - left);
  const sy = (h - 80) / Math.max(hi - lo, 4);
  const X = (x: number) => 20 + (x - left) * sx;
  const Y = (y: number) => 48 + (hi - y) * sy;
  c.fillStyle = '#102e34';
  c.fillRect(0, 0, w, h);
  c.strokeStyle = '#24494b'; c.lineWidth = 2;
  c.beginPath();
  for (let i = 20; i < w; i += 40) { c.moveTo(i, 0); c.lineTo(i, h); }
  for (let i = 8; i < h; i += 40) { c.moveTo(0, i); c.lineTo(w, i); }
  c.stroke();
  const line = (xs: number[], ys: number[], color: string, fill = false) => {
    c.beginPath(); c.strokeStyle = color; c.lineWidth = 5;
    for (let i = 0; i < xs.length; i++) if (xs[i]! >= left) c.lineTo(X(xs[i]!), Y(ys[i]!));
    c.stroke();
    if (fill) {
      c.lineTo(X(p.x), h); c.lineTo(X(left), h); c.closePath();
      c.fillStyle = '#487a69aa'; c.fill();
    }
  };
  line(p.xs, p.ys, '#8de0bb', true);
  for (const deck of p.decks) line(deck.xs, deck.ys, '#eab573');
  for (const item of furniture) {
    const i = p.xs.indexOf(item.x0);
    line([item.x0, item.x1], [p.ys[i]! + .3, p.ys[i + 1]! + .3], '#fbc365');
  }
  if (piece?.kind === 'berm') {
    // Show the bank from overhead instead of another straight grade.
    const plan = new Plan(p.x, p.features, 0, undefined, .42);
    const dz = plan.at(p.x).z;
    c.beginPath(); c.strokeStyle = '#ffb74d'; c.lineWidth = 9;
    for (let x = left; x <= p.x; x += .5) {
      c.lineTo(X(x), h / 2 + (plan.at(x).z - dz / 2) * (h - 90) / Math.max(8, Math.abs(dz)));
    }
    c.stroke();
  }
  c.fillStyle = '#ffeac8'; c.font = 'bold 23px system-ui';
  for (const [i, start] of starts.entries()) {
    const end = starts[i + 1] ?? p.x;
    if (!piece) {
      c.fillStyle = '#ffffff40'; c.fillRect(X(start), 0, 2, h);
      c.fillStyle = '#fff3d8'; c.fillText(`${i + 1}`, X(start) + 5, 26);
    }
    for (const prop of pieces[i]!.decor) {
      const x = X(start + APPROACH + (end - start - APPROACH) * prop.at / 100);
      c.fillStyle = '#ff8856'; c.fillRect(x - 2, h - 29, 4, 24);
      c.fillRect(prop.side === 1 ? x : x - 15, h - 29, 15, 11);
    }
  }
  if (piece?.kind === 'earth') {
    for (let i = 0; i < piece.heights.length; i++) {
      const x = left + STEP_X * (i + 1);
      c.beginPath(); c.arc(X(x), Y(p.ys[p.xs.indexOf(x)]!), 12, 0, Math.PI * 2);
      c.fillStyle = '#ffb74d'; c.fill();
      c.lineWidth = 4; c.strokeStyle = '#102e34'; c.stroke();
    }
  }
  return { starts, length: p.x, drop: -p.y, sx, sy };
}
