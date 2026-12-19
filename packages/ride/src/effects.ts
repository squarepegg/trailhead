import { Vector3, type PerspectiveCamera } from 'three';
import { hash01, INK } from './ink.ts';
import type { View } from './render.ts';
import { wetCrossing } from './signature.ts';

const TAU = 2 * Math.PI;
const quiet = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)');
export const reducedMotion = () => !!quiet && quiet.matches;

/** Knives of ink fan out from the contact patch. A hollow centre leaves
 * the tyres visible, even in the last frame of a very flat landing. */
function strike({ ctx, W, H, fx, helmet }: View): void {
  const t = 1 - fx.burst;
  const r = Math.min(W, H) * (.12 + .23 * Math.sqrt(t));
  ctx.save();
  ctx.translate(helmet ? W / 2 : fx.strikeX, helmet ? H * .88 : fx.strikeY);
  ctx.scale(r, r * .48);
  ctx.globalAlpha = Math.min(1, fx.burst * 2);
  for (let i = 0; i < 30; i++) {
    const h = hash01(i + 17);
    const d = .24 + .24 * h + t * .37;
    const len = (.34 + .46 * hash01(i)) * (1 - t * .7);
    ctx.rotate(TAU / 30);
    ctx.fillStyle = i % 3 === 0 ? INK.ink : i % 3 === 1 ? '#ffb53d' : '#fffbe3';
    ctx.beginPath();
    ctx.moveTo(d, 0);
    ctx.lineTo(d + .08, -.022 - .03 * h);
    ctx.lineTo(d + len, .045 * h);
    ctx.lineTo(d + .05, .018);
    ctx.closePath();
    ctx.fill();
    if (h > .48) {
      ctx.beginPath();
      ctx.ellipse(d + len + .05, .05, .035, .017, 0, 0, TAU);
      ctx.fill();
    }
  }
  ctx.restore();
}

/** Mud dries at the gasket after the larger wet splashes slide off. Each
 * spot grows in place; it never crosses the central riding line. */
function gasket({ ctx, W, H }: View, mud: number): void {
  ctx.save();
  const scale = Math.min(W, H);
  for (let i = 0; i < mud * 46; i++) {
    const seed = i * 7 + 101;
    const x = W * .145 * hash01(seed);
    const y = H * hash01(seed + 1);
    const r = scale * (.003 + .024 * hash01(seed + 2) ** 3) * Math.min(1, mud * 46 - i);
    ctx.save();
    ctx.translate(i % 2 ? x : W - x, y);
    ctx.rotate(hash01(seed + 3) - .5);
    ctx.scale(r, r);
    ctx.fillStyle = i % 3 ? '#311e16b5' : '#7445259f';
    ctx.beginPath();
    ctx.moveTo(0, -1);
    ctx.bezierCurveTo(1.75, -.8, .3, 1.25, .28, 2.2);
    ctx.bezierCurveTo(.04, 1.52, -1.93, -.92, 0, -1);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(1.2, -.56, .29, 0, TAU);
    ctx.moveTo(-1.27, 1.4);
    ctx.arc(-1.45, 1.4, .18, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = '#fbeaca70';
    ctx.lineWidth = .12;
    ctx.beginPath();
    ctx.arc(.03, -.16, .6, 3.65, 4.9);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

/** Two slashed, screened side panels frame the actual arrested tumble. */
function crash({ ctx, W, H, run }: View): void {
  const size = Math.min(W, H);
  ctx.save();
  ctx.lineJoin = 'round';
  for (const side of [-1, 1]) {
    ctx.save();
    if (side === 1) { ctx.translate(W, H); ctx.rotate(Math.PI); }
    ctx.beginPath();
    ctx.moveTo(-10, -10);
    ctx.lineTo(.29 * W, -10);
    ctx.lineTo(.075 * W, H + 10);
    ctx.lineTo(-10, H + 10);
    ctx.closePath();
    ctx.fillStyle = side === 1 ? '#f25232bb' : '#ffaf36bd';
    ctx.fill();
    ctx.lineWidth = 14;
    ctx.strokeStyle = INK.ink;
    ctx.stroke();
    ctx.lineWidth = 6;
    ctx.strokeStyle = INK.paper;
    ctx.stroke();
    ctx.clip();
    ctx.fillStyle = '#13233855';
    ctx.beginPath();
    const spacing = Math.max(9, size * .023);
    for (let y = 0; y < H; y += spacing) for (let x = 0; x < W * .29; x += spacing) {
      ctx.moveTo(x + spacing * .34, y);
      ctx.arc(x, y, spacing * .34 * (1 - x / (.29 * W)), 0, TAU);
    }
    ctx.fill();
    ctx.restore();
  }
  ctx.translate(W * .26, H * .34);
  ctx.rotate(-.15);
  ctx.scale(size, size);
  ctx.fillStyle = '#fff0ac';
  ctx.strokeStyle = INK.ink;
  ctx.lineWidth = .009;
  ctx.beginPath();
  for (let i = 0; i < 32; i++) {
    const a = TAU * i / 32;
    const r = i % 2 ? .109 : .137 + .065 * hash01(i + 5);
    ctx.lineTo(1.36 * r * Math.cos(a), r * .87 * Math.sin(a));
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.font = 'italic 1000 80px system-ui,sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.scale(.001, .001);
  const word = run.lastCrash === 'washout' || run.lastCrash === 'spinout' ? 'SKRR!' : run.lastCrash === 'cliff' ? 'WHOA!' : 'KRAK!';
  ctx.lineWidth = 14;
  ctx.strokeText(word, 1, 5, 283);
  ctx.fillStyle = '#f94b24';
  ctx.fillText(word, 0, 0, 283);
  ctx.restore();
}

// A single uninterrupted brush stroke per glyph except for the highlights.
// Drawn in a 100 × 36 box; the heavy offset outline is the shadow plate.
const lettering = {
  whip: 'M3 3L5 32 14 15 18 32 25 2 M31 3L29 32 M44 2L42 31 M30 17L43 16 M55 2L52 32 M63 33L65 3Q85 -1 81 11Q80 18 65 19 M96 1L92 21 M90 30L90 32',
  spin: 'M20 5Q8 -1 5 10Q4 15 13 17C25 21 10 38 2 29 M27 32L30 3Q47 -1 45 11Q43 18 30 18 M55 2L52 32 M62 32L65 3 77 30 81 2 M96 1L92 21 M90 30L90 32',
  flip: 'M4 32L7 4 23 2 M6 18L19 16 M33 2L30 31 44 29 M55 2L52 32 M63 33L65 3Q85 -1 81 11Q80 18 65 19 M96 1L92 21 M90 30L90 32',
  rad: 'M4 32L7 3Q30 -1 24 11Q20 17 9 17L23 31 M30 32L45 3 51 32 M36 23L48 21 M60 32L64 3C91 1 82 30 60 32 M96 1L92 21 M90 30L90 32',
};
type Word = keyof typeof lettering;
const letters: Partial<Record<Word, Path2D>> = {};
type Rider = View['run'];
const panels = new WeakMap<Rider, { word: Word; impact: number; at: number }>();

function comic({ run, W, H, ctx }: View): void {
  const b = run.bike;
  let panel = panels.get(run);
  if (!b.grounded && b.airTime > .32 && panel?.impact !== b.impactSeq) {
    const t = b.jumpTricks;
    const pose = t.pose;
    const spin = Math.abs(t.yaw - (t.fakie ? Math.PI : 0));
    const whip = Math.abs(pose?.whip ?? run.rush!.whip);
    let word: Word | undefined;
    if (Math.abs(b.airRot) > 2.35) word = 'flip';
    else if (spin > 2.75) word = 'spin';
    else if (whip > .68) word = 'whip';
    else if (pose && (pose.p > .55 || (pose.tweak ?? 0) > .4)) word = 'rad';
    if (word) {
      panel = { word, impact: b.impactSeq, at: b.time };
      panels.set(run, panel);
    }
  }
  if (!panel) return;
  const age = b.time - panel.at;
  if (age < 0 || age > .66) return;
  const pop = Math.min(1, age * 11);
  const scale = Math.min(W * .0021, H * .0034) * (.55 + .45 * pop + .15 * Math.sin(pop * Math.PI));
  ctx.save();
  ctx.globalAlpha = Math.min(1, (.66 - age) * 6);
  ctx.lineJoin = 'round';
  // Slash opposite corners rather than boxing in the landing zone.
  for (let i = 0; i < 2; i++) {
    ctx.save();
    if (i) { ctx.translate(W, H); ctx.rotate(Math.PI); }
    const reach = scale * 138;
    ctx.fillStyle = i ? '#16bccaad' : '#ff6034c9';
    ctx.strokeStyle = INK.ink;
    ctx.lineWidth = 4 * scale;
    ctx.beginPath();
    ctx.moveTo(-12, -12);
    ctx.lineTo(reach, -12);
    ctx.lineTo(.21 * reach, H * .36);
    ctx.lineTo(.45 * reach, H * .31);
    ctx.lineTo(-12, H * .66);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.clip();
    ctx.fillStyle = '#151c3080';
    ctx.beginPath();
    const pitch = Math.max(9, 7 * scale);
    for (let y = 0; y < H * .66; y += pitch) for (let x = 0; x < reach; x += pitch) {
      ctx.moveTo(x + pitch * .24, y);
      ctx.arc(x, y, pitch * .24, 0, TAU);
    }
    ctx.fill();
    ctx.restore();
  }
  ctx.translate(.17 * W, Math.max(119, .31 * H));
  ctx.rotate(-.17 + .04 * Math.sin(age * 15));
  ctx.scale(scale, scale);
  ctx.fillStyle = '#ffdf63';
  ctx.strokeStyle = INK.ink;
  ctx.lineWidth = 3;
  ctx.beginPath();
  for (let j = 0; j < 32; j++) {
    const a = j * TAU / 32;
    const d = j % 2 ? 1 : 1.22 + .24 * hash01(j + 1);
    ctx.lineTo(62 * d * Math.cos(a), 30 * d * Math.sin(a));
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.translate(-49, -17);
  ctx.transform(1, 0, -.1, 1, 0, 0);
  const path = letters[panel.word] ??= new Path2D(lettering[panel.word]);
  ctx.lineCap = 'round';
  ctx.translate(1, 2);
  ctx.lineWidth = 10;
  ctx.stroke(path);
  ctx.translate(-1, -2);
  ctx.stroke(path);
  ctx.lineWidth = 5.5;
  ctx.strokeStyle = '#ff4b30';
  ctx.stroke(path);
  ctx.translate(-1, -1);
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = '#fff9e8';
  ctx.stroke(path);
  ctx.restore();
}

interface Splash {
  start: number;
  end: number;
  x: number;
  y: number;
  force: number;
  seed: number;
}
const splashes = new WeakMap<Rider, Splash>();
const contact = new Vector3();

/** Called with the live projection, before any HUD drawing. The ford bends
 * across the trail; use the same local centre and width as its water mesh. */
export function setWaterView(v: View, creekX: number | undefined, camera: PerspectiveCamera): void {
  const { run } = v;
  const { bike: b, rush, course } = run;
  if (!rush || v.film || v.phase !== 'run' || rush.wipeout || reducedMotion()) return;
  const d = rush.offset;
  const half = b.tuning.wheelbase * .5;
  const ford = creekX !== undefined && b.grounded && Math.abs(b.x - creekX) < 3 &&
    Math.abs(b.x - creekX - .16 * Math.sin(.91 * d)) < half + .925 + .135 * Math.sin(3 * d);
  if (!ford && !wetCrossing(course.trail?.id, b.x, !b.grounded)) return;
  let splash = splashes.get(run);
  if (!splash || b.time - splash.end > .15 || splash.end > b.time) {
    splash = { start: b.time, end: b.time, x: 0, y: 0, force: Math.min(1, .27 + b.speed / 24), seed: Math.round(b.x) };
    splashes.set(run, splash);
  }
  splash.end = b.time;
  if (v.helmet) {
    splash.x = .5;
    splash.y = .91;
  } else {
    const p = course.plan.at(b.x);
    contact.set(p.x - d * Math.sin(p.h), b.y - b.tuning.wheelRadius - b.tuning.wheelDrop, p.z + d * Math.cos(p.h)).project(camera);
    splash.x = .5 + .5 * contact.x;
    splash.y = .5 - .5 * contact.y;
  }
}

/** The short drawn plume follows wheel contact. Beads stick to the lens
 * longer, gathering speed under gravity and leaving a thin water trail. */
function water({ run, ctx, W, H, helmet }: View): void {
  const s = splashes.get(run);
  if (!s) return;
  const age = run.bike.time - s.start;
  const away = run.bike.time - s.end;
  if (age < 0 || away < 0 || away > 2.1) return;
  const size = Math.min(W, H);
  if (away < .31) {
    ctx.save();
    ctx.translate(s.x * W, s.y * H);
    ctx.scale(size * s.force, size * s.force);
    ctx.globalAlpha = .92 * (1 - away / .31);
    for (let i = 0; i < 38; i++) {
      const seed = i * 4 + s.seed;
      const t = (age * 2.8 + hash01(seed + 1)) % 1;
      const dir = i % 2 ? 1 : -1;
      const x = dir * (.025 + (.08 + hash01(seed) * .21) * t);
      const y = t * (.28 * t - .26 - .29 * hash01(seed + 2));
      ctx.fillStyle = i % 3 ? '#d4ffff' : '#4cc9de';
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x - dir * .026, y + .004, x - dir * .05, y + .042 - .04 * t);
      ctx.lineTo(x, y + .008);
      ctx.fill();
    }
    ctx.restore();
  }
  ctx.save();
  for (let i = 0; i < (helmet ? 30 : 15) * s.force; i++) {
    const seed = s.seed + i * 7;
    const drop = hash01(seed + 2);
    const t = Math.max(0, age - .14 * hash01(seed + 3));
    const radius = size * (.004 + .014 * drop * drop) * Math.min(1, t * 12);
    if (!radius) continue;
    const x = (.018 + .205 * hash01(seed)) * W;
    const drift = Math.max(0, t - .32 * hash01(seed + 4));
    const y = (.08 + .8 * hash01(seed + 1) + drift * drift * (.048 + .13 * drop)) * H;
    if (y >= H + radius) continue;
    ctx.save();
    ctx.translate(i % 2 ? x : W - x, y);
    ctx.scale(radius, radius);
    ctx.globalAlpha = Math.min(1, (2.1 - away) * 1.6) * (helmet ? .95 : .72);
    ctx.fillStyle = '#a0edf644';
    ctx.strokeStyle = '#13495f8f';
    ctx.lineWidth = .13;
    ctx.beginPath();
    ctx.moveTo(0, -1 - Math.min(3, drift * 3));
    ctx.bezierCurveTo(-.26, -.87, -1, -.64, -1, .08);
    ctx.bezierCurveTo(-1, 1.6, 1, 1.6, 1, .08);
    ctx.bezierCurveTo(1, -.54, .19, -.8, 0, -1 - Math.min(3, drift * 3));
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#efffff';
    ctx.lineWidth = .21;
    ctx.beginPath();
    ctx.arc(0, .06, .71, 3.09, 4.42);
    ctx.moveTo(.64, .46);
    ctx.arc(0, .02, .78, .6, 1.57);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

/** Between the cleared canvas and the HUD: never obscure controls or burn
 * graphics into a film, and never read wall time to place ink. */
export function drawEffects(v: View): void {
  const { fx, run, W, H, ctx } = v;
  const r = run.rush;
  if (!r || v.film || v.phase !== 'run') return;
  if (v.helmet && !r.wipeout && r.handling.mud > 0) gasket(v, r.handling.mud);
  if (fx.freeze > 0) crash(v);
  if (reducedMotion()) return;
  if (!r.wipeout) {
    water(v);
    comic(v);
  }
  if (fx.burst > 0) strike(v);
  if (fx.pulse > 0) {
    ctx.save();
    const vignette = ctx.createRadialGradient(W / 2, H / 2, .31 * Math.min(W, H), W / 2, H / 2, .54 * Math.hypot(W, H));
    vignette.addColorStop(0, '#8a182000');
    vignette.addColorStop(1, '#8a1820');
    ctx.globalAlpha = (.42 + .23 * Math.cos((1 - fx.pulse) * TAU * 3)) * Math.min(1, fx.pulse * 4);
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }
}
