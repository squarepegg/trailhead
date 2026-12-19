import type { Desk } from './activity.ts';
import { hash01, INK } from './ink.ts';
import { localName } from './locals.ts';
import { expose } from './photographer.ts';
import { photoFinish, pressCamera, type Duel } from './press-frame.ts';
import type { View } from './render.ts';
import type { Scene3D } from './render3d.ts';
import type { Run } from './run.ts';

type Pen = CanvasRenderingContext2D;
type Print = { canvas: HTMLCanvasElement; title: string; name: string };
const yellow = '#ffdb58', red = '#ff5138', white = '#fffae7';

function letter(ctx: Pen, text: string, x: number, y: number, size: number, width: number, color: string, outline = 0) {
  ctx.font = `italic 1000 ${size}px 'Arial Black', system-ui, sans-serif`;
  if (outline) {
    ctx.strokeStyle = INK.ink;
    ctx.lineWidth = outline;
    ctx.lineJoin = 'round';
    ctx.strokeText(text, x, y + outline / 4, width);
  }
  ctx.fillStyle = color;
  ctx.fillText(text, x, y, width);
}

function cover(ctx: Pen, run: Run): string {
  const { width: w, height: h } = ctx.canvas;
  const name = run.course.trail!.name;
  const time = `${run.bike.time.toFixed(2)} s`;
  // Inked sunbeams and a two-colour screen. Leave the rider in the middle
  // completely untouched, right down to their own jersey and frame decals.
  ctx.save();
  ctx.translate(w / 2, h / 2);
  for (let i = 0; i < 80; i++) {
    ctx.rotate(Math.PI / 40);
    ctx.fillStyle = i % 2 ? '#fff7c06b' : '#112c4147';
    ctx.beginPath();
    ctx.moveTo(318 + hash01(i) * 95, 0);
    ctx.lineTo(740, -10);
    ctx.lineTo(740, 24);
    ctx.fill();
  }
  ctx.restore();
  ctx.fillStyle = INK.ink;
  ctx.fillRect(0, 0, w, 48);
  ctx.textAlign = 'center';
  letter(ctx, `THE DOWNHILL ISSUE    /    ${run.condition.toUpperCase()}    /    ${Math.round(run.finishX)} M`, w / 2, 33, 23, w - 60, yellow);
  letter(ctx, 'TRAILHEAD', w / 2, 179, 156, w - 72, red, 20);
  letter(ctx, 'TRAILHEAD', w / 2 - 3, 169, 156, w - 72, white);
  ctx.save();
  ctx.translate(w - 139, 284);
  ctx.rotate(.12);
  ctx.fillStyle = yellow;
  ctx.strokeStyle = INK.ink;
  ctx.lineWidth = 8;
  ctx.beginPath();
  for (let i = 0; i < 36; i++) {
    const radius = i % 2 ? 79 : 98;
    ctx.lineTo(Math.cos(i * Math.PI / 18) * radius * 1.14, Math.sin(i * Math.PI / 18) * radius);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  letter(ctx, 'NEW', 0, -10, 35, 110, INK.ink);
  letter(ctx, 'PB!', 0, 42, 65, 120, red, 8);
  ctx.restore();
  ctx.save();
  ctx.translate(0, 936);
  ctx.rotate(-.052);
  ctx.fillStyle = INK.ink;
  ctx.fillRect(-20, 0, w + 40, 300);
  ctx.fillStyle = red;
  ctx.fillRect(-20, 0, w + 40, 9);
  ctx.fillStyle = '#3c4656';
  ctx.beginPath();
  for (let y = 20; y < 261; y += 12) for (let x = 410 + y; x < w; x += 12) {
    ctx.moveTo(x + 3, y);
    ctx.arc(x, y, 3, 0, Math.PI * 2);
  }
  ctx.fill();
  ctx.textAlign = 'left';
  letter(ctx, name.toUpperCase(), 44, 97, 96, w - 88, white);
  letter(ctx, time, 44, 175, 85, 394, yellow);
  letter(ctx, 'PERSONAL BEST', 476, 144, 37, 324, white);
  letter(ctx, `${run.bike.clean} CLEAN   /   ${run.score} PTS`, 476, 178, 24, 324, yellow);
  ctx.restore();
  ctx.strokeStyle = INK.ink;
  ctx.lineWidth = 24;
  ctx.strokeRect(0, 0, w, h);
  return `Personal best · ${name} · ${time}`;
}

function linePhoto(ctx: Pen, run: Run, duel: Duel, line: number): string {
  const { width: w, height: h } = ctx.canvas;
  const name = localName(run.rivals[duel.index]!.name);
  const margin = duel.margin;
  const detail = 'seconds' in margin ? margin.seconds < .0001 ? `Same tick as ${name}` : `${margin.seconds.toFixed(3)} s behind ${name}` :
    `${name} · ${margin.metres.toFixed(2)} m still to go`;
  ctx.fillStyle = INK.ink;
  ctx.fillRect(0, 0, w, 100);
  ctx.fillRect(0, h - 104, w, 104);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    ctx.fillStyle = (i + j) % 2 ? white : INK.ink;
    ctx.fillRect(i * 25, j * 25, 25, 25);
  }
  letter(ctx, 'PHOTO FINISH', 123, 73, 65, w * .43, white);
  ctx.textAlign = 'right';
  letter(ctx, `${run.course.trail!.name.toUpperCase()}  /  ${run.bike.time.toFixed(3)} s`, w - 36, 66, 36, w * .41, yellow);
  ctx.fillStyle = yellow;
  for (let i = 0; i < 2; i++) {
    const y = i ? h - 104 : 100;
    ctx.beginPath();
    ctx.moveTo(line - 16, y);
    ctx.lineTo(line + 16, y);
    ctx.lineTo(line, y + (i ? -26 : 26));
    ctx.fill();
  }
  ctx.fillStyle = '#ffe160ae';
  ctx.fillRect(line - 1, 100, 2, h - 204);
  letter(ctx, detail.toUpperCase(), w - 36, h - 35, 46, w - 412, white);
  ctx.textAlign = 'left';
  letter(ctx, `YOU   /   P${run.rank}`, 36, h - 35, 50, 300, yellow);
  return `Photo finish · ${run.course.trail!.name} · P${run.rank} · ${detail}`;
}

// The final frame already has the correct rider poses and scenery. Re-shoot
// only when the result calls for a print; never sample a live frame buffer.
let pending: { scene: Scene3D; run: Run } | undefined;
let current = false;
let magazine: Print | undefined;
let photo: Print | undefined;
let latest: Print | undefined;

export function capturePress(scene: Scene3D, view: View): void {
  if (view.replay || view.film) return;
  current = false;
  const { run } = view;
  pending = run.over && !run.dead && run.rush ? { scene, run } : undefined;
}

function print(scene: Scene3D, run: Run, duel?: Duel): Print | undefined {
  const canvas = document.createElement('canvas');
  canvas.width = duel ? 1280 : 864;
  canvas.height = duel ? 800 : 1152;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return;
  const camera = pressCamera(run, canvas.width / canvas.height, duel);
  scene.shoot(camera, () => expose(scene, ctx), duel?.index);
  // At a view offset of -x the timing plane moves right by x frame widths.
  const line = canvas.width * (.5 - (camera.view?.offsetX ?? 0) / camera.aspect);
  const title = duel ? linePhoto(ctx, run, duel, line) : cover(ctx, run);
  canvas.setAttribute('aria-label', title);
  return { canvas, title, name: duel ? 'photo-finish' : 'cover' };
}

export function pressFinish(run: Run, pb: boolean): void {
  current = false;
  const frame = pending;
  pending = undefined;
  if (frame?.run !== run) return;
  const { scene } = frame;
  const duel = photoFinish(run);
  if ((!pb && !duel) || !scene.canvas.width || !scene.canvas.height || scene.canvas.getContext('webgl2')?.isContextLost()) return;
  if (pb) {
    const issue = print(scene, run);
    if (issue) { latest = magazine = issue; current = true; }
  }
  if (duel) {
    const freeze = print(scene, run, duel);
    if (freeze) { latest = photo = freeze; current = true; }
  }
}

export function hasPress(): boolean { return current; }

export function pressPanel(desk: Desk): HTMLElement {
  const panel = document.createElement('section');
  panel.innerHTML = `<h2>Trailhead press</h2><p>Set a personal best to make the cover. Finish within two metres of a chaser or 0.12 seconds behind a rival for a finish-line photo.</p>`;
  if (latest) {
    const controls = document.createElement('div');
    const page = document.createElement('div');
    const title = document.createElement('p');
    const save = document.createElement('button');
    save.textContent = 'Save print';
    save.className = 'primary';
    const status = document.createElement('small');
    status.setAttribute('role', 'status');
    status.textContent = 'The latest of each stays in this tab until you reload. Save a copy to keep it.';
    const select = (issue: Print) => {
      for (const button of controls.querySelectorAll('button')) button.setAttribute('aria-pressed', String(button.value === issue.name));
      const image = issue.canvas;
      Object.assign(image.style, { display: 'block', margin: '12px auto', maxWidth: '100%', maxHeight: '60dvh', height: 'auto', width: 'auto' });
      page.replaceChildren(image);
      title.textContent = issue.title;
      save.onclick = () => {
        image.toBlob(blob => {
          if (!blob) { status.textContent = 'Could not encode this print.'; return; }
          const link = document.createElement('a');
          link.href = URL.createObjectURL(blob);
          link.download = `trailhead-${issue.name}.png`;
          link.click();
          setTimeout(() => URL.revokeObjectURL(link.href), 1000);
        });
      };
    };
    for (const issue of [photo, magazine]) if (issue) {
      const button = document.createElement('button');
      button.value = issue.name;
      button.textContent = issue === photo ? 'Photo finish' : 'Magazine cover';
      button.onclick = () => select(issue);
      controls.append(button, ' ');
    }
    select(latest);
    panel.append(controls, page, title, status, save, ' ');
  }
  const studio = document.createElement('button');
  studio.textContent = 'Ride photos & replay studio';
  studio.onclick = () => desk.show('studio');
  panel.append(studio);
  return panel;
}
