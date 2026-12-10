import { Demo, fetchGithubProjects, buildViews, type ProjectView } from '@viz/core';
import { TUNING, type Controls } from './bike.ts';
import { buildCourse, type Course } from './course.ts';
import { frameCamera, draw, type View } from './render.ts';
import { Run } from './run.ts';
import { mountTune } from './tune.ts';

const params = new URLSearchParams(location.search);
const BEST_KEY = 'trailhead.ride2.best';
const canvas = document.querySelector<HTMLCanvasElement>('#c')!;
const ctx = canvas.getContext('2d')!;

let pending: { course: Course; why: string } | null = null;
let status = '';
let run: Run | null = null;
let course: Course | null = null;
let phase: View['phase'] = 'ready';
let best = Number(localStorage.getItem(BEST_KEY) ?? 0);
const keys = new Set<string>();
let overAt = 0;
let seenLandings = 0;
let seenCrash = 0;
const toasts: View['toasts'] = [];
const view: View = { ctx, W: 0, H: 0, run: null as unknown as Run, best, status, toasts, phase, camX: 0, camY: 0, scale: 30 };

if (params.has('tune')) mountTune(TUNING);

function apply(c: Course, why: string): void {
  if (phase === 'run') {
    pending = { course: c, why };
    return;
  }
  course = c;
  status = why;
  run = new Run(course, TUNING, Number(params.get('at') ?? 2));
  phase = 'ready';
}

async function load(): Promise<void> {
  const demo = () => apply(buildCourse(new Demo().snapshot()), 'simulated repos');
  if (params.has('demo')) return demo();
  const user = params.get('user') ?? 'squarepegg';
  try {
    const views: ProjectView[] = buildViews(await fetchGithubProjects(user), Date.now());
    apply(buildCourse(views), `live · github.com/${user}`);
  } catch {
    demo();
    if (!pending) status = 'github unavailable, showing simulated repos';
  }
}

function controls(): Controls {
  const left = keys.has('ArrowLeft') || keys.has('KeyA');
  const right = keys.has('ArrowRight') || keys.has('KeyD');
  return {
    pedal: keys.has('ArrowUp') || keys.has('KeyW'),
    hop: keys.has('Space'),
    brake: keys.has('ArrowDown') || keys.has('KeyS'),
    lean: left === right ? 0 : left ? -1 : 1,
  };
}

function start(): void {
  if (phase === 'run') return;
  if (phase === 'over' && performance.now() - overAt < 600) return;
  if (pending) {
    course = pending.course;
    status = pending.why;
    pending = null;
  }
  if (!course) return;
  run = new Run(course, TUNING, Number(params.get('at') ?? 2));
  seenLandings = seenCrash = 0;
  phase = 'run';
}

const GAME_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'KeyW', 'KeyA', 'KeyS', 'KeyD']);
addEventListener('keydown', (e) => {
  if ((e.target as Element).closest?.('#tune')) return;
  if (!GAME_KEYS.has(e.code)) return;
  e.preventDefault();
  keys.add(e.code);
  if (e.code === 'ArrowUp' || e.code === 'KeyW' || e.code === 'Space') start();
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
      if (b.landings !== seenLandings && b.last) {
        seenLandings = b.landings;
        const l = b.last;
        toasts.push(l.clean ? { text: `${l.flips ? `${l.flips} FLIP${l.flips > 1 ? 'S' : ''} · ` : ''}CLEAN +${l.points}`, age: 0, color: '#2a7a3b' } : { text: 'SKETCHY', age: 0, color: '#b36b00' });
      }
      if (run.crashSeq !== seenCrash) {
        seenCrash = run.crashSeq;
        toasts.push({ text: 'CRASH', age: 0, color: '#c33' });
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
    for (const t of toasts) t.age += dt;
    while (toasts.length && toasts[0]!.age > 1.6) toasts.shift();
    view.W = innerWidth;
    view.H = innerHeight;
    view.run = run;
    view.best = best;
    view.status = status;
    view.phase = phase;
    frameCamera(view, dt);
    draw(view);
  }
  requestAnimationFrame(frame);
}

void load();
requestAnimationFrame(frame);
