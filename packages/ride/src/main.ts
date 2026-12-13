import { Demo, fetchGithubProjects, buildViews, type ProjectView } from '@viz/core';
import { Sound } from './audio.ts';
import { TUNING, type Controls } from './bike.ts';
import { Camera } from './camera.ts';
import { LINE } from './aline.ts';
import { ROLL, SHAPE } from './chunks.ts';
import { WALL } from './ground.ts';
import { buildCourse, GRADE, gradeAt, SECTION_GRADE, type Course } from './course.ts';
import { FEEL } from './feel.ts';
import { Fx } from './fx.ts';
import { draw, drawOverlay, type View } from './render.ts';
import type { Scene3D } from './render3d.ts';
import { Run } from './run.ts';
import { TRICK_LABEL, tricksFromKeys } from './tricks.ts';
import { MOVE_LABEL, MOVES } from './moves.ts';
import { mountTune } from './tune.ts';

const params = new URLSearchParams(location.search);
const BEST_KEY = 'trailhead.ride2.best';
const MUTE_KEY = 'trailhead.ride2.mute';
const CRASH_TEXT = { head: 'WIPEOUT', landing: 'CASED IT', trick: 'BOTCHED A TRICK',
  loopout: 'LOOPED OUT', fell: 'SHORT: INTO THE GAP', stalled: 'STALLED' } as const;
/** A finished run's card ignores key presses for this long so a mashed key does not skip it. */
const CARD_LOCK_MS = 350;
const canvas = document.querySelector<HTMLCanvasElement>('#c')!;
const ctx = canvas.getContext('2d')!;

let pending: { course: Course; why: string } | null = null;
let status = '';
let run: Run | null = null;
let course: Course | null = null;
/** Builds the course again from the same repos: with `?tune`, R does this so grade changes take effect. */
let rebuild: (() => Course) | null = null;
let phase: View['phase'] = 'ready';
let best = Number(localStorage.getItem(BEST_KEY) ?? 0);
const keys = new Set<string>();
/** Keys pressed since the last sim tick, so a tap shorter than one tick still counts. */
const latched = new Set<string>();
let overAt = 0;
let seenLandings = 0;
let seenCrash = 0;
let seenImpact = 0;
let seenMoves = 0;
const camera = new Camera();
const sound = new Sound(localStorage.getItem(MUTE_KEY) === '1');
const toasts: View['toasts'] = [];
const view: View = { ctx, W: 0, H: 0, run: null as unknown as Run, best, status, toasts, phase, camX: 0, camY: 0, scale: 30, shakeX: 0, shakeY: 0, time: 0, fx: null as unknown as Fx, hud: true, ghost: null, roll: 0 };

if (params.has('tune')) mountTune({ TUNING, FEEL, 'GRADE (run)': GRADE, 'SECTION_GRADE (offset on the run)': SECTION_GRADE, 'SHAPE (step-ups, step-downs, rock rolls, walls, manual pads, forks; rebuild)': SHAPE, 'ROLL (rollers on steep runs; rebuild)': ROLL, 'LINE (A-Line runs: roll-in, lips, landings; rebuild)': LINE, 'WALL (stick)': WALL, 'MOVES (points)': MOVES }, { 'rebuild course (R)': () => start(true) });

/** The same run in the 2.5D renderer: `?view=3d`, or V in the game. three.js loads on first use so the 2D page stays light. */
let want3d = false;
let scene3d: Scene3D | null = null;
let loading3d = false;
function use3d(on: boolean): void {
  want3d = on;
  if (scene3d) scene3d.canvas.style.display = on ? '' : 'none';
  if (!on || scene3d || loading3d) return;
  loading3d = true;
  void import('./render3d.ts').then((m) => {
    scene3d = new m.Scene3D(document.body);
    loading3d = false;
    if (wantInk) scene3d.setInk(true);
  });
}
if (params.get('view') === '3d') use3d(true);

/** The hand-drawn ink look of the 2.5D view: `?look=ink`, or K in the game (which also switches to the 2.5D view). */
let wantInk = params.get('look') === 'ink';
function useInk(on: boolean): void {
  wantInk = on;
  if (on) use3d(true);
  scene3d?.setInk(on);
}
if (wantInk) useInk(true);

/** A fresh run: camera, effects and event counters start from it. */
function newRun(c: Course): Run {
  const r = new Run(c, TUNING, Number(params.get('at') ?? 2));
  camera.snap(r.bike, c.ground.line(r.bike.x), innerHeight, FEEL, gradeAt(c, r.bike.x));
  view.fx = new Fx(r.bike);
  seenLandings = seenCrash = seenMoves = 0;
  seenImpact = r.bike.impactSeq;
  return r;
}

function apply(c: Course, why: string): void {
  if (phase === 'run') {
    pending = { course: c, why };
    return;
  }
  course = c;
  status = why;
  run = newRun(course);
  phase = 'ready';
}

async function load(): Promise<void> {
  const demo = () => {
    const views = new Demo().snapshot();
    rebuild = () => buildCourse(views);
    apply(rebuild(), 'simulated repos');
  };
  if (params.has('demo')) return demo();
  const user = params.get('user') ?? 'squarepegg';
  try {
    const views: ProjectView[] = buildViews(await fetchGithubProjects(user), Date.now());
    const built = buildCourse(views);
    rebuild = () => buildCourse(views);
    apply(built, `live · github.com/${user}`);
  } catch {
    demo();
    if (!pending) status = 'github unavailable, showing simulated repos';
  }
}

function controls(): Controls {
  const result = controlsNow();
  latched.clear();
  return result;
}

function controlsNow(): Controls {
  const left = keys.has('ArrowLeft') || keys.has('KeyA');
  const right = keys.has('ArrowRight') || keys.has('KeyD');
  return {
    // Pedalling is automatic: it was tiring busywork that competed with pumping.
    pedal: true,
    pump: keys.has('Space'),
    brake: keys.has('ArrowDown') || keys.has('KeyS'),
    lean: left === right ? 0 : left ? -1 : 1,
    stroke: 0,
    tricks: tricksFromKeys(new Set([...keys, ...latched])),
  };
}

/** Start a run; `force` (the R key) also abandons one in progress. */
function start(force = false): void {
  if (phase === 'run' && !force) return;
  if (phase === 'over' && !force && performance.now() - overAt < CARD_LOCK_MS) return;
  if (pending) {
    course = pending.course;
    status = pending.why;
    pending = null;
  }
  if (!course) return;
  if (force && params.has('tune') && rebuild) {
    // A slider can set values no course can be built from (a line the reference rider cannot ride): keep the old course and say so.
    try {
      course = rebuild();
    } catch (e) {
      status = `rebuild failed, kept the last course: ${e instanceof Error ? e.message : String(e)}`;
      console.error(e);
    }
  }
  run = newRun(course);
  phase = 'run';
}

const GAME_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyR', 'KeyM', 'KeyV', 'Enter', 'KeyZ', 'KeyX', 'KeyC', 'KeyK']);
addEventListener('keydown', (e) => {
  if ((e.target as Element).closest?.('#tune')) return;
  if (!GAME_KEYS.has(e.code)) return;
  e.preventDefault();
  keys.add(e.code);
  latched.add(e.code);
  sound.unlock();
  if (e.code === 'KeyM') {
    sound.setMuted(!sound.muted);
    localStorage.setItem(MUTE_KEY, sound.muted ? '1' : '0');
  } else if (e.code === 'KeyV') use3d(!want3d);
  else if (e.code === 'KeyK') useInk(!(wantInk && want3d));
  else if (e.code === 'KeyR') start(true);
  else if (e.code === 'ArrowUp' || e.code === 'KeyW' || e.code === 'Space' || e.code === 'Enter') start();
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

function resize(): void {
  const dpr = devicePixelRatio || 1;
  canvas.width = Math.round(innerWidth * dpr);
  canvas.height = Math.round(innerHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
addEventListener('resize', resize);
resize();

let last = performance.now();
let acc = 0;
function frame(now: number): void {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (run) {
    if (phase === 'run') {
      acc += dt;
      while (acc >= 1 / 120 && !run.over) {
        run.step(controls());
        acc -= 1 / 120;
      }
      const b = run.bike;
      view.fx.update(dt, b, controls().brake);
      if (b.impactSeq !== seenImpact) {
        seenImpact = b.impactSeq;
        if (b.impact >= FEEL.landMin) {
          sound.thud(b.impact, b.surface);
          camera.kick(b.impact * FEEL.shakeLanding);
        }
      }
      if (b.landings !== seenLandings && b.last) {
        seenLandings = b.landings;
        const l = b.last;
        if (l.clean) sound.chime(b.combo);
        toasts.push(l.clean ? { text: `${l.tricks.map((t) => TRICK_LABEL[t]).join(' + ')}${l.tricks.length ? ' · ' : ''}${l.flips ? `${l.flips} FLIP${l.flips > 1 ? 'S' : ''} · ` : ''}CLEAN +${l.points}`, age: 0, color: '#2a7a3b' } : { text: 'SKETCHY', age: 0, color: '#b36b00' });
      }
      if (run.moves.seq !== seenMoves && run.moves.last) {
        seenMoves = run.moves.seq;
        toasts.push({ text: `${MOVE_LABEL[run.moves.last]} +${MOVES[run.moves.last]}`, age: 0, color: '#2a6a9a' });
      }
      if (run.crashSeq !== seenCrash) {
        seenCrash = run.crashSeq;
        toasts.push({ text: `${CRASH_TEXT[run.lastCrash ?? 'head']} · ${run.lives} ${run.lives === 1 ? 'life' : 'lives'} left`, age: 0, color: '#c33' });
        sound.crash();
        camera.kick(FEEL.shakeCrash);
      }
      if (run.over) {
        phase = 'over';
        overAt = performance.now();
        if (run.score > best) {
          best = run.score;
          localStorage.setItem(BEST_KEY, String(best));
        }
      }
    }
    const b = run.bike;
    sound.update(phase === 'run' ? { speed: b.speed, surface: b.surface, brake: controls().brake } : { speed: 0, surface: 'air', brake: false });
    camera.follow(dt, b, run.course.ground.line(b.x), innerHeight, FEEL, gradeAt(run.course, b.x));
    const shake = camera.shake(b.speed);
    view.shakeX = shake.x;
    view.shakeY = shake.y;
    view.time += dt;
    view.camX = camera.x;
    view.camY = camera.y;
    view.scale = camera.scale;
    view.roll = camera.roll;
    for (const t of toasts) t.age += dt;
    while (toasts.length && toasts[0]!.age > 1.6) toasts.shift();
    view.W = innerWidth;
    view.H = innerHeight;
    view.run = run;
    view.best = best;
    view.status = status;
    view.phase = phase;
    if (want3d && scene3d) {
      if (scene3d.course !== run.course) scene3d.load(run.course);
      scene3d.render(view);
      drawOverlay(view);
      scene3d.drawLabels(ctx);
    } else draw(view);
  }
  requestAnimationFrame(frame);
}

// Read-only handle for headless checks.
Object.assign(window, { __ride: { get run() { return run; }, get scene3d() { return scene3d; } } });
void load();
requestAnimationFrame(frame);
