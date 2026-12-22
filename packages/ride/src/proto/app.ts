/** The steering prototype's page (`lines.html`): one berm and one rock section, ridden with `place` or `draw`. */
import './proto.css';
import { mountGameMode } from '../game-mode.ts';
import { Sim, type Input, type Mode, type PathPoint } from './sim.ts';
import { View } from './view.ts';
import { JUMP, LAST_BANK, LENGTH } from './world.ts';

declare global {
  interface Window {
    /** For browser tests. */
    __proto: { readonly sim: Sim; readonly view: View };
  }
}

const STEP = 1 / 120;
/** Metres of target per pixel of drag. */
const DRAG = .025;
/** Metres a second a held arrow key moves the target. */
const KEY_DRAG = 4;
const MODE_KEY = 'ride-lines-mode';
const JUMP_HINT = 'Jump ahead · no tap needed. In the air, swipe sideways or down.';
const AIR_HINT = 'Swipe sideways: Whip · Swipe down: Tabletop';
const HINT: Record<Mode, string> = {
  place: 'Drag to put the bike where you want it. Hold Pop, release to hop, or to pump in the berm.',
  draw: 'Swipe a line ahead. Tap to pop before a step, or in the berm to pump. Scoring refills focus.',
};

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('c');
const pads = $('pads'), popButton = $('pop'), brakeButton = $('brake');
const speed = $('speed'), risk = $('risk'), banked = $('banked');
const rail = $('rail'), railFill = rail.querySelector('i')!;
const focusMeter = $('focus'), focusFill = focusMeter.querySelector('i')!;
const toast = $('toast'), finish = $('finish'), hint = $('hint');
const modeButtons = document.querySelectorAll<HTMLButtonElement>('#modes button');

const stakes = new URLSearchParams(location.search).get('ride') === 'stakes';
const view = new View(canvas, stakes);
let mode: Mode = stakes || localStorage.getItem(MODE_KEY) === 'draw' ? 'draw' : 'place';
let sim = new Sim(mode, stakes);
if (stakes) {
  document.body.classList.add('stakes');
  document.title = 'High Stakes · Trailhead';
  $('modes').hidden = true;
  $('ride-name').hidden = false;
  $('back').textContent = '‹ Trail board';
  $('retry').textContent = 'Restart run';
}
window.__proto = { get sim() { return sim; }, view };

/** The one finger on the trail: where it last was (`place`) and the line it has swiped (`draw`). */
let finger: { id: number; x: number; y: number; moved: boolean; points: PathPoint[]; airborne: boolean } | null = null;
/** Pixels a thumb may wobble and still be a tap. */
const TAP_SLOP = 12;
const FLICK_DISTANCE = 26;
const FLICK_DOMINANCE = 1.35;
/** Who is holding each button: pointer ids, or the keyboard. */
const popping = new Set<number | 'key'>(), braking = new Set<number | 'key'>();
const arrows = new Set<string>();
/** A Pop pressed and released between two frames still has to reach one step. */
let tapped = false;
let acc = 0;
let said = 0;
let toastTimer = 0;

function restart(): void {
  sim = new Sim(mode, stakes);
  acc = said = 0;
  finger = null;
  tapped = false;
  clearTimeout(toastTimer);
  toast.hidden = finish.hidden = true;
  hint.textContent = HINT[mode];
  for (const b of modeButtons) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
  // In `draw`, a tap on the trail replaces the button.
  popButton.hidden = mode === 'draw';
}

for (const b of modeButtons) {
  b.addEventListener('click', () => {
    if (b.dataset.mode === mode) return;
    mode = b.dataset.mode as Mode;
    localStorage.setItem(MODE_KEY, mode);
    restart();
  });
}
$('retry').addEventListener('click', restart);
$('again').addEventListener('click', restart);

canvas.addEventListener('pointerdown', e => {
  if (finger || sim.finished || sim.down > 0) return;
  // A thumb that misses a button must not move the bike.
  if (mode === 'place' && e.clientX >= pads.getBoundingClientRect().left) return;
  canvas.setPointerCapture(e.pointerId);
  finger = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false, points: [], airborne: sim.trickWindow };
  const p = mode === 'draw' && !finger.airborne ? view.pick(e.clientX, e.clientY) : null;
  if (p) finger.points.push(p);
});
canvas.addEventListener('pointermove', e => {
  if (e.pointerId !== finger?.id || finger.airborne) return;
  if (mode === 'place') {
    sim.drag((e.clientX - finger.x) * DRAG);
    finger.x = e.clientX;
    return;
  }
  finger.moved ||= Math.hypot(e.clientX - finger.x, e.clientY - finger.y) > TAP_SLOP;
  const p = view.pick(e.clientX, e.clientY);
  if (p) finger.points.push(p);
  if (finger.moved) sim.draw(finger.points);
});
canvas.addEventListener('pointerup', e => {
  if (e.pointerId !== finger?.id || mode !== 'draw') return;
  const dx = e.clientX - finger.x, dy = e.clientY - finger.y;
  if (finger.airborne) {
    if (Math.abs(dx) >= FLICK_DISTANCE && Math.abs(dx) > Math.abs(dy) * FLICK_DOMINANCE) {
      sim.flick(dx < 0 ? 'whip-left' : 'whip-right');
    } else if (dy >= FLICK_DISTANCE && dy > Math.abs(dx) * FLICK_DOMINANCE) {
      sim.flick('tabletop');
    }
    return;
  }
  if (finger.moved || Math.hypot(dx, dy) > TAP_SLOP) return;
  const p = view.pick(e.clientX, e.clientY);
  if (p) sim.tapPop(p);
});

const RELEASES = ['pointerup', 'pointercancel', 'lostpointercapture'] as const;
for (const type of RELEASES) {
  canvas.addEventListener(type, e => {
    if (e.pointerId === finger?.id) finger = null;
  });
}

for (const [button, held] of [[popButton, popping], [brakeButton, braking]] as const) {
  button.addEventListener('pointerdown', e => {
    button.setPointerCapture(e.pointerId);
    held.add(e.pointerId);
    if (held === popping) tapped = true;
  });
  for (const type of RELEASES) button.addEventListener(type, e => held.delete(e.pointerId));
}

addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') arrows.add(e.code);
  else if (e.code === 'KeyS') braking.add('key');
  // On the finish panel, Space presses the focused button as usual.
  else if (e.code === 'Space' && !sim.finished) {
    if (!e.repeat) {
      popping.add('key');
      tapped = true;
    }
  } else return;
  e.preventDefault();
});
addEventListener('keyup', e => {
  arrows.delete(e.code);
  if (e.code === 'KeyS') braking.delete('key');
  if (e.code === 'Space' && popping.delete('key')) e.preventDefault();
});
addEventListener('blur', () => {
  finger = null;
  popping.clear();
  braking.clear();
  arrows.clear();
  tapped = false;
});
addEventListener('contextmenu', e => e.preventDefault());
mountGameMode(() => true);

interface Result { score: number; time: number }

function showFinish(): void {
  finger = null;
  const key = stakes ? 'ride-high-stakes-best-v1' : `ride-lines-best-${mode}-${LENGTH}`;
  const old = JSON.parse(localStorage.getItem(key) ?? 'null') as Result | null;
  const now: Result = { score: sim.banked, time: sim.time };
  const better = !old || now.score > old.score || (now.score === old.score && now.time < old.time);
  const best = better ? now : old;
  if (better) localStorage.setItem(key, JSON.stringify(now));
  $('score').textContent = String(now.score);
  $('time').textContent = `${now.time.toFixed(1)} s`;
  $('crashes').textContent = String(sim.crashes);
  $('best-label').textContent = stakes ? (better ? 'New best' : 'Best') : `${better ? 'New best' : 'Best'} (${mode})`;
  $('best').textContent = `${best.score} · ${best.time.toFixed(1)} s`;
  if (stakes) {
    const cleanKey = `${key}-clean`;
    const previous = JSON.parse(localStorage.getItem(cleanKey) ?? 'null') as Result | null;
    const clean = !sim.crashes && (!previous || now.score > previous.score || (now.score === previous.score && now.time < previous.time));
    if (clean) localStorage.setItem(cleanKey, JSON.stringify(now));
    const record = clean ? now : previous;
    $('finish-title').textContent = sim.crashes ? 'Finished' : 'Clean finish';
    $('clean-label').hidden = $('clean-best').hidden = false;
    $('clean-best').textContent = record ? `${record.score} · ${record.time.toFixed(1)} s` : '—';
  }
  finish.hidden = false;
}

/** Writes only on change, so a still number costs no layout. */
function text(el: HTMLElement, value: number): void {
  const s = String(Math.round(value));
  if (el.textContent !== s) el.textContent = s;
}

/** Writes only when the rounded percentage changes, like `text`. */
function showFocus(): void {
  const hidden = mode !== 'draw';
  if (focusMeter.hidden !== hidden) focusMeter.hidden = hidden;
  if (hidden) return;
  // Not part of the percentage check: the last sliver of charge already rounds to 0.
  focusMeter.classList.toggle('empty', sim.focus <= 0);
  const percent = String(Math.round(sim.focus * 100));
  if (focusMeter.getAttribute('aria-valuenow') === percent) return;
  focusMeter.setAttribute('aria-valuenow', percent);
  focusFill.style.transform = `scaleX(${sim.focus})`;
}

function hud(): void {
  text(speed, sim.v * 3.6);
  text(risk, sim.risk);
  text(banked, sim.banked);
  rail.hidden = sim.rail <= 0;
  if (!rail.hidden) railFill.style.transform = `scaleX(${sim.rail})`;
  showFocus();
  const cue = sim.trickWindow ? AIR_HINT : stakes
    ? sim.s >= LAST_BANK - 13 && sim.s < JUMP.lip
      ? 'Left: bank and roll · Right: skip the bank and clear the gap for +300. Carry speed.'
      : 'Draw your line · Tap to pump or pop · Gold arches bank points'
    : mode === 'draw' && sim.s >= JUMP.approach - 12 && sim.s < JUMP.lip ? JUMP_HINT : HINT[mode];
  if (hint.textContent !== cue) hint.textContent = cue;
  popButton.classList.toggle('held', popping.size > 0);
  brakeButton.classList.toggle('held', braking.size > 0);
  if (sim.seq !== said) {
    said = sim.seq;
    toast.textContent = sim.message;
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => { toast.hidden = true; }, 1600);
  }
  if (sim.finished && finish.hidden) showFinish();
}

const input: Input = { brake: false, load: false };
let last = performance.now();

function frame(now: number): void {
  const real = Math.max(0, Math.min(.1, (now - last) / 1000));
  last = now;
  const dt = mode === 'draw' && finger && !finger.airborne ? sim.slow(real) : real;
  if (mode === 'place') {
    const way = Number(arrows.has('ArrowRight')) - Number(arrows.has('ArrowLeft'));
    if (way) sim.drag(way * KEY_DRAG * real);
  }
  for (acc += dt; acc >= STEP; acc -= STEP) {
    input.brake = braking.size > 0;
    input.load = popping.size > 0 || tapped;
    sim.step(STEP, input);
    if (sim.down > 0) finger = null;
    tapped = false;
  }
  view.render(sim, dt);
  hud();
  requestAnimationFrame(frame);
}

const resize = () => view.resize(innerWidth, innerHeight, devicePixelRatio);
addEventListener('resize', resize);
resize();
restart();
requestAnimationFrame(frame);
