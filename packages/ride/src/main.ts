import { appBase, Demo, fetchGithubProjects, buildViews, sameRepos, type ProjectView } from '@viz/core';
import { Sound } from './audio.ts';
import { TUNING, type Controls } from './bike.ts';
import { Camera } from './camera.ts';
import { LINE } from './aline.ts';
import { PARK_LINE } from './parkline.ts';
import { ROLL, SHAPE } from './chunks.ts';
import { WALL } from './ground.ts';
import { buildCourse, DEMO_NOW, GRADE, gradeAt, lapWith, stretchOf, type Course } from './course.ts';
import { FEEL } from './feel.ts';
import { Fx } from './fx.ts';
import { draw, drawOverlay, type View } from './render.ts';
import type { Scene3D } from './render3d.ts';
import { CRASH_TEXT, Run } from './run.ts';
import { TRICK_LABEL } from './tricks.ts';
import { MOVE_LABEL, MOVES } from './moves.ts';
import { mountTune } from './tune.ts';
import { FixedStep, Keys } from './input.ts';
import { check, differences, Playback, Recorder, type Recording } from './replay.ts';
import { buildTrail, trailById, TRAILS, type Trail } from './park.ts';
import { keyPlan } from './keyplan.ts';
import { changed, TUNABLES } from './tunables.ts';


const params = new URLSearchParams(location.search);
// The link back to the dashboard, showing the same repos (the game is served under it at `ride/`).
(document.getElementById('home') as HTMLAnchorElement).href = appBase('web', import.meta.env.DEV, location) + sameRepos(params);
const BEST_KEY = 'trailhead.ride2.best';
const MUTE_KEY = 'trailhead.ride2.mute';
/** A finished run's card ignores key presses for this long so a mashed key does not skip it. */
const CARD_LOCK_MS = 350;
const canvas = document.querySelector<HTMLCanvasElement>('#c')!;
const ctx = canvas.getContext('2d')!;

/** A course and everything it was built from, so a recording can build it again: the repo views, the clock, the tunables changed. */
interface Built {
  course: Course;
  views: ProjectView[];
  now: number;
  tune: Recording['course']['tune'];
  why: string;
  /** Start point (m): the page's `?at=` unless the course came from a recording or `?repo=` names the stretch to start on. */
  at?: number;
  /** The bike park trail it is, if it is one. */
  trail?: string;
}

let pending: Built | null = null;
let status = '';
let run: Run | null = null;
let built: Built | null = null;
/** Builds the course again from the same repos: with `?tune`, R does this so grade changes take effect. */
let rebuild: (() => Built) | null = null;
let phase: View['phase'] = 'ready';
let best = Number(localStorage.getItem(BEST_KEY) ?? 0);
const keys = new Keys();
const clock = new FixedStep();
/** Records the run in play, tick by tick; the last run that moved is kept so P can still save it after a new run is set up. */
let recording: { recorder: Recorder; run: Run } | null = null;
let recorded: { recorder: Recorder; run: Run } | null = null;
/** Watching a recording instead of riding: the run and course are the playback's own. */
let playback: { p: Playback; name: string; told: boolean } | null = null;
let overAt = 0;
let seenLandings = 0;
let seenCrash = 0;
let seenImpact = 0;
let seenMoves = 0;
const camera = new Camera();
const sound = new Sound(localStorage.getItem(MUTE_KEY) === '1');
const toasts: View['toasts'] = [];
const view: View = { ctx, W: 0, H: 0, run: null as unknown as Run, best, status, toasts, phase, camX: 0, camY: 0, scale: 30, shakeX: 0, shakeY: 0, time: 0, fx: null as unknown as Fx, hud: true, ghost: null, roll: 0 };

const tunableName = new Map<object, string>(Object.entries(TUNABLES).map(([name, t]) => [t, name]));
if (params.has('tune')) {
  mountTune(
    { TUNING, FEEL, 'GRADE (fall line of a run; rebuild)': GRADE, 'SHAPE (step-ups, step-downs, rock rolls, walls, manual pads, forks; rebuild)': SHAPE, 'ROLL (rollers on steep runs; rebuild)': ROLL, 'LINE (every run: fall line, roll-in, lips, landings, berms, rollers; rebuild)': LINE, 'PARK_LINE (the bike park trails: jumps, landings, berms; rebuild)': PARK_LINE, 'WALL (stick)': WALL, 'MOVES (points)': MOVES },
    { 'rebuild course (R)': () => start(true) },
    // A slider moved mid-run changes the sim from the next tick: the recording logs it so a replay does the same.
    (section, key, value) => {
      if (!playback && phase === 'run') recording?.recorder.tune(tunableName.get(section) ?? '?', key, value);
    },
  );
}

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

/** A fresh run: camera, effects, event counters and its recorder start from it. */
function newRun(b: Built): Run {
  const at = b.at ?? Number(params.get('at') ?? 2);
  const r = new Run(b.course, TUNING, at);
  if (recording && recording.recorder.ticks > 0) recorded = recording;
  const course: Recording['course'] = { now: b.now, views: b.views, tune: b.tune };
  if (b.trail) course.trail = b.trail;
  recording = { run: r, recorder: new Recorder({ build: __BUILD__, rider: navigator.userAgent, source: b.why, course, at }) };
  clock.reset();
  keys.forget();
  watch(r);
  return r;
}

/** Point the camera, effects and event counters at `r`. */
function watch(r: Run): void {
  const c = r.course;
  camera.snap(r.bike, c.ground.line(r.bike.x), innerHeight, FEEL, gradeAt(c, r.bike.x));
  view.fx = new Fx(r.bike);
  seenLandings = seenCrash = seenMoves = 0;
  seenImpact = r.bike.impactSeq;
}

function apply(b: Built): void {
  if (phase === 'run' || playback) {
    pending = b;
    return;
  }
  built = b;
  status = b.why;
  run = newRun(b);
  phase = 'ready';
}

/** Build a course from repo views at one clock reading, noting what it was built from. */
function make(views: ProjectView[], now: number, why: string): Built {
  return { course: buildCourse(views, now), views, now, tune: changed(), why };
}

/**
 * A lap for the page's `?repo=` (the dashboard links each rider here): that repo plus the most recently touched others, starting at the
 * top of its stretch unless `?at=` says otherwise. Without `?repo=`, the usual lap of the most recently touched repos.
 */
function makeLap(views: ProjectView[], now: number, why: string): Built {
  const repo = params.get('repo');
  if (!repo) return make(views, now, why);
  const b = make(lapWith(views, repo), now, why);
  const s = stretchOf(b.course, repo);
  if (!s) return { ...b, why: `${why} · no repo called ${repo}` };
  return { ...b, why: `${why} · ${s.view.name}`, ...(params.has('at') ? {} : { at: s.x0 + 2 }) };
}

/** A bike park trail, built from its recipe (and the tunables changed now). */
function makeTrail(t: Trail): Built {
  return { course: buildTrail(t), views: [], now: DEMO_NOW, tune: changed(), why: `bike park · ${t.name} · ?trail=${t.id}`, trail: t.id };
}

/** Ride a park trail: what the number keys do on the start and end cards. Keeps the page's address in step so a reload rides it again. */
function pickTrail(t: Trail): void {
  rebuild = () => makeTrail(t);
  view.park = { trails: TRAILS, current: t.id };
  const url = new URL(location.href);
  url.searchParams.set('trail', t.id);
  history.replaceState(null, '', url);
  if (phase === 'over') phase = 'ready';
  apply(rebuild());
}

async function load(): Promise<void> {
  // The bike park, unless the page asks for repos (`?demo`, `?user=`, `?repo=`): `?trail=<id>` picks the trail, A-Line if none.
  if (!params.has('demo') && !params.has('user') && !params.has('repo')) {
    pickTrail(trailById(params.get('trail')) ?? trailById('a-line')!);
    const url = params.get('replay');
    if (url) await loadReplay(url);
    return;
  }
  const demo = () => {
    // The simulated repos on a fixed clock: the same demo course on every load.
    const views = new Demo(DEMO_NOW).snapshot(DEMO_NOW);
    rebuild = () => makeLap(views, DEMO_NOW, 'simulated repos');
    apply(rebuild());
  };
  if (params.has('demo')) demo();
  else {
    const user = params.get('user') ?? 'squarepegg';
    try {
      // One clock reading for the views and the course (and every rebuild), so the course is a function of what a recording stores.
      const now = Date.now();
      const views: ProjectView[] = buildViews(await fetchGithubProjects(user), now);
      rebuild = () => makeLap(views, now, `live · github.com/${user}`);
      apply(rebuild());
    } catch {
      demo();
      const repo = params.get('repo');
      if (!pending) status = `github unavailable, showing simulated repos${repo ? ` · ${repo} not loaded` : ''}`;
    }
  }
  const url = params.get('replay');
  if (url) await loadReplay(url);
}

async function loadReplay(url: string): Promise<void> {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    play(await res.json(), url.split('/').pop() ?? url);
  } catch (e) {
    status = `could not load the replay ${url}: ${e instanceof Error ? e.message : String(e)}`;
  }
}

/** The controls the next tick will see, without using up taps: for sound and effects between ticks. */
function nextControls(): Controls {
  return playback ? playback.p.next : keys.peek();
}

/** Save the run in play (or the last one that moved) as a JSON file: what P does. */
function save(): void {
  const live = recording && recording.recorder.ticks > 0 ? recording : recorded;
  if (!live) {
    toasts.push({ text: 'NOTHING TO SAVE YET', age: 0, color: '#b36b00' });
    return;
  }
  const rec = live.recorder.recording(live.run);
  const stamp = rec.recordedAt.replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(rec)], { type: 'application/json' }));
  a.download = `ride-${stamp}-${rec.expect!.score}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toasts.push({ text: `SAVED ${(rec.ticks / 120).toFixed(1)} s RECORDING`, age: 0, color: '#2a6a9a' });
}

/** Watch a recording: its course, its tunables, its controls. Esc goes back to riding. */
function play(json: unknown, name: string): void {
  // Put the rider's tunables back first: a new playback keeps what it finds as the values to restore when it closes.
  playback?.p.close();
  let p: Playback;
  try {
    p = new Playback(check(json));
  } catch (e) {
    stopPlayback();
    status = `${name}: ${e instanceof Error ? e.message : String(e)}`;
    return;
  }
  playback = { p, name, told: false };
  run = p.run;
  watch(run);
  clock.reset();
  phase = 'run';
  if (p.unknown.length) console.warn(`${name}: this build has no tunable ${p.unknown.join(', ')}; skipped`);
}

/** Stop watching and go back to the course you were riding. */
function stopPlayback(): void {
  if (!playback) return;
  playback.p.close();
  playback = null;
  if (pending) {
    built = pending;
    pending = null;
  }
  phase = 'ready';
  if (built) {
    status = built.why;
    run = newRun(built);
  }
}

/** Where a playback is, and once it ends, whether it came out as recorded. */
function playbackStatus(): string {
  const { p, name } = playback!;
  const head = `REPLAY ${name} · ${(p.tick / 120).toFixed(1)} / ${(p.rec.ticks / 120).toFixed(1)} s · R restart · Esc back to riding`;
  if (!p.done) return head;
  const diff = differences(p.outcome(), p.rec);
  if (!playback!.told) {
    playback!.told = true;
    if (diff.length) console.warn(`${name} did not replay as recorded:\n${diff.join('\n')}`);
  }
  return `${head} · ${!p.rec.expect ? 'ended' : diff.length ? `DIFFERS from the recording (${diff[0]})` : 'matches the recording bit for bit'}`;
}

function openFile(): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,application/json';
  input.onchange = () => {
    const f = input.files?.[0];
    if (f) void readRecording(f);
  };
  input.click();
}

async function readRecording(f: File): Promise<void> {
  try {
    play(JSON.parse(await f.text()), f.name);
  } catch (e) {
    status = `${f.name}: ${e instanceof Error ? e.message : String(e)}`;
  }
}

/** Start a run; `force` (the R key) also abandons one in progress. In a playback, R plays it again from the start. */
function start(force = false): void {
  if (playback) {
    if (force) play(playback.p.rec, playback.name);
    return;
  }
  if (phase === 'run' && !force) return;
  if (phase === 'over' && !force && performance.now() - overAt < CARD_LOCK_MS) return;
  if (pending) {
    built = pending;
    status = pending.why;
    pending = null;
  }
  if (!built) return;
  if (force && params.has('tune') && rebuild) {
    // A slider can set values no course can be built from (a line the reference rider cannot ride): keep the old course and say so.
    try {
      built = rebuild();
    } catch (e) {
      status = `rebuild failed, kept the last course: ${e instanceof Error ? e.message : String(e)}`;
      console.error(e);
    }
  }
  run = newRun(built);
  phase = 'run';
}

const GAME_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyR', 'KeyM', 'KeyV', 'Enter', 'KeyZ', 'KeyX', 'KeyC', 'KeyK']);
addEventListener('keydown', (e) => {
  // Keys on the slider panel and the link back to the dashboard (Tab, then Enter follows it) are theirs, not the game's.
  if ((e.target as Element).closest?.('#tune, #home')) return;
  // P saves a recording of the run, O opens one to watch, Esc stops watching.
  if (e.code === 'KeyP' && !e.repeat && !playback) return save();
  if (e.code === 'KeyO' && !e.repeat) return openFile();
  if (e.code === 'Escape') return stopPlayback();
  // In the park, a number picks a trail on the start or end card.
  const n = /^Digit([1-9])$/.exec(e.code);
  if (n && view.park && !playback && phase !== 'run') {
    const t = view.park.trails[Number(n[1]) - 1];
    if (t) {
      e.preventDefault();
      pickTrail(t);
    }
    return;
  }
  if (!GAME_KEYS.has(e.code)) return;
  e.preventDefault();
  if (!playback) keys.down(e.code);
  sound.unlock();
  if (e.code === 'KeyM') {
    sound.setMuted(!sound.muted);
    localStorage.setItem(MUTE_KEY, sound.muted ? '1' : '0');
  } else if (e.code === 'KeyV') use3d(!want3d);
  else if (e.code === 'KeyK') useInk(!(wantInk && want3d));
  else if (e.code === 'KeyR') start(true);
  else if (e.code === 'ArrowUp' || e.code === 'KeyW' || e.code === 'Space' || e.code === 'Enter') start();
});
addEventListener('keyup', (e) => keys.up(e.code));
addEventListener('blur', () => keys.clear());
// Drop a recording on the page to watch it.
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => {
  e.preventDefault();
  const f = e.dataTransfer?.files[0];
  if (f) void readRecording(f);
});

function resize(): void {
  const dpr = devicePixelRatio || 1;
  canvas.width = Math.round(innerWidth * dpr);
  canvas.height = Math.round(innerHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
addEventListener('resize', resize);
resize();

let last = performance.now();
function frame(now: number): void {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (run) {
    if (phase === 'run') {
      // Fixed-step sim: however the frames fall, each tick is one STEP with that tick's controls, recorded as it goes.
      const ticks = clock.ticks(dt);
      for (let i = 0; i < ticks && !run.over; i++) {
        if (playback) playback.p.step();
        else recording!.recorder.step(run, keys.take());
      }
      if (playback) status = playbackStatus();
      const b = run.bike;
      view.fx.update(dt, b, nextControls().brake);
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
        toasts.push(l.clean ? { text: `${l.tricks.map((t) => TRICK_LABEL[t]).join(' + ')}${l.tricks.length ? ' · ' : ''}${l.flips ? `${l.flips} FLIP${l.flips > 1 ? 'S' : ''} · ` : ''}CLEAN +${l.points}`, age: 0, color: '#2a7a3b' } : { text: l.cased ? 'CASED IT' : 'SKETCHY', age: 0, color: '#b36b00' });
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
        if (!playback && run.score > best) {
          best = run.score;
          localStorage.setItem(BEST_KEY, String(best));
        }
      }
    }
    const b = run.bike;
    sound.update(phase === 'run' ? { speed: b.speed, surface: b.surface, brake: nextControls().brake } : { speed: 0, surface: 'air', brake: false });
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
// Headless checks: the run, the 3D scene, the recording so far, and a way to watch a recording.
Object.assign(window, {
  __ride: {
    get run() { return run; },
    get scene3d() { return scene3d; },
    get playback() { return playback?.p ?? null; },
    recording: () => {
      const r = recording && recording.recorder.ticks > 0 ? recording : recorded;
      return r ? r.recorder.recording(r.run) : null;
    },
    play: (rec: unknown, name = 'recording') => play(rec, name),
    /** What the game is saying on screen right now (crashes, landings, saves), newest last. */
    get toasts() { return toasts.map((t) => t.text); },
    /** Ticks recorded in the run in play. */
    get ticks() { return recording?.recorder.ticks ?? 0; },
    /** Ride a recording's course from its start point, on the keyboard: the playtest presses the recording's keys. */
    ride: (json: unknown) => {
      const rec = check(json);
      const plan = keyPlan(rec);
      if ('reason' in plan) throw new Error(`cannot ride this recording from the keyboard: ${plan.reason}`);
      stopPlayback();
      pending = null;
      // A park trail's recording names its trail (`check` has made sure it is one); anything else rides the repos it was built from.
      const t = trailById(rec.course.trail);
      built = { ...(t ? makeTrail(t) : make(rec.course.views, rec.course.now, rec.source)), at: rec.run.at };
      rebuild = null;
      status = built.why;
      run = newRun(built);
      phase = 'ready';
    },
  },
});
void load();
requestAnimationFrame(frame);
