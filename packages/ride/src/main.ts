import { Demo, fetchGithubProjects, buildViews, type ProjectView } from '@viz/core';
import { buildCourse, type Course } from './hills.ts';
import { lerpCamera, overviewCamera, rideCamera, draw, type Camera, type Phase } from './render.ts';
import { STEP, Sim, TUNING } from './sim.ts';
import { fakeTerrain } from './terrain.ts';
import { mountTune } from './tune.ts';

const params = new URLSearchParams(location.search);
const BEST_KEY = 'trailhead.ride.best';

const canvas = document.querySelector<HTMLCanvasElement>('#c')!;
const ctx = canvas.getContext('2d')!;

let course: Course = { ground: fakeTerrain(), hills: [], bugs: [], features: [] };
let status = '';
let sim = new Sim(course.ground, TUNING, course.bugs);
let phase: Phase = 'ready';
let best = Number(localStorage.getItem(BEST_KEY) ?? 0);
let holding = false;
let hover: number | null = null;
let zoom = 1;
let rideCam: Camera | null = null;
let overOverview = false;
let overAt = 0;
let toast: { text: string; age: number } | null = null;
let seenLandings = 0;

if (params.has('tune')) mountTune(TUNING);

let pending: { course: Course; why: string } | null = null;

/** Data arriving mid-run waits for the run to end, so it never resets the rider under the player. */
function setCourse(c: Course, why: string): void {
  if (phase === 'run') {
    pending = { course: c, why };
    return;
  }
  course = c;
  status = why;
  sim = new Sim(course.ground, TUNING, course.bugs);
  phase = 'ready';
}

async function load(): Promise<void> {
  if (params.has('fake')) return setCourse({ ground: fakeTerrain(), hills: [], bugs: [], features: [] }, 'fake terrain (R0 toy)');
  const demo = () => setCourse(buildCourse(new Demo().snapshot()), 'simulated repos');
  if (params.has('demo')) return demo();
  const user = params.get('user') ?? 'squarepegg';
  try {
    const views: ProjectView[] = buildViews(await fetchGithubProjects(user), Date.now());
    setCourse(buildCourse(views), `live · github.com/${user}`);
  } catch {
    demo();
    if (!pending) status = 'github unavailable, showing simulated repos';
  }
}

function start(): void {
  if (phase === 'run') return;
  if (phase === 'over' && performance.now() - overAt < 500) return;
  if (pending) {
    course = pending.course;
    status = pending.why;
    pending = null;
  }
  sim = new Sim(course.ground, TUNING, course.bugs);
  seenLandings = 0;
  phase = 'run';
}

function press(down: boolean): void {
  holding = down;
  if (down) start();
}

addEventListener('pointerdown', (e) => { if (!(e.target as Element).closest('#tune')) press(true); });
addEventListener('pointerup', () => press(false));
addEventListener('pointercancel', () => press(false));
addEventListener('pointermove', (e) => { hover = e.clientX; });
addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (e.code === 'Space' || e.code === 'ArrowDown') { e.preventDefault(); press(true); }
  if (e.code === 'KeyO') overOverview = !overOverview;
});
addEventListener('keyup', (e) => { if (e.code === 'Space' || e.code === 'ArrowDown') press(false); });
addEventListener('blur', () => press(false));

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
  const W = innerWidth;
  const H = innerHeight;

  if (phase === 'run') {
    acc += dt;
    while (acc >= STEP && !sim.over) {
      sim.step(holding);
      acc -= STEP;
    }
    if (sim.landings !== seenLandings && sim.last) {
      seenLandings = sim.landings;
      const l = sim.last;
      toast = { text: l.clean ? (l.flips ? `CLEAN · ${l.flips} FLIP${l.flips > 1 ? 'S' : ''}` : 'CLEAN') : 'SKETCHY', age: 0 };
    }
    if (sim.over) {
      phase = 'over';
      overAt = performance.now();
      if (sim.score > best) {
        best = sim.score;
        localStorage.setItem(BEST_KEY, String(best));
      }
    }
  }
  if (toast) toast.age += dt;

  const wantOverview = phase !== 'run' || overOverview;
  zoom += ((wantOverview ? 1 : 0) - zoom) * Math.min(1, dt * 5);
  rideCam = rideCamera(sim, W, H, rideCam);
  const cam = lerpCamera(rideCam, overviewCamera(course, W, H), zoom);
  draw({ ctx, W, H, cam, zoom, course, sim, phase, holding, best, status, hover, toast });
  requestAnimationFrame(frame);
}

void load();
requestAnimationFrame(frame);
