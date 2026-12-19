import type { Course } from './course.ts';
import type { Marker, Sample, Trace } from './analysis-data.ts';
import { ridingWidth } from './rush.ts';

const W = 440, H = 244, PROFILE = 148, CX = 180, SCALE = 21;
const INK = '#132e33';
const badges = { Brake: '#a12920', Compress: '#1755a3', Release: '#08734e' };

function bike(ctx: CanvasRenderingContext2D, at: Sample, color: string) {
  ctx.save();
  ctx.rotate(-at.angle);
  ctx.scale(at.facing * SCALE, SCALE);
  ctx.lineCap = 'round';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.11;
  for (const hub of [-0.55, 0.55]) {
    ctx.beginPath();
    ctx.arc(hub, 0.35, 0.32, 0, 2 * Math.PI);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(-0.55, 0.35);
  ctx.lineTo(-0.22, -0.12);
  ctx.lineTo(0.34, -0.16);
  ctx.lineTo(0, 0.27);
  ctx.lineTo(-0.55, 0.35);
  ctx.moveTo(0.55, 0.35);
  ctx.lineTo(0.28, -0.36);
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = 0.06;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, 0.24);
  ctx.lineTo(0.04, -0.08);
  ctx.lineTo(-0.29, -0.4 - at.ext);
  ctx.lineTo(0.08, -0.83 - at.ext);
  ctx.lineTo(0.37, -0.65 - at.ext);
  ctx.lineTo(0.28, -0.36);
  ctx.lineWidth = 0.18;
  ctx.strokeStyle = INK;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0.19, -1.06 - at.ext, 0.2, 0, 2 * Math.PI);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = 0.08;
  ctx.stroke();
  ctx.restore();
}

/** Both views project the same profile metres; the lower view also uses the
 * mountain plan's heading and each tyre line's signed offset from the centre. */
function draw(ctx: CanvasRenderingContext2D, course: Course, trace: Trace, at: Sample, color: string) {
  const { ground, plan } = course, { frames } = trace;
  let start = at.tick, end = at.tick;
  while (start && frames[start - 1]!.leg === at.leg && frames[start]!.x > at.x - 15) start--;
  while (end + 1 < frames.length && frames[end + 1]!.leg === at.leg && frames[end]!.x < at.x + 18) end++;
  const focus = Math.max(at.y - 1.7, ground.line(at.x) + 0.8);
  const px = (x: number) => CX + (x - at.x) * SCALE;
  const py = (y: number) => 72 - (y - focus) * SCALE;
  ctx.fillStyle = '#d1eade';
  ctx.fillRect(0, 0, W, PROFILE);
  ctx.beginPath();
  ctx.moveTo(-1, PROFILE);
  for (let i = ground.seg(at.x - 10); i <= ground.seg(at.x + 14) + 1; i++) {
    ctx.lineTo(px(ground.xs[i]!), py(ground.ys[i]!));
  }
  ctx.lineTo(W + 1, PROFILE);
  ctx.fillStyle = '#b78353';
  ctx.fill();
  ctx.strokeStyle = '#78462d';
  ctx.lineWidth = 3;
  ctx.stroke();
  for (const deck of ground.decks) {
    if (deck.xs[0]! > at.x + 14 || deck.xs.at(-1)! < at.x - 10) continue;
    ctx.beginPath();
    deck.xs.forEach((x, i) => ctx.lineTo(px(x), py(deck.ys[i]!)));
    ctx.stroke();
  }
  ctx.beginPath();
  for (let i = start; i <= end; i++) ctx.lineTo(px(frames[i]!.x), py(frames[i]!.y));
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.save();
  ctx.translate(CX, py(at.y));
  bike(ctx, at, color);
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, PROFILE, W, H - PROFILE);
  ctx.clip();
  ctx.fillStyle = '#224b43';
  ctx.fillRect(0, PROFILE, W, H - PROFILE);
  const centre = plan.at(at.x);
  const lateral = Math.min(13, 38 / (course.trail?.track?.width ?? 1.1));
  ctx.translate(CX, (H + PROFILE) / 2);
  ctx.scale(SCALE, lateral);
  ctx.rotate(-centre.h);
  ctx.translate(-centre.x, -centre.z);
  function point(x: number, d: number) {
    const pos = plan.at(x);
    ctx.lineTo(pos.x - d * Math.sin(pos.h), pos.z + d * Math.cos(pos.h));
  }
  ctx.beginPath();
  for (const side of [1, -1]) {
    for (let j = -26; j <= 26; j++) {
      const x = at.x + 2 + side * j / 2;
      point(x, side * ridingWidth(plan.turn(x), side, x, course.trail));
    }
  }
  ctx.closePath();
  ctx.fillStyle = '#d3a66e';
  ctx.fill();
  ctx.strokeStyle = '#936136';
  ctx.lineWidth = 0.16;
  ctx.stroke();
  ctx.beginPath();
  for (let j = -22; j <= 30; j++) point(at.x + j / 2, 0);
  ctx.strokeStyle = '#fffbedaa';
  ctx.setLineDash([0.35, 0.35]);
  ctx.lineWidth = 0.08;
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.beginPath();
  for (let i = start; i <= end; i++) point(frames[i]!.x, frames[i]!.offset);
  ctx.lineWidth = 0.34;
  ctx.strokeStyle = INK;
  ctx.stroke();
  ctx.lineWidth = 0.18;
  ctx.strokeStyle = color;
  ctx.stroke();
  ctx.restore();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(CX, (H + PROFILE) / 2 + lateral * at.offset, 6, 0, 2 * Math.PI);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.stroke();

  ctx.font = 'bold 12px system-ui';
  ctx.textAlign = 'center';
  for (const m of trace.markers) {
    if (m.at.tick < start || m.at.tick > end) continue;
    const x = px(m.at.x), y = m.action === 'Brake' ? 15 : 36;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, py(m.at.y));
    ctx.strokeStyle = ctx.fillStyle = badges[m.action];
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, 10, 0, 2 * Math.PI);
    ctx.fill();
    ctx.fillStyle = 'white';
    ctx.fillText(m.action[0]!, x, y + 4);
  }
}

export function riderPane(course: Course, trace: Trace, label: string, color: string, jump: (m: Marker) => void) {
  const pane = document.createElement('section');
  pane.innerHTML = `<div><strong></strong><span></span></div><canvas></canvas><small></small>`;
  pane.querySelector('strong')!.textContent = label;
  const state = pane.querySelector('span')!, caption = pane.querySelector('small')!;
  const canvas = pane.querySelector('canvas')!;
  canvas.width = W * 2;
  canvas.height = H * 2;
  canvas.setAttribute('aria-label', `${label} · trail profile and overhead line`);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(2, 2);
  if (trace.markers.length) {
    const marks = document.createElement('select');
    marks.setAttribute('aria-label', `${label} input markers`);
    const count = trace.markers.length;
    marks.add(new Option(`${count} ${count === 1 ? 'marker' : 'markers'} · jump to…`, ''));
    for (const { action, at } of trace.markers) marks.add(new Option(`${action} · ${at.x.toFixed(1)} m · ${at.time.toFixed(2)} s`));
    marks.onchange = () => {
      if (marks.selectedIndex > 0) jump(trace.markers[marks.selectedIndex - 1]!);
      marks.selectedIndex = 0;
    };
    pane.append(marks);
  }
  function render(at?: Sample) {
    if (!at) {
      state.textContent = 'Out of range';
      caption.textContent = 'No recorded line at this distance.';
      ctx.clearRect(0, 0, W, H);
      return;
    }
    state.textContent = `${at.time.toFixed(3)} s · ${(at.speed * 3.6).toFixed(1)} km/h`;
    caption.textContent = `${at.offset.toFixed(2)} m lateral · ${at.surface}${at.braking ? ' · brake' : ''}${at.compressing ? ' · compress' : ''}`;
    draw(ctx, course, trace, at, color);
  }
  return { pane, render };
}
