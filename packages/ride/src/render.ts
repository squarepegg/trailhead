import type { Bike } from './bike.ts';
import { RATING_NAME, sectionAt, signText, stretchAt, type Stretch } from './course.ts';
import { FEEL } from './feel.ts';
import { lineStrength, type Fx } from './fx.ts';
import type { TrickId } from './tricks.ts';
import type { Run } from './run.ts';
import type { Trail } from './park.ts';

export interface View {
  ctx: CanvasRenderingContext2D;
  W: number;
  H: number;
  run: Run;
  best: number;
  status: string;
  toasts: { text: string; age: number; color: string }[];
  phase: 'ready' | 'run' | 'over';
  camX: number;
  camY: number;
  scale: number;
  /** Screen shake offset (px) and a clock (s), both presentation only. */
  shakeX: number;
  shakeY: number;
  time: number;
  fx: Fx;
  /** False when the caller draws its own HUD (the sandbox). */
  hud: boolean;
  /** A translucent comparison bike drawn behind the player (the sandbox's coasting ghost). */
  ghost: Bike | null;
  /** Screen roll (rad, clockwise) of the world about the camera focus, so a descent reads steep; the sky and HUD stay level. */
  roll: number;
  /** In the bike park: the trails the number keys pick on the start and end cards, and the one being ridden. */
  park?: { trails: readonly Trail[]; current: string } | null;
}

/** A trail rating's colour: green circle, blue square, black diamond, double black diamond, orange pro line. */
export const RATING_COLOR: Record<Stretch['rating'], string> = { green: '#2a9a4b', blue: '#2a6ad0', black: '#111', 'double-black': '#111', pro: '#e0701a' };

/** Draw a rating's mark centred at (cx, cy), `r` its half size. */
export function ratingMark(ctx: CanvasRenderingContext2D, rating: Stretch['rating'], cx: number, cy: number, r: number): void {
  ctx.fillStyle = RATING_COLOR[rating];
  ctx.beginPath();
  const diamond = (x: number) => {
    ctx.moveTo(x, cy - r * 1.3);
    ctx.lineTo(x + r * 1.3, cy);
    ctx.lineTo(x, cy + r * 1.3);
    ctx.lineTo(x - r * 1.3, cy);
    ctx.closePath();
  };
  if (rating === 'green') ctx.arc(cx, cy, r, 0, Math.PI * 2);
  else if (rating === 'blue') ctx.rect(cx - r, cy - r, 2 * r, 2 * r);
  else if (rating === 'black') diamond(cx);
  else if (rating === 'double-black') {
    diamond(cx - r * 0.75);
    diamond(cx + r * 1.95);
  } else ctx.ellipse(cx + r * 0.6, cy, r * 1.6, r, 0, 0, Math.PI * 2);
  ctx.fill();
}

const sx = (v: View, x: number) => (x - v.camX) * v.scale + v.W * FEEL.anchorX;
const sy = (v: View, y: number) => v.H * FEEL.anchorY - (y - v.camY) * v.scale;

export function draw(v: View): void {
  const { ctx, W, H, run } = v;
  const g = run.course.ground;
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#cfe3ee');
  sky.addColorStop(1, '#f5efe2');
  ctx.save();
  ctx.translate(v.shakeX, v.shakeY);
  ctx.fillStyle = sky;
  ctx.fillRect(-40, -40, W + 80, H + 80);

  const left = v.camX - (v.W * FEEL.anchorX + 40) / v.scale - 2;
  const right = v.camX + (v.W * (1 - FEEL.anchorX) + 40) / v.scale + 2;
  drawBackground(v, left, right);

  // Tilt the world (not the sky) about the camera focus; a rolled view needs ground past the screen's corners.
  const ax = W * FEEL.anchorX;
  const ay = H * FEEL.anchorY;
  ctx.translate(ax, ay);
  ctx.rotate(v.roll);
  ctx.translate(-ax, -ay);
  const reach = Math.abs(Math.sin(v.roll)) * (W + H);
  const wl = left - reach / v.scale;
  const wr = right + reach / v.scale;
  drawPines(v, wl, wr);

  // Ground, one strip per stretch so each repo has its own colour.
  const strips = [{ x0: g.xs[0]!, x1: run.course.stretches[0]?.x0 ?? g.length, hue: -1 }, ...run.course.stretches.map((s) => ({ x0: s.x0, x1: s.x1, hue: s.view.hue }))];
  for (const s of strips) {
    const a = Math.max(s.x0, wl);
    const b = Math.min(s.x1, wr);
    if (b <= a) continue;
    ctx.beginPath();
    ctx.moveTo(sx(v, a), H + 40 + reach);
    let i = g.seg(a);
    ctx.lineTo(sx(v, a), sy(v, g.height(a)));
    for (i++; i < g.xs.length && g.xs[i]! < b; i++) ctx.lineTo(sx(v, g.xs[i]!), sy(v, g.ys[i]!));
    ctx.lineTo(sx(v, b), sy(v, g.height(b)));
    ctx.lineTo(sx(v, b), H + 40 + reach);
    ctx.closePath();
    ctx.fillStyle = s.hue < 0 ? '#7d6a52' : `hsl(${s.hue} 22% 34%)`;
    ctx.fill();
    ctx.strokeStyle = s.hue < 0 ? '#9a8566' : `hsl(${s.hue} 38% 46%)`;
    ctx.lineWidth = Math.max(3, 0.7 * v.scale);
    ctx.stroke();
  }

  drawFeatures(v, wl, wr);
  for (const r of run.rivals) if (r.x > wl && r.x < wr) drawGhost(v, r.x, r.hue, r.name);
  drawParticles(v);
  if (v.ghost) {
    ctx.globalAlpha = 0.45;
    drawBikeShape(v, v.ghost, '#2a6ad0', v.ghost.spinRear, 0, v.ghost.ext);
    ctx.globalAlpha = 1;
  }
  drawBike(v, run.bike);
  ctx.restore();
  drawSpeedLines(v);
  drawAirHint(v);
  if (v.hud) drawHud(v);
}

/** HUD only, on a cleared canvas, for a renderer that draws the world itself (the 3D view). */
export function drawOverlay(v: View): void {
  v.ctx.clearRect(0, 0, v.W, v.H);
  drawAirHint(v);
  if (v.hud) drawHud(v);
}

export const LABEL: Partial<Record<string, [string, string]>> = {
  kicker: ['JUMP', '#e8a33d'],
  drop: ['DROP', '#7a4bd1'],
  bigdrop: ['BIG DROP', '#7a4bd1'],
  gap: ['GAP', '#d33'],
  double: ['DOUBLE', '#d33'],
  berm: ['BERM', '#2a7a3b'],
  skinny: ['SKINNY', '#a0622c'],
  bridge: ['BRIDGE', '#a0622c'],
  logs: ['LOGS', '#6b4a2a'],
  whoops: ['WHOOPS', '#2a6a9a'],
  steep: ['DROP IN', '#7a4bd1'],
  slab: ['SLAB', '#5d5d66'],
  table: ['TABLE', '#e8a33d'],
  stepup: ['STEP-UP', '#e8a33d'],
  stepdown: ['STEP-DOWN', '#7a4bd1'],
  rockroll: ['ROCK ROLL', '#5d5d66'],
  wallride: ['WALLRIDE', '#a0622c'],
  manual: ['MANUAL', '#2a6a9a'],
  fork: ['FORK: HOP HIGH', '#d33'],
};

const rand = (n: number): number => {
  const x = Math.sin(n * 127.1) * 43758.5453;
  return x - Math.floor(x);
};

/** Distant ridges. Decoration only, and left level when the world rolls. */
function drawBackground(v: View, left: number, right: number): void {
  const { ctx, W, H } = v;
  for (const [i, color, amp, par] of [[0, '#b9c9d3', 0.22, 0.08], [1, '#98adb8', 0.16, 0.16]] as const) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(-24, H + 40);
    for (let px = -24; px <= W + 24; px += 12) {
      const wx = (px + v.camX * v.scale * par) / (H * 0.9);
      const y = H * 0.5 - H * amp * (0.55 + 0.45 * Math.sin(wx * 2.1 + i) * Math.sin(wx * 0.9 + i * 3)) - Math.abs(Math.sin(wx * 5 + i)) * H * 0.03;
      ctx.lineTo(px, y);
    }
    ctx.lineTo(W + 24, H + 40);
    ctx.closePath();
    ctx.fill();
  }
}

/** Pines just behind the trail, drawn in the rolled world so they stand on the ground they grow from. */
function drawPines(v: View, left: number, right: number): void {
  const { ctx } = v;
  // On a 6 m grid with jitter.
  const g = v.run.course.ground;
  const k = v.scale;
  for (let gx = Math.floor(left / 6); gx * 6 < right; gx++) {
    const r = rand(gx);
    if (r < 0.35) continue;
    const x = gx * 6 + r * 4;
    const h = 5 + rand(gx + 99) * 6;
    const y = g.line(x) - 0.5;
    const sxp = sx(v, x);
    const syp = sy(v, y);
    ctx.fillStyle = `hsl(150 ${25 + r * 15}% ${22 + r * 10}%)`;
    ctx.beginPath();
    ctx.moveTo(sxp - 0.9 * k, syp);
    ctx.lineTo(sxp, syp - h * k);
    ctx.lineTo(sxp + 0.9 * k, syp);
    ctx.fill();
  }
}

function sign(v: View, x: number, text: string, color: string): void {
  const { ctx } = v;
  const k = v.scale;
  const g = v.run.course.ground;
  const sxp = sx(v, x);
  const syp = sy(v, g.height(x));
  ctx.strokeStyle = '#3a2a1a';
  ctx.lineWidth = Math.max(1, 0.1 * k);
  ctx.beginPath();
  ctx.moveTo(sxp, syp);
  ctx.lineTo(sxp, syp - 2.2 * k);
  ctx.stroke();
  ctx.fillStyle = color;
  const w = Math.max(40, text.length * 0.75 * k);
  ctx.fillRect(sxp - w / 2, syp - 3.6 * k, w, 1.4 * k);
  ctx.fillStyle = '#fff';
  ctx.font = `700 ${Math.max(9, 0.9 * k)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText(text, sxp, syp - 2.55 * k);
}

function stroke(v: View, x0: number, x1: number, color: string, width: number, skipPits = false): void {
  const { ctx } = v;
  const g = v.run.course.ground;
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(2, width * v.scale);
  let pen = false;
  ctx.beginPath();
  for (let i = g.seg(x0); i < g.xs.length && g.xs[i]! <= x1; i++) {
    const x = g.xs[i]!;
    if (x < x0) continue;
    const inPit = skipPits && g.pits.some((p) => x > p.x0 + 0.3 && x < p.x1 - 0.3 && g.ys[i]! < g.height(p.x0) - 1);
    if (inPit) {
      pen = false;
      continue;
    }
    if (pen) ctx.lineTo(sx(v, x), sy(v, g.ys[i]!));
    else ctx.moveTo(sx(v, x), sy(v, g.ys[i]!));
    pen = true;
  }
  ctx.stroke();
}

/** Man-made features: decks on stilts, plank bridges, logs, berm banking, warning signs, lip flags. */
function drawFeatures(v: View, left: number, right: number): void {
  const { ctx, run } = v;
  const g = run.course.ground;
  const k = v.scale;
  for (const d of g.decks) {
    const x0 = d.xs[0]!;
    const x1 = d.xs[d.xs.length - 1]!;
    if (x1 < left || x0 > right) continue;
    ctx.strokeStyle = '#6b4a2a';
    ctx.lineWidth = Math.max(1, 0.18 * k);
    for (let x = x0 + 1; x < x1; x += 2.2) {
      const i = d.xs.findIndex((px) => px >= x);
      if (i < 0) break;
      ctx.beginPath();
      ctx.moveTo(sx(v, d.xs[i]!), sy(v, d.ys[i]!));
      ctx.lineTo(sx(v, d.xs[i]!), sy(v, g.height(d.xs[i]!)));
      ctx.stroke();
    }
    // A wall is stained darker than a bridge, so it reads as its own thing from a distance.
    ctx.strokeStyle = d.wall ? '#8a5a2b' : '#b98b52';
    ctx.lineWidth = Math.max(3, (d.wall ? 0.7 : 0.5) * k);
    ctx.beginPath();
    d.xs.forEach((x, i) => (i ? ctx.lineTo(sx(v, x), sy(v, d.ys[i]!)) : ctx.moveTo(sx(v, x), sy(v, d.ys[i]!))));
    ctx.stroke();
  }
  for (const f of run.course.features) {
    if (f.x1 < left || f.x0 > right) continue;
    if (f.kind === 'bridge') stroke(v, f.x0, f.x1, '#b98b52', 0.5, true);
    else if (f.kind === 'logs') stroke(v, f.x0, f.x1, '#4a321c', 0.28);
    else if (f.kind === 'berm') stroke(v, f.x0, f.lip!, '#c9a77a', 0.6);
    else if (f.kind === 'whoops') stroke(v, f.x0, f.x1, '#a98a5c', 0.45);
    else if (f.kind === 'kicker' || f.kind === 'gap' || f.kind === 'double' || f.kind === 'table' || f.kind === 'stepup' || f.kind === 'stepdown') stroke(v, f.x0, f.lip!, '#a98a5c', 0.6);
    else if (f.kind === 'slab') stroke(v, f.x0, f.x1, '#8d8a85', 0.7);
    else if (f.kind === 'manual') stroke(v, f.zone!.x0, f.zone!.x1, '#c9a77a', 0.5);
    else if (f.kind === 'fork') stroke(v, f.zone!.x0 + 2, f.zone!.x1 - 4, '#4a321c', 0.3);
    const label = LABEL[f.kind];
    if (label) sign(v, f.x0 - 3, label[0], label[1]);
    if (f.lip !== undefined) {
      const x = sx(v, f.lip);
      const deck = g.decks.find((d) => f.lip! >= d.xs[0]! && f.lip! <= d.xs[d.xs.length - 1]! + 0.01);
      const ly = deck ? sy(v, deck.ys[deck.ys.length - 1]!) : sy(v, g.height(f.lip));
      ctx.fillStyle = label?.[1] ?? '#e8a33d';
      ctx.beginPath();
      ctx.moveTo(x, ly);
      ctx.lineTo(x, ly - 2.2 * k);
      ctx.lineTo(x + 1.1 * k, ly - 1.8 * k);
      ctx.lineTo(x, ly - 1.4 * k);
      ctx.fill();
    }
  }
  // Billboards at each repo: trail rating, name and the fields that built it.
  ctx.textAlign = 'left';
  for (const s of run.course.stretches) {
    if (s.x0 < left || s.x0 > right) continue;
    const x = sx(v, s.x0);
    const y = sy(v, g.height(s.x0));
    ctx.strokeStyle = '#3a2a1a';
    ctx.lineWidth = Math.max(1, 0.12 * k);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, y - 8 * k);
    ctx.stroke();
    ctx.fillStyle = '#fffe';
    const w = 12 * k;
    ctx.fillRect(x, y - 8 * k, w, 4.2 * k);
    const r = (s.trail ? 0.55 : 0.7) * k;
    ratingMark(ctx, s.rating, x + 1.2 * k, y - 6 * k, r);
    const nameX = s.rating === 'double-black' || s.rating === 'pro' ? 3.6 * k : 2.6 * k;
    ctx.fillStyle = `hsl(${s.view.hue} 50% 25%)`;
    ctx.font = `600 ${Math.max(10, 1.1 * k)}px system-ui, sans-serif`;
    ctx.fillText(s.view.name, x + nameX, y - 6.3 * k, w - nameX - 0.4 * k);
    ctx.font = `${Math.max(9, 0.8 * k)}px system-ui, sans-serif`;
    ctx.fillStyle = '#333';
    ctx.fillText(signText(s), x + 0.5 * k, y - 4.7 * k, w - k);
  }
}

const lerp = (a: number, b: number, p: number): number => a + (b - a) * p;

/** Bike and rider in local coordinates (x forward, y down, origin at the chassis). `pose` is an air trick and how far into it we are (0..1). */
function drawBikeShape(v: View, b: { x: number; y: number; angle: number }, color: string, spin: number, squash = 0, ext = 0, pose: { id: TrickId; p: number } | null = null): void {
  const { ctx } = v;
  const k = v.scale;
  const p = pose?.p ?? 0;
  const id = pose?.id;
  ctx.save();
  ctx.translate(sx(v, b.x), sy(v, b.y));
  ctx.rotate(-b.angle);
  if (squash > 0) {
    // Squash about the tyre contact so the rider sinks into the landing.
    ctx.translate(0, 0.7 * k);
    ctx.scale(1 + squash * 0.5, 1 - squash);
    ctx.translate(0, -0.7 * k);
  }
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(1.5, 0.1 * k);
  const wy = (0.35 + ext) * k;
  // The bike. A whip spins the frame around the steering axis (it flips across the screen); a tabletop lays the bike over (it flattens).
  ctx.save();
  if (id === 'whip') ctx.scale(Math.cos(2 * Math.PI * p), 1);
  if (id === 'table') {
    ctx.translate(0, wy);
    ctx.scale(1, 1 - 0.7 * p);
    ctx.translate(0, -wy);
  }
  for (const wx of [-0.55, 0.55]) {
    ctx.beginPath();
    ctx.arc(wx * k, wy, 0.34 * k, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(wx * k, wy);
    ctx.lineTo(wx * k + Math.cos(spin) * 0.3 * k, wy + Math.sin(spin) * 0.3 * k);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(-0.55 * k, wy);
  ctx.lineTo(-0.05 * k, -0.1 * k);
  ctx.lineTo(0.45 * k, -0.1 * k);
  ctx.lineTo(0.55 * k, wy);
  ctx.moveTo(0.45 * k, -0.1 * k);
  ctx.lineTo(0.4 * k, -0.3 * k);
  ctx.stroke();
  if (id === 'barspin') {
    // The bars whirl round the stem.
    const a = 4 * Math.PI * p;
    ctx.beginPath();
    ctx.moveTo(0.4 * k - Math.cos(a) * 0.35 * k, -0.3 * k - Math.sin(a) * 0.35 * k);
    ctx.lineTo(0.4 * k + Math.cos(a) * 0.35 * k, -0.3 * k + Math.sin(a) * 0.35 * k);
    ctx.stroke();
  }
  ctx.restore();
  // Rider. Superman stretches out behind the saddle; a tabletop lifts the rider off the laid-over bike.
  const sup = id === 'superman' ? p : 0;
  const lift = id === 'table' ? -0.35 * p * k : 0;
  const hip = [-0.1 * k, -0.15 * k + lift];
  const shoulder = [lerp(0.05, -0.7, sup) * k, lerp(-0.85, -0.35, sup) * k + lift];
  const head = [lerp(0.12, -0.95, sup) * k, lerp(-1.05, -0.45, sup) * k + lift];
  ctx.beginPath();
  ctx.moveTo(hip[0]!, hip[1]!);
  ctx.lineTo(shoulder[0]!, shoulder[1]!);
  ctx.stroke();
  // Arms: to the bars, or thrown up for a no-hander, or forward for superman.
  ctx.beginPath();
  if (id === 'hands') {
    const up = p * 0.45 * k;
    ctx.moveTo(shoulder[0]!, shoulder[1]!);
    ctx.lineTo(shoulder[0]! - 0.25 * k, shoulder[1]! - up);
    ctx.moveTo(shoulder[0]!, shoulder[1]!);
    ctx.lineTo(shoulder[0]! + 0.3 * k, shoulder[1]! - up);
  } else {
    ctx.moveTo(shoulder[0]!, shoulder[1]!);
    ctx.lineTo(0.4 * k, -0.4 * k);
  }
  ctx.stroke();
  if (id === 'kick') {
    // Can-can: a leg swings out over the top tube.
    const out = Math.sin(Math.PI * p);
    ctx.beginPath();
    ctx.moveTo(hip[0]!, hip[1]!);
    ctx.lineTo(0.2 * k + out * 0.8 * k, 0.1 * k - out * 0.5 * k);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(head[0]!, head[1]!, 0.2 * k, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawBike(v: View, b: Bike): void {
  drawBikeShape(v, b, b.crashed ? '#c33' : '#222', b.spinRear, v.fx.squash, b.ext, b.jumpTricks.pose);
}

const PARTICLE_COLOR = { dust: '196 170 128', chip: '150 105 60', scrub: '70 70 70' } as const;

/** Dust, wood chips and tyre smoke: soft discs that grow and fade. */
function drawParticles(v: View): void {
  const { ctx } = v;
  for (const p of v.fx.particles) {
    const u = p.age / p.life;
    ctx.fillStyle = `rgb(${PARTICLE_COLOR[p.kind]} / ${(0.55 * (1 - u)).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(sx(v, p.x), sy(v, p.y), Math.max(1.5, p.size * (p.kind === 'chip' ? 1 : 1 + 1.6 * u) * v.scale), 0, Math.PI * 2);
    ctx.fill();
  }
}

/** In the air: what to press, and a warning when a trick must be finished or released now. */
function drawAirHint(v: View): void {
  const b = v.run.bike;
  if (v.phase === 'over' || b.grounded || b.crashed) return;
  const { ctx, W, H } = v;
  ctx.textAlign = 'center';
  const ttl = b.timeToLand;
  if (b.jumpTricks.risky && ttl !== null && ttl < 0.7) {
    ctx.fillStyle = '#c33';
    ctx.font = '700 22px system-ui, sans-serif';
    ctx.fillText(b.jumpTricks.pose?.id && ['whip', 'barspin', 'kick'].includes(b.jumpTricks.pose.id) ? 'FINISH IT' : 'LET GO', W / 2, H * 0.78);
    return;
  }
  ctx.fillStyle = '#222a';
  ctx.font = '12px system-ui, sans-serif';
  ctx.fillText('tricks: Z whip · X barspin · C can-can · ↑ no-hander · ↓ tabletop · Space superman · ← → flip · let go before you land', W / 2, H - 14);
}

/** Streaks that rush past once you are fast, pointing along the direction of travel. Screen space, not world. */
function drawSpeedLines(v: View): void {
  const b = v.run.bike;
  const s = lineStrength(b.speed);
  if (s <= 0) return;
  const { ctx, W, H } = v;
  // Screen direction of travel, turned with the world's roll.
  const d0 = { x: b.vx / b.speed, y: -b.vy / b.speed };
  const dir = { x: d0.x * Math.cos(v.roll) - d0.y * Math.sin(v.roll), y: d0.x * Math.sin(v.roll) + d0.y * Math.cos(v.roll) };
  const len = (60 + 5 * b.speed) * s;
  ctx.lineCap = 'round';
  ctx.lineWidth = 2;
  ctx.strokeStyle = `rgb(255 255 255 / ${(0.55 * s).toFixed(3)})`;
  ctx.beginPath();
  for (let i = 0; i < 16; i++) {
    const r1 = Math.abs((Math.sin(i * 91.7) * 43758.5453) % 1);
    const r2 = Math.abs((Math.sin(i * 12.9 + 4) * 24634.6345) % 1);
    // Progress along the travel axis, wrapped: lines stream from ahead to behind.
    const p = (((r1 - v.time * (1.2 + r2)) % 1) + 1) % 1;
    const along = (p - 0.5) * (W + len);
    const across = (r2 - 0.5) * H;
    const x = W / 2 + dir.x * along - dir.y * across;
    const y = H / 2 + dir.y * along + dir.x * across;
    ctx.moveTo(x, y);
    ctx.lineTo(x - dir.x * len, y - dir.y * len);
  }
  ctx.stroke();
  ctx.lineCap = 'butt';
}

function drawGhost(v: View, x: number, hue: number, name: string): void {
  const g = v.run.course.ground;
  const y = g.line(x) + 0.7;
  v.ctx.globalAlpha = 0.55;
  drawBikeShape(v, { x, y, angle: Math.atan(g.slope(x)) }, `hsl(${hue} 60% 28%)`, x * 3);
  v.ctx.globalAlpha = 1;
  v.ctx.fillStyle = `hsl(${hue} 50% 25%)`;
  v.ctx.font = '11px system-ui, sans-serif';
  v.ctx.textAlign = 'center';
  v.ctx.fillText(name, sx(v, x), sy(v, y) - 1.6 * v.scale);
}

function drawHud(v: View): void {
  const { ctx, W, H, run } = v;
  const b = run.bike;
  ctx.fillStyle = '#222';
  ctx.textAlign = 'left';
  ctx.font = '600 22px system-ui, sans-serif';
  ctx.fillText(String(run.score), 16, 32);
  ctx.font = '12px system-ui, sans-serif';
  ctx.fillText(`${b.speed.toFixed(0)} m/s · x${b.multiplier.toFixed(1)} · best ${v.best}`, 16, 50);
  ctx.fillText(`${'♥'.repeat(run.lives)}${'♡'.repeat(Math.max(0, 3 - run.lives))} · flow ${Math.round(b.flow * 100)}% · rank ${run.rank}/${run.rivals.length + 1}`, 16, 66);
  ctx.fillText(v.status, 16, H - 14);

  // Dashboard: every repo as a rider, sorted by score. Each is a bot on its own bike; hotter repos ride better.
  const rows = [...run.rivals.map((r) => ({ name: r.name, score: r.run.score, hue: r.hue, heat: r.heat, me: false })), { name: 'you', score: run.score, hue: 0, heat: 0, me: true }].sort((p, q) => q.score - p.score);
  const me = rows.findIndex((r) => r.me);
  const from = Math.max(0, Math.min(rows.length - 9, me - 4));
  ctx.textAlign = 'right';
  rows.slice(from, from + 9).forEach((r, i) => {
    const y = 30 + i * 17;
    ctx.fillStyle = r.me ? '#c33' : `hsl(${r.hue} 50% 25%)`;
    ctx.font = r.me ? '600 12px system-ui, sans-serif' : '12px system-ui, sans-serif';
    ctx.fillText(`${from + i + 1}. ${r.name} · ${r.score}${r.me ? '' : ` · heat ${r.heat.toFixed(1)}`}`, W - 16, y);
  });

  // Minimap: the whole course, rivals as dots, you in red.
  const g = run.course.ground;
  const mx = 16;
  const mw = W - 32;
  const my = H - 70;
  const lo = Math.min(...g.ys);
  const hi = Math.max(...g.ys);
  ctx.strokeStyle = '#555a';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 0; x <= g.length; x += g.length / 200) {
    const px = mx + (x / g.length) * mw;
    const py = my + 40 - ((g.height(x) - lo) / (hi - lo)) * 40;
    if (x === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();
  for (const r of run.rivals) {
    ctx.fillStyle = `hsl(${r.hue} 60% 35%)`;
    ctx.fillRect(mx + (r.x / g.length) * mw - 2, my + 40 - ((g.line(r.x) - lo) / (hi - lo)) * 40 - 5, 4, 4);
  }
  ctx.fillStyle = '#d33';
  ctx.fillRect(mx + (b.x / g.length) * mw - 3, my + 40 - ((b.y - lo) / (hi - lo)) * 40 - 7, 6, 6);

  // Controls, always on screen: the ground moves, then the air tricks (taps finish before landing, holds let go 0.3 s before).
  const legend = [
    'GROUND   Space hold = load, let go = pump / hop   ↓ brake   ← manual',
    'AIR      ← → flip   Space superman (hold)',
    '         Z whip   X barspin   C can-can   (taps: finish before you land)',
    '         ↑ no-hander   ↓ tabletop   (holds: let go 0.3 s before you land)',
    'LINES    step-up: pop the lip, land on top   step-down: land deep, not flat',
    '         rock roll: no brake on the face   wallride: keep 10 m/s or slide off',
    '         manual: hold ← on the pad, let go for a blink before you loop out',
    '         fork: hop onto the deck for the fast high line, or roll the roots under it',
    'R restart   M sound   V 2D / 3D   K hand-drawn (3D)',
  ];
  // Out of the way once riding: the first seconds of a run show it, and so do the cards, except where the trail chooser fills them.
  if (v.phase === 'run' ? b.time < 12 : !v.park) {
  ctx.font = '12px ui-monospace, Menlo, monospace';
  ctx.textAlign = 'left';
  const lw = Math.max(...legend.map((l) => ctx.measureText(l).width)) + 20;
  const ly = my - 10 - (legend.length * 16 + 10);
  ctx.fillStyle = '#fffb';
  ctx.fillRect(10, ly, lw, legend.length * 16 + 10);
  ctx.fillStyle = '#222';
  legend.forEach((l, i) => ctx.fillText(l, 20, ly + 20 + i * 16));
  }

  const s = stretchAt(run.course, b.x);
  if (s?.trail) {
    // A park trail: its name and rating, the section you are in, and the real trail beside the game's.
    const sec = sectionAt(s, b.x);
    ctx.textAlign = 'center';
    ctx.font = '600 15px system-ui, sans-serif';
    const title = `${s.view.name} · ${RATING_NAME[s.rating]}`;
    const tw = ctx.measureText(title).width;
    ratingMark(ctx, s.rating, W / 2 - tw / 2 - 22, 23, 6);
    ctx.fillStyle = '#222';
    ctx.fillText(title, W / 2, 28);
    ctx.font = '12px system-ui, sans-serif';
    const r = s.trail.real;
    const game = `${Math.round(s.x1 - s.x0)} m, ${Math.round(s.grade * (s.x1 - s.x0))} m down, ${Math.round(s.grade * 100)}% avg`;
    ctx.fillText(`${sec?.label ?? ''} ${Math.round((sec?.grade ?? s.grade) * 100)}% · this trail ${game} · on the mountain ${r.length} m, ${r.drop} m down, ${Math.round(r.avg * 100)}% avg`, W / 2, 46);
  } else if (s) {
    const days = Math.max(0, s.view.lastTouched - s.view.firstSeen) / 86_400_000;
    ctx.fillStyle = '#222';
    ctx.textAlign = 'center';
    ctx.font = '600 14px system-ui, sans-serif';
    ctx.fillText(s.view.name, W / 2, 28);
    ctx.font = '12px system-ui, sans-serif';
    const sec = sectionAt(s, b.x);
    // The drop-in's face is the pitch; its section grade is the run grade it lands on.
    const where = sec?.kind === 'drop-in' ? `drop-in ${Math.round(s.pitch * 100)}% onto ${Math.round(sec.grade * 100)}%` : `${sec?.kind ?? ''} ${Math.round((sec?.grade ?? s.grade) * 100)}% grade`;
    ctx.fillText(`${s.style} · ${where} · ${s.view.events} events → ${s.kickers} jumps · active ${Math.round(days)} d → ${s.rolls} rollers · heat ${s.view.heat.toFixed(1)} → ${Math.round(s.pitch * 100)}% drop-in, pace`, W / 2, 46);
  }

  ctx.textAlign = 'center';
  v.toasts.forEach((t, i) => {
    ctx.globalAlpha = Math.max(0, 1 - t.age / 1.6);
    ctx.fillStyle = t.color;
    ctx.font = '700 24px system-ui, sans-serif';
    ctx.fillText(t.text, W * 0.5, H * 0.28 - t.age * 24 + i * 28);
  });
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#222';
  if (v.park && v.phase !== 'run') drawTrailChooser(v, v.park);
  if (v.phase === 'ready') {
    ctx.font = '600 20px system-ui, sans-serif';
    ctx.fillText('Press Space or ↑ to start · 3 lives · R restarts · M sound · P saves a recording · O watches one', W / 2, H * 0.2);
    ctx.font = '13px system-ui, sans-serif';
    ctx.fillText('pedalling is automatic · ↓ brake · Space: hold to load, let go to pump or hop · in the air: ← → flip, Z X C ↑ ↓ Space tricks', W / 2, H * 0.2 + 24);
  }
  if (v.phase === 'over') {
    const w = 360;
    ctx.fillStyle = '#fffe';
    ctx.fillRect(W / 2 - w / 2, H * 0.14, w, 150);
    ctx.fillStyle = '#222';
    ctx.font = '600 18px system-ui, sans-serif';
    ctx.fillText(run.dead ? 'Game over' : 'Finished', W / 2, H * 0.14 + 28);
    ctx.font = '13px system-ui, sans-serif';
    ctx.fillText(`${run.score} points${run.score >= v.best ? ' · new best' : ` · best ${v.best}`}`, W / 2, H * 0.14 + 54);
    ctx.fillText(`${b.clean} clean · ${b.sketchy} sketchy · ${b.flips} flips · ${run.crashes} crashes`, W / 2, H * 0.14 + 76);
    ctx.fillText(`rank ${run.rank}/${run.rivals.length + 1} by score`, W / 2, H * 0.14 + 98);
    ctx.fillText('Press ↑ / R to ride again', W / 2, H * 0.14 + 130);
  }
}

/** The park's trails on the start and end cards, each with its number key, rating and what it is like. */
function drawTrailChooser(v: View, park: NonNullable<View['park']>): void {
  const { ctx, W, H } = v;
  const rowH = 30;
  const w = Math.min(W - 40, 760);
  const h = park.trails.length * rowH + 34;
  const x = W / 2 - w / 2;
  const y = Math.max(H * 0.2 + 40, H * 0.14 + 160);
  ctx.fillStyle = '#fffe';
  ctx.fillRect(x, y, w, h);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#222';
  ctx.font = '600 13px system-ui, sans-serif';
  ctx.fillText('WHISTLER-STYLE BIKE PARK · press a number to pick a trail', x + 14, y + 20);
  park.trails.forEach((t, i) => {
    const ry = y + 34 + i * rowH;
    if (t.id === park.current) {
      ctx.fillStyle = '#ffe9a8';
      ctx.fillRect(x + 4, ry - 4, w - 8, rowH - 2);
    }
    ctx.fillStyle = '#222';
    ctx.font = '600 13px ui-monospace, Menlo, monospace';
    ctx.fillText(String(i + 1), x + 14, ry + 14);
    ratingMark(ctx, t.grade, x + 40, ry + 10, 6);
    ctx.fillStyle = '#222';
    ctx.font = '600 13px system-ui, sans-serif';
    ctx.fillText(t.name, x + 66, ry + 9);
    ctx.font = '11px system-ui, sans-serif';
    ctx.fillStyle = '#444';
    ctx.fillText(`${RATING_NAME[t.grade]} · ${t.about}`, x + 66, ry + 22, w - 80);
  });
}
