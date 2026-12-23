import './proto/proto.css';
import * as THREE from 'three';
import { STEP } from './bike.ts';
import { Fx } from './fx.ts';
import { mountGameMode } from './game-mode.ts';
import { raceClock } from './mountain.ts';
import type { View } from './render.ts';
import { Scene3D } from './render3d.ts';
import { FOCUS_PACE, Stakes, type Mark } from './stakes.ts';

declare global {
  interface Window { __stakes: { readonly ride: Stakes; readonly scene: Scene3D } }
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('c'), ctx = canvas.getContext('2d')!;
const scene = new Scene3D(document.body);
let ride = new Stakes();
scene.setInk(true);
scene.rider.wear('local');
scene.load(ride.course);
window.__stakes = { get ride() { return ride; }, scene };
const view: View = { ctx, W: innerWidth, H: innerHeight, run: ride.run, best: 0, status: '', toasts: [],
  phase: 'ready', shakeX: 0, shakeY: 0, time: 0, fx: new Fx(ride.run.bike, ride.run.rush) };
const brake = $('brake'), focus = $('focus'), fill = focus.querySelector('i')!, focusLabel = $('focus-label');
const hint = $('hint'), toast = $('toast'), panel = $('finish'), again = $('again');
const interrupted = $<HTMLDialogElement>('interrupted'), graphicsStatus = $('graphics-status'), resume = $('graphics-resume');
const stroke = new Set<number>();
interface Gesture {
  id: number; x: number; y: number; px: number; py: number; sx: number; sy: number;
  air: boolean; moved: boolean; queued: boolean; points: Mark[];
}
let finger: Gesture | null = null;
let graphics: 'ready' | 'lost' | 'restored' | 'error' = 'ready';
let active = false, acc = 0, age = 0, serial = 0;

// Real position and width come from the native surface, not from a screen-space lane.
for (const x of ride.gates) {
  const lo = -ride.width(x, -1) - .08, hi = x === ride.choice ? 0 : ride.width(x, 1) + .08;
  const left = scene.trailPoint(new THREE.Vector3(), x, lo), right = scene.trailPoint(new THREE.Vector3(), x, hi);
  const top = new THREE.Vector3().lerpVectors(left, right, .5);
  top.y = Math.max(left.y, right.y) + 2.65;
  const wood = new THREE.MeshStandardMaterial({ color: '#563835' });
  const gold = new THREE.MeshStandardMaterial({ color: '#ffc35c' });
  for (const base of [left, right]) {
    const pole = new THREE.Mesh(new THREE.BoxGeometry(.17, top.y - base.y, .17), wood);
    pole.position.copy(base);
    pole.position.y = (top.y + base.y) / 2;
    scene.scene.add(pole);
  }
  const beam = new THREE.Mesh(new THREE.BoxGeometry(hi - lo, .34, .22), gold);
  beam.position.copy(top);
  beam.rotation.y = -Math.atan2(right.z - left.z, right.x - left.x);
  scene.scene.add(beam);
}

const cursor = new THREE.Vector2(), ray = new THREE.Raycaster();
const hit = new THREE.Vector3(), uv = new THREE.Vector3(), marker = new THREE.Vector3();
// Cache world-space samples, not screen positions: the camera can move between picks.
const pickRows = Array.from({ length: 56 }, () => ({
  centre: new THREE.Vector3(), left: new THREE.Vector3(), right: new THREE.Vector3(), lo: 0, hi: 0,
}));
let pickOrigin = -Infinity;
function preparePick(current: number): void {
  const origin = Math.floor(current / 4) * 4;
  if (origin === pickOrigin) return;
  pickOrigin = origin;
  for (let i = 0; i < pickRows.length; i++) {
    const row = pickRows[i]!, x = origin + i;
    row.lo = -ride.width(x, -1);
    row.hi = ride.width(x, 1);
    scene.trailPoint(row.centre, x, 0);
    scene.trailPoint(row.left, x, row.lo);
    scene.trailPoint(row.right, x, row.hi);
  }
}
function pick(px: number, py: number): Mark | null {
  cursor.set(px / view.W * 2 - 1, 1 - py / view.H * 2);
  ray.setFromCamera(cursor, scene.camera);
  const current = ride.run.bike.x;
  preparePick(current);
  const limit = Math.min(current + 50, ride.run.finishX);
  let best = Infinity, result: Mark | null = null;
  const test = (u: THREE.Vector3, v: THREE.Vector3, w: THREE.Vector3, x0: number, x1: number, d0: number, d1: number, d2: number) => {
    if (!ray.ray.intersectTriangle(u, v, w, false, hit)) return;
    const distance = ray.ray.origin.distanceToSquared(hit);
    if (distance >= best || !THREE.Triangle.getBarycoord(hit, u, v, w, uv)) return;
    const x = x0 + (x1 - x0) * uv.z;
    if (x <= current + .5 || x > limit) return;
    best = distance;
    result = { x, d: d0 * uv.x + d1 * uv.y + d2 * uv.z };
  };
  for (let i = Math.floor(current - pickOrigin); pickOrigin + i < limit; i++) {
    const x = pickOrigin + i, a = pickRows[i]!, b = pickRows[i + 1]!;
    // Two strips straddle the crown, so sloped berms remain pickable.
    test(a.centre, a.left, b.centre, x, x + 1, 0, a.lo, 0);
    test(b.centre, b.left, a.left, x + 1, x, 0, b.lo, a.lo);
    test(a.centre, a.right, b.centre, x, x + 1, 0, a.hi, 0);
    test(b.centre, b.right, a.right, x + 1, x, 0, b.hi, a.hi);
  }
  return result;
}

function sampleStroke(f: Gesture): void {
  if (!f.queued) return;
  f.queued = false;
  const dx = f.px - f.sx, dy = f.py - f.sy;
  const count = Math.min(6, Math.ceil(Math.hypot(dx, dy) / 18));
  if (!count) return;
  // Walk the coalesced segment so a swipe ending just off the dirt still marks the trail it crossed.
  const first = f.points.findIndex(p => p.x > ride.run.bike.x + .5);
  if (first !== 0) f.points.splice(0, first < 0 ? f.points.length : first);
  let added = false;
  for (let i = 1; i <= count; i++) {
    const t = i / count, point = pick(f.sx + dx * t, f.sy + dy * t);
    if (!point || point.x <= (f.points.at(-1)?.x ?? -Infinity) + .2) continue;
    f.points.push(point);
    added = true;
  }
  f.sx = f.px;
  f.sy = f.py;
  if (added) ride.draw(f.points);
}

canvas.addEventListener('pointerdown', e => {
  if (!active || graphics !== 'ready' || ride.wipingOut || finger || e.button !== 0) return;
  const air = !ride.run.bike.grounded && ride.run.bike.airTime > .12;
  canvas.setPointerCapture(e.pointerId);
  finger = { id: e.pointerId, x: e.clientX, y: e.clientY, px: e.clientX, py: e.clientY, sx: e.clientX, sy: e.clientY,
    air, moved: false, queued: false, points: [] };
  const point = !air && pick(e.clientX, e.clientY);
  if (point) finger.points.push(point);
});
canvas.addEventListener('pointermove', e => {
  if (finger?.id !== e.pointerId || finger.air) return;
  finger.moved ||= Math.hypot(e.clientX - finger.x, e.clientY - finger.y) > 12;
  if (finger.moved) {
    finger.px = e.clientX;
    finger.py = e.clientY;
    finger.queued = true;
  }
});
canvas.addEventListener('pointerup', e => {
  if (finger?.id !== e.pointerId) return;
  const f = finger;
  finger = null;
  const dx = e.clientX - f.x, dy = e.clientY - f.y;
  if (f.air) {
    if (Math.abs(dx) >= 26 && Math.abs(dx) > Math.abs(dy) * 1.35) ride.swipe(dx < 0 ? -1 : 1);
    else if (dy >= 26 && dy > Math.abs(dx) * 1.35) ride.swipe(0);
  } else if (f.moved || Math.hypot(dx, dy) > 12) {
    sampleStroke(f);
    f.px = e.clientX;
    f.py = e.clientY;
    f.queued = true;
    sampleStroke(f);
  } else {
    const point = pick(e.clientX, e.clientY);
    if (point) ride.tap(point);
  }
});
const release = ['pointerup', 'pointercancel', 'lostpointercapture'] as const;
for (const type of release) {
  canvas.addEventListener(type, e => { if (finger?.id === e.pointerId) finger = null; });
  brake.addEventListener(type, e => stroke.delete(e.pointerId));
}
brake.addEventListener('pointerdown', e => {
  if (graphics !== 'ready') return;
  brake.setPointerCapture(e.pointerId);
  stroke.add(e.pointerId);
});
function clearInput() { finger = null; stroke.clear(); }
function showInterruption(message: string): void {
  clearInput();
  document.body.classList.remove('bullet-time');
  brake.classList.remove('held');
  focus.classList.remove('depleted');
  focusLabel.textContent = 'Focus';
  graphicsStatus.textContent = message;
  resume.hidden = graphics !== 'restored';
  if (!interrupted.open) interrupted.showModal();
  (resume.hidden ? $('graphics-reload') : resume).focus({ preventScroll: true });
}
interrupted.addEventListener('cancel', e => e.preventDefault());
scene.canvas.addEventListener('webglcontextlost', e => {
  e.preventDefault();
  if (graphics === 'error') return;
  graphics = 'lost';
  showInterruption('The browser lost the 3D view. Your run is on hold.');
});
scene.canvas.addEventListener('webglcontextrestored', () => {
  if (graphics !== 'lost') return;
  graphics = 'restored';
  showInterruption('The 3D view is back. Resume to carry on from here.');
});
resume.addEventListener('click', () => {
  if (graphics !== 'restored') return;
  graphics = 'ready';
  interrupted.close();
  last = performance.now();
});
$('graphics-reload').addEventListener('click', () => location.reload());
addEventListener('blur', clearInput);
document.addEventListener('visibilitychange', () => { if (document.hidden) clearInput(); });
mountGameMode(() => true);

function restart(): void {
  if (graphics !== 'ready') return;
  if (ride.time) ride = new Stakes(scene.course!);
  active = true;
  panel.hidden = toast.hidden = true;
  acc = age = serial = 0;
  clearInput();
}
again.addEventListener('click', restart);
$('retry').addEventListener('click', restart);

function finish(): void {
  active = false;
  clearInput();
  $('finish-title').textContent = ride.crashes ? 'Finished' : 'Clean finish';
  $('intro').hidden = true;
  $('results').hidden = false;
  $('score').textContent = String(ride.banked);
  $('medal').textContent = `${ride.challenges}/3 · ${ride.challenges >= 2 ? 'Medal earned' : 'No medal'}`;
  $('time').textContent = raceClock(ride.time);
  $('crashes').textContent = String(ride.crashes);
  const result = { score: ride.banked, time: ride.time };
  for (const [id, eligible] of [['best', true], ['clean-best', !ride.crashes]] as const) {
    const key = `ride-aline-draw-v1-${id}`;
    let record = JSON.parse(localStorage.getItem(key) ?? 'null') as typeof result | null;
    if (eligible && (!record || result.score > record.score || (result.score === record.score && result.time < record.time))) {
      record = result;
      localStorage.setItem(key, JSON.stringify(record));
    }
    $(id).textContent = record ? `${record.score} · ${raceClock(record.time)}` : '—';
  }
  again.textContent = 'Ride again';
  panel.hidden = false;
}

function markerAt(x: number, d: number): boolean {
  scene.trailPoint(marker, x, d);
  marker.y += .1;
  marker.project(scene.camera);
  if (marker.z < -1 || marker.z > 1) return false;
  marker.x = (marker.x + 1) * view.W * .5;
  marker.y = (1 - marker.y) * view.H * .5;
  return true;
}
function drawPath(): void {
  ctx.clearRect(0, 0, view.W, view.H);
  const x = ride.run.bike.x + 1.5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  let started = false;
  const trace = (x: number, d: number) => {
    if (!markerAt(x, d)) { started = false; return; }
    if (started) ctx.lineTo(marker.x, marker.y);
    else ctx.moveTo(marker.x, marker.y);
    started = true;
  };
  let previous: Mark | undefined;
  for (const point of ride.path) {
    if (point.x >= x) {
      if (previous) {
        const span = point.x - previous.x;
        for (let at = Math.max(x, previous.x + 1); at < point.x; at += 1) {
          trace(at, previous.d + (point.d - previous.d) * (at - previous.x) / span);
        }
      }
      trace(point.x, point.d);
    }
    previous = point;
  }
  ctx.strokeStyle = '#151c30'; ctx.lineWidth = 7; ctx.stroke();
  ctx.strokeStyle = '#ffda61'; ctx.lineWidth = 4; ctx.stroke();
  if (ride.pop && markerAt(ride.pop.x, ride.pop.d)) {
    ctx.beginPath(); ctx.arc(marker.x, marker.y, 7, 0, 2 * Math.PI);
    ctx.strokeStyle = '#151c30'; ctx.lineWidth = 5; ctx.stroke();
    ctx.strokeStyle = '#8fe3ff'; ctx.lineWidth = 3; ctx.stroke();
  }
}
function text(el: HTMLElement, value: string) { if (el.textContent !== value) el.textContent = value; }
const speedLabel = $('speed'), riskLabel = $('risk'), bankLabel = $('banked'), challengeLabel = $('challenges');
let last = performance.now();
function update(now: number): void {
  const real = Math.min(.1, Math.max(0, (now - last) / 1000));
  last = now;
  const drawing = active && !!finger && !finger.air && !ride.wipingOut;
  const dt = drawing ? ride.slow(real) : real;
  if (active) {
    if (finger?.queued) sampleStroke(finger);
    const braking = stroke.size > 0;
    for (acc += dt; acc >= STEP; acc -= STEP) {
      ride.step(braking);
      if (ride.wipingOut) finger = null;
    }
    if (view.run !== ride.run) view.fx = new Fx(ride.run.bike, ride.run.rush);
    view.fx.update(dt, ride.run.bike, braking);
    if (ride.finished) finish();
    if (ride.serial !== serial) {
      serial = ride.serial;
      age = 1.6;
      text(toast, ride.message);
    }
  }
  view.run = ride.run;
  view.time += dt;
  view.phase = active ? 'run' : ride.finished ? 'over' : 'ready';
  scene.render(view);
  drawPath();
  text(speedLabel, String(Math.round(ride.run.bike.speed * 3.6)));
  text(riskLabel, String(Math.round(ride.score)));
  text(bankLabel, String(ride.banked));
  text(challengeLabel, `${ride.challenges}/3`);
  const percent = String(Math.round(ride.focus * 100));
  if (focus.getAttribute('aria-valuenow') !== percent) {
    focus.setAttribute('aria-valuenow', percent);
    fill.style.transform = `scaleX(${ride.focus})`;
  }
  const focused = active && !!finger && dt < real;
  const empty = active && drawing && ride.focus <= 0 && !focused;
  document.body.classList.toggle('bullet-time', focused);
  focus.classList.toggle('depleted', empty);
  text(focusLabel, focused ? `Focus · ${FOCUS_PACE}×` : empty ? 'Focus empty' : 'Focus');
  brake.classList.toggle('held', stroke.size > 0);
  age -= real;
  toast.hidden = age <= 0;
  const x = ride.run.bike.x;
  text(hint, focused ? 'Draw your line · lift to return to full speed' :
    empty ? 'Focus empty · still drawing at full speed' :
    ride.airborne ? 'Swipe sideways: Whip · Down: Tabletop' :
    x >= ride.choice - 3 && x < ride.transfer.lip ? 'Left: bank · Right: carry speed into the upper transfer (+300)' :
    x >= ride.chute.x0 - 13 && x < ride.chute.lip ? 'High Chute · draw right onto the shelf, then stay high' :
    x >= ride.berm.x0 - 17 && x < ride.berm.x1 ? 'Berm Rail · draw an arc up the outside wall and hold it' :
    'Draw your line · Tap to pump or pop · Gold arches bank points');
}

function frame(now: number): void {
  try {
    if (graphics === 'ready') update(now);
  } catch (error) {
    graphics = 'error';
    showInterruption('The ride stopped unexpectedly. Reload to start a fresh run.');
    console.error('High Stakes frame failed', error);
    return;
  }
  requestAnimationFrame(frame);
}

function resize(): void {
  view.W = innerWidth;
  view.H = innerHeight;
  const dpr = Math.min(2, devicePixelRatio || 1);
  canvas.width = Math.round(view.W * dpr);
  canvas.height = Math.round(view.H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  clearInput();
}
addEventListener('resize', resize);
resize();
requestAnimationFrame(frame);
