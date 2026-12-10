import { DAY_MS } from '@viz/core';
import { profileEnd } from './terrain.ts';
import { hillAt, riddenHills, type Course, type Hill } from './hills.ts';
import type { Sim } from './sim.ts';

/** How much taller than wide the overview draws the world, so hill heights read at 1/50th zoom. */
const OVERVIEW_STRETCH = 4;
const RIDE_VIEW_METRES = 64;

export interface Camera {
  x: number;
  y: number;
  sx: number;
  sy: number;
}

export type Phase = 'ready' | 'run' | 'over';

export function rideCamera(sim: Sim, W: number, H: number, prev: Camera | null): Camera {
  const sx = H / RIDE_VIEW_METRES;
  const target = { x: sim.x + (0.2 * W) / sx, y: sim.ground.height(sim.x) * 0.5 + sim.y * 0.5 };
  // Ease vertically only; horizontally the rider holds a fixed place on screen.
  const y = prev ? prev.y + (target.y - prev.y) * 0.08 : target.y;
  return { x: target.x, y, sx, sy: sx };
}

export function overviewCamera(course: Course, W: number, H: number): Camera {
  const sx = (W * 0.94) / course.ground.length;
  const g = course.ground;
  const fall = Math.abs(g.height(0) - g.height(g.length)) + 20;
  const sy = Math.min(sx * OVERVIEW_STRETCH, (H * 0.5) / fall);
  return { x: g.length / 2, y: (g.height(0) + g.height(g.length)) / 2 + 5, sx, sy };
}

export function lerpCamera(a: Camera, b: Camera, t: number): Camera {
  const l = (p: number, q: number) => p + (q - p) * t;
  // Zoom is multiplicative so the middle of the transition does not feel like it jumps.
  const g = (p: number, q: number) => p * Math.pow(q / p, t);
  return { x: l(a.x, b.x), y: l(a.y, b.y), sx: g(a.sx, b.sx), sy: g(a.sy, b.sy) };
}

export interface Frame {
  ctx: CanvasRenderingContext2D;
  W: number;
  H: number;
  cam: Camera;
  /** 0 ride camera, 1 overview. */
  zoom: number;
  course: Course;
  sim: Sim;
  phase: Phase;
  holding: boolean;
  best: number;
  status: string;
  /** Overview hover position in screen px, or null. */
  hover: number | null;
  toast: { text: string; age: number } | null;
}

const px = (f: Frame, x: number) => (x - f.cam.x) * f.cam.sx + f.W / 2;
const py = (f: Frame, y: number) => f.H * 0.62 - (y - f.cam.y) * f.cam.sy;
export const worldX = (cam: Camera, W: number, sx: number) => cam.x + (sx - W / 2) / cam.sx;

function hillFill(h: Hill | null): string {
  return h ? `hsl(${h.view.hue} 38% 62%)` : '#9aa3a8';
}

export function draw(f: Frame): void {
  const { ctx, W, H, course } = f;
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#dfe7ea');
  sky.addColorStop(1, '#f4efe6');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  const left = worldX(f.cam, W, 0);
  const right = worldX(f.cam, W, W);
  const ground = course.ground;

  // Ground, one filled strip per hill (or one grey strip when there are no hills).
  const strips: { x0: number; x1: number; hill: Hill | null }[] = course.hills.length
    ? [{ x0: 0, x1: course.hills[0]!.x0, hill: null }, ...course.hills.map((hill) => ({ x0: hill.x0, x1: hill.x1, hill }))]
    : [{ x0: 0, x1: ground.length, hill: null }];
  const hovered = f.zoom > 0.5 && f.hover !== null ? hillAt(course.hills, worldX(f.cam, W, f.hover)) : null;
  for (const s of strips) {
    const a = Math.max(s.x0, left);
    const b = Math.min(s.x1, right);
    if (b <= a) continue;
    ctx.beginPath();
    ctx.moveTo(px(f, a), H);
    const n = Math.max(2, Math.ceil(((b - a) * f.cam.sx) / 3));
    for (let i = 0; i <= n; i++) {
      const x = a + ((b - a) * i) / n;
      ctx.lineTo(px(f, x), py(f, ground.height(x)));
    }
    ctx.lineTo(px(f, b), H);
    ctx.closePath();
    ctx.fillStyle = hillFill(s.hill);
    ctx.fill();
    if (s.hill && s.hill === hovered) {
      ctx.strokeStyle = '#222';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  ctx.font = '12px system-ui, sans-serif';
  ctx.fillStyle = '#333';
  for (const h of course.hills) {
    if (h.x1 < left || h.x0 > right) continue;
    const cx = px(f, (h.x0 + h.x1) / 2);
    const top = py(f, ground.height((h.x0 + h.x1) / 2));
    ctx.save();
    ctx.translate(cx, top - 6);
    if (f.zoom > 0.5) ctx.rotate(-Math.PI / 2);
    ctx.textAlign = f.zoom > 0.5 ? 'left' : 'center';
    ctx.fillText(h.view.name, 0, 4);
    ctx.restore();
  }

  drawFeatures(f, left, right);
  drawBugs(f, left, right);
  drawRider(f);
  drawHud(f, hovered);
}

/** Kickers and drops: a dirt-coloured surface strip, plus a post at the lip or edge so they read against the hills. */
function drawFeatures(f: Frame, left: number, right: number): void {
  const { ctx, course } = f;
  const k = f.cam.sx;
  for (const p of course.features) {
    const end = profileEnd(p);
    if (end < left || p.x > right) continue;
    const kick = p.kind === 'kicker';
    ctx.strokeStyle = kick ? '#8a5a2b' : '#4a3a5a';
    ctx.lineWidth = Math.max(2, (f.zoom > 0.5 ? 0.6 : 0.5) * k);
    ctx.beginPath();
    const n = Math.max(2, Math.ceil(((end - p.x) * k) / 3));
    for (let i = 0; i <= n; i++) {
      const x = p.x + ((end - p.x) * i) / n;
      const sx = px(f, x);
      const sy = py(f, course.ground.height(x));
      if (i) ctx.lineTo(sx, sy);
      else ctx.moveTo(sx, sy);
    }
    ctx.stroke();
    // Post: flag on a kicker's lip, striped post at a drop's edge.
    const ex = p.x + p.edge;
    const bx = px(f, ex);
    const by = py(f, course.ground.height(ex));
    const h = f.zoom > 0.5 ? 14 : 2.6 * k;
    ctx.strokeStyle = '#222';
    ctx.lineWidth = Math.max(1, 0.12 * k);
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(bx, by - h);
    ctx.stroke();
    ctx.fillStyle = kick ? '#e8a33d' : '#d33';
    ctx.beginPath();
    ctx.moveTo(bx, by - h);
    ctx.lineTo(bx + h * 0.5, by - h * 0.8);
    ctx.lineTo(bx, by - h * 0.6);
    ctx.fill();
  }
}

/** Bugs are decoration (see HILL.maxBugs): a body, six legs, flattened once hit. */
function drawBugs(f: Frame, left: number, right: number): void {
  const { ctx, sim } = f;
  const k = f.cam.sx;
  for (const b of sim.bugs) {
    if (b.x < left || b.x > right) continue;
    const x = px(f, b.x);
    const y = py(f, sim.ground.height(b.x));
    ctx.strokeStyle = ctx.fillStyle = b.hit ? '#7a3b3b88' : '#3b2a2a';
    ctx.lineWidth = Math.max(1, 0.12 * k);
    const r = (f.zoom > 0.5 ? 5 : 0.8 * k);
    const squash = b.hit ? 0.25 : 1;
    ctx.beginPath();
    ctx.ellipse(x, y - r * squash, r, r * squash, 0, 0, Math.PI * 2);
    ctx.fill();
    if (f.zoom > 0.5 || b.hit) continue;
    for (const d of [-0.6, 0, 0.6]) {
      ctx.beginPath();
      ctx.moveTo(x + d * r, y - r * 0.5);
      ctx.lineTo(x + d * r * 1.7, y);
      ctx.stroke();
    }
  }
}

function drawRider(f: Frame): void {
  const { ctx, sim } = f;
  if (f.zoom > 0.5) {
    // Overview: a marker where the run is.
    ctx.fillStyle = '#d33';
    ctx.beginPath();
    ctx.arc(px(f, sim.x), py(f, sim.y), 4, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  const k = f.cam.sx;
  ctx.save();
  ctx.translate(px(f, sim.x), py(f, sim.y));
  ctx.rotate(-sim.angle);
  ctx.fillStyle = f.holding ? '#c33' : '#555';
  ctx.beginPath();
  ctx.arc(0, -0.6 * k, 0.6 * k, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#222';
  ctx.fillRect(-1.1 * k, -1.7 * k, 2.2 * k, 0.5 * k);
  ctx.beginPath();
  ctx.arc(0.3 * k, -2.3 * k, 0.5 * k, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  if (f.holding && sim.grounded) {
    // Charge meter above the rider: fuller means a bigger pop on release.
    const w = 2.4 * k * (sim.charge / sim.tuning.chargeTime);
    ctx.fillStyle = '#c33';
    ctx.fillRect(px(f, sim.x) - 1.2 * k, py(f, sim.y) - 4.2 * k, w, 0.3 * k);
  }
}

function drawHud(f: Frame, hovered: Hill | null): void {
  const { ctx, W, H, sim } = f;
  ctx.fillStyle = '#222';
  ctx.textAlign = 'left';
  ctx.font = '600 20px system-ui, sans-serif';
  ctx.fillText(String(sim.score), 16, 30);
  ctx.font = '12px system-ui, sans-serif';
  const speed = sim.grounded ? sim.speed : Math.hypot(sim.vx, sim.vy);
  ctx.fillText(`${Math.round(sim.x)} m · ${speed.toFixed(0)} m/s · best ${f.best}`, 16, 48);
  ctx.fillText(f.status, 16, H - 14);

  const hill = hovered ?? (f.phase === 'run' ? hillAt(f.course.hills, sim.x) : null);
  if (hill) {
    const v = hill.view;
    const active = Math.max(0, v.lastTouched - v.firstSeen) / DAY_MS;
    const idle = Math.max(0, Date.now() - v.lastTouched) / DAY_MS;
    ctx.font = '600 14px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(v.name, W / 2, 28);
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillText(`${hill.peak.toFixed(0)} m tall: heat ${v.heat.toFixed(1)} · ${Math.round(hill.x1 - hill.x0)} m wide: active ${Math.round(active)} d · last touched ${Math.round(idle)} d ago`, W / 2, 46);
  }

  if (f.toast && f.toast.age < 1.2) {
    ctx.globalAlpha = 1 - f.toast.age / 1.2;
    ctx.font = '600 22px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(f.toast.text, W * 0.5, H * 0.3 - f.toast.age * 20);
    ctx.globalAlpha = 1;
  }

  ctx.textAlign = 'center';
  if (f.phase === 'ready') {
    ctx.font = '600 18px system-ui, sans-serif';
    ctx.fillText('Press and hold anywhere (or Space) to ride', W / 2, H * 0.2);
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillText('hold on the ground: dive · release on an upslope: launch · hold in the air: spin · land along the slope', W / 2, H * 0.2 + 22);
    if (f.course.hills.length) {
      ctx.fillText('Each hill is a repo, oldest left to newest right. Taller: more recent activity. Wider: longer-lived. Hover a hill.', W / 2, H * 0.2 + 42);
    }
  }
  if (f.phase === 'over') drawCard(f);
  ctx.textAlign = 'left';
}

function drawCard(f: Frame): void {
  const { ctx, W, H, sim } = f;
  const rode = riddenHills(f.course.hills, sim.x);
  const w = 360;
  const x = W / 2 - w / 2;
  const y = H * 0.14;
  const lines = [
    `${sim.score} points${sim.score >= f.best ? ' · new best' : ` · best ${f.best}`}`,
    `${Math.round(sim.x)} m · ${sim.totalAir.toFixed(1)} s of air`,
    `${sim.clean} clean · ${sim.bad} sketchy · ${sim.flips} flips · ${sim.bugsCleared} bugs hopped, ${sim.bugsHit} hit`,
  ];
  if (rode.length) {
    const names = rode.map((h) => h.view.name);
    const shown = names.length > 6 ? [...names.slice(0, 6), `+${names.length - 6} more`] : names;
    lines.push(`Rode ${rode.length} of ${f.course.hills.length} repos:`, shown.join(' → '));
  }
  ctx.fillStyle = '#fffe';
  ctx.fillRect(x, y, w, 28 + lines.length * 20 + 24);
  ctx.fillStyle = '#222';
  ctx.font = '600 16px system-ui, sans-serif';
  ctx.fillText('Run over', W / 2, y + 22);
  ctx.font = '13px system-ui, sans-serif';
  lines.forEach((t, i) => ctx.fillText(t, W / 2, y + 48 + i * 20, w - 16));
  ctx.font = '12px system-ui, sans-serif';
  ctx.fillText('Press to ride again', W / 2, y + 28 + lines.length * 20 + 16);
}
