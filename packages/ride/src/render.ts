import { RATING_NAME, sectionAt, signText, stretchAt, type Stretch } from './course.ts';
import type { Fx } from './fx.ts';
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
  /** Screen shake offset (px) and a clock (s), both presentation only. */
  shakeX: number;
  shakeY: number;
  time: number;
  fx: Fx;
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

/** HUD only, on a cleared canvas, for a renderer that draws the world itself (the 3D view). */
export function drawOverlay(v: View): void {
  v.ctx.clearRect(0, 0, v.W, v.H);
  drawAirHint(v);
  drawHud(v);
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

function drawHud(v: View): void {
  const { ctx, W, H, run } = v;
  const b = run.bike;
  // A light panel under the score block: the 3D scene behind it can be dark green.
  ctx.fillStyle = '#ffffffc0';
  ctx.fillRect(8, 8, 232, 66);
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
    // Ties share a rank, the same rule as `Run.rank` (strictly higher scores ahead).
    const place = 1 + rows.filter((o) => o.score > r.score).length;
    ctx.fillText(`${place}. ${r.name} · ${r.score}${r.me ? '' : ` · heat ${r.heat.toFixed(1)}`}`, W - 16, y);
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
    ctx.fillRect(mx + (r.x / g.length) * mw - 2, my + 40 - ((r.run.bike.y - lo) / (hi - lo)) * 40 - 5, 4, 4);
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
    'R restart   M sound',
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
  // Leave room for either the ready prompt or the 150 px results card, plus a gap.
  const chooserTop = Math.max(H * 0.2 + 40, H * 0.14 + 160);
  if (v.park && v.phase !== 'run') drawTrailChooser(v, v.park, chooserTop);
  if (v.phase === 'ready') {
    // Between the score block and the leaderboard, on a panel (the 3D scene behind can be dark).
    // On a narrow window there is no room between the two panels: take the full width, under the leaderboard.
    const narrow = W < 800;
    const w = narrow ? W - 16 : W - 540;
    const cx = W / 2;
    const height = 62;
    const top = narrow ? Math.min(200, chooserTop - height - 10) : H * 0.2 - 28;
    ctx.fillStyle = '#ffffffc0';
    ctx.fillRect(cx - w / 2, top, w, height);
    ctx.fillStyle = '#222';
    ctx.textAlign = 'center';
    ctx.font = '600 18px system-ui, sans-serif';
    ctx.fillText('Space or ↑ to drop in · 3 lives · R restarts · M sound', cx, top + 28, w - 16);
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillText('pedalling is automatic · ↓ brake · Space: hold to load, let go to pump or hop · in the air: ← → flip, Z X C ↑ ↓ Space tricks', cx, top + 50, w - 16);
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
function drawTrailChooser(v: View, park: NonNullable<View['park']>, y: number): void {
  const { ctx, W } = v;
  const rowH = 30;
  const w = Math.min(W - 40, 760);
  const h = park.trails.length * rowH + 34;
  const x = W / 2 - w / 2;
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
