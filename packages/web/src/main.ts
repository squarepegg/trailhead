import * as THREE from 'three';
import { buildViews, Demo, fetchGithubProjects, type ProjectInput, type ProjectView, type Stage as StageName } from '@viz/core';
import { connectLive } from './live.ts';
import { loadAssets } from './assets.ts';
import { ago, JUMP_RUN_SPEED, Rider, type PlayControl } from './rider.ts';
import { RideCam } from './ride-cam.ts';
import { createStage } from './stage.ts';
import { World } from './world.ts';
import { Ambience } from './audio.ts';
import { atPub } from './terrain.ts';
import { Run, trickFor, type RunSummary } from './play.ts';

/** The GitHub Pages build has no database; it shows a GitHub user's public repos instead. */
const HOSTED = import.meta.env.VITE_DEMO === '1';

const params = new URLSearchParams(location.search);
const followName = params.get('follow');
const rideParam = params.get('ride');
const playParam = params.get('play');
const app = document.getElementById('app')!;
const hud = document.getElementById('hud')!;

const world = new World();
const stage = createStage(app, world, params);
const assets = await loadAssets(stage.renderer);
world.dress(assets.scenery);

// --- dust ---------------------------------------------------------------
const DUST = 320;
const dustPos = new Float32Array(DUST * 3).fill(-1000);
const dustColor = new Float32Array(DUST * 4);
const dustAge = new Float32Array(DUST).fill(Infinity);
const dustDrift = new Float32Array(DUST * 2);
const dustGeo = new THREE.BufferGeometry();
dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
dustGeo.setAttribute('color', new THREE.BufferAttribute(dustColor, 4));
const puffTexture = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
})();
const dust = new THREE.Points(
  dustGeo,
  new THREE.PointsMaterial({ map: puffTexture, size: 0.9, vertexColors: true, transparent: true, depthWrite: false }),
);
dust.frustumCulled = false;
world.scene.add(dust);
let dustNext = 0;
/** One puff of dirt at `at`; `spread` scatters where it starts and `kick` how fast it flies sideways. */
function puff(at: THREE.Vector3, spread = 0.3, kick = 0): void {
  const i = dustNext++ % DUST;
  dustPos.set([at.x + (Math.random() - 0.5) * spread, at.y, at.z + (Math.random() - 0.5) * spread], i * 3);
  const a = Math.random() * Math.PI * 2;
  dustDrift.set([Math.cos(a) * kick, Math.sin(a) * kick], i * 2);
  dustAge[i] = 0;
}
function stepDust(dt: number): void {
  for (let i = 0; i < DUST; i++) {
    const age = (dustAge[i] = dustAge[i]! + dt);
    const life = age / 0.9;
    if (life >= 1) {
      dustColor[i * 4 + 3] = 0;
      continue;
    }
    dustPos[i * 3 + 1]! += dt * 0.7;
    dustPos[i * 3]! += dustDrift[i * 2]! * dt * (1 - life);
    dustPos[i * 3 + 2]! += dustDrift[i * 2 + 1]! * dt * (1 - life);
    dustColor.set([0.78, 0.68, 0.52, 0.55 * (1 - life)], i * 4);
  }
  dustGeo.attributes.position!.needsUpdate = true;
  dustGeo.attributes.color!.needsUpdate = true;
}

// --- riders -------------------------------------------------------------
const riders = new Map<string, Rider>();

function apply(views: ProjectView[]): void {
  const seen = new Set<string>();
  const added = new Set<Rider>();
  for (const v of views) {
    seen.add(v.path);
    const existing = riders.get(v.path);
    if (existing) existing.setView(v);
    else {
      // ?follow=name&start=0.5 starts just that rider mid-loop (for inspecting tricks).
      const start = params.get('start');
      const r = new Rider(v, assets, world, start !== null && (v.name === followName || v.name === rideParam) ? Number(start) : v.progress);
      riders.set(v.path, r);
      added.add(r);
      world.scene.add(r.root);
    }
  }
  for (const [path, r] of riders) {
    if (!seen.has(path)) {
      if (r === riding) stopRide();
      r.detach(world);
      world.scene.remove(r.root);
      r.element.remove();
      riders.delete(path);
    }
  }
  if (added.size > 0) spreadStart(added);
  renderHud();
}

/** Riders that start the page together on one route would sit on top of each other: keep the new ones clear of the summit stop and a bike's length from the rider ahead. */
function spreadStart(added: ReadonlySet<Rider>): void {
  const byRoute = new Map<string, Rider[]>();
  for (const r of riders.values()) {
    if (!r.riding || r.leg === 'lift') continue;
    const list = byRoute.get(r.route.name);
    if (list) list.push(r);
    else byRoute.set(r.route.name, [r]);
  }
  for (const list of byRoute.values()) {
    list.sort((a, b) => b.distance - a.distance);
    for (const [i, r] of list.entries()) {
      if (!added.has(r)) continue;
      if (!r.route.up && r.distance < 10) r.shift(10 - r.distance);
      const ahead = list[i - 1];
      if (ahead && ahead.distance - r.distance < 5) r.shift(ahead.distance - r.distance - 5);
    }
  }
}

let status = 'connecting…';
const STAGES = [['summit', 'at the summit'], ['climb', 'climbing'], ['descent', 'descending'], ['pub', 'at the pub']] as const;
function renderHud(): void {
  const counts: Record<StageName, number> = { climb: 0, summit: 0, descent: 0, pub: 0 };
  for (const r of riders.values()) counts[r.view.stage]++;
  hud.innerHTML = `<header><h1>TRAILHEAD</h1><span class="status">${status}</span></header>
    <ul>${STAGES.map(([key, label]) => `<li class="s-${key}"><i></i>${label}<b>${counts[key]}</b></li>`).join('')}</ul>
    <button type="button" data-play title="Ride a repo down the jump line (P)">▶ play a run (P)</button>
    <button type="button" title="Sound on or off (M)">${ambience.on ? '🔊 sound on' : '🔇 sound off'}</button>`;
}

// --- sound --------------------------------------------------------------
const ambience = new Ambience();
// Points along the two lifts, for how close the camera is to a cable.
const liftPoints = [world.routes.gondola, world.routes.express].flatMap((r) => Array.from({ length: Math.ceil(r.length / 15) + 1 }, (_, i) => r.at(Math.min(r.length, i * 15)).pos));
const pubAt = atPub(34, 9);
// Browsers start audio only after a click or key press.
for (const type of ['pointerdown', 'keydown'] as const) addEventListener(type, () => ambience.start(), { once: true });
hud.addEventListener('click', (e) => {
  const button = (e.target as Element).closest('button');
  if (!button) return;
  if (button.dataset.play !== undefined) {
    const who = rideOrder()[0];
    if (who) startPlay(who);
    return;
  }
  ambience.toggle();
  renderHud();
});

// --- ride cam -----------------------------------------------------------
// ?ride[=repo] (or R) puts the camera on a rider: helmet cam down the descent, chase cam elsewhere,
// a wide shot from beside the kicker for tricks. ←/→ switch rider, V locks the shot, Esc exits.
const rideCam = new RideCam();
const SHOT_LABEL = { chase: 'chase cam', pov: 'helmet cam', kicker: 'trick cam', orbit: 'parked' } as const;
const rideBar = document.createElement('div');
const rideName = document.createElement('b');
const rideShot = document.createElement('span');
const rideHint = document.createElement('small');
const recButton = document.createElement('button');
rideBar.id = 'ride';
rideBar.hidden = true;
rideHint.textContent = '← → rider · V shot · Esc exit';
recButton.textContent = '● rec';
recButton.hidden = typeof MediaRecorder === 'undefined';
rideBar.append(rideName, rideShot, rideHint, recButton);
document.body.append(rideBar);

let riding: Rider | null = null;
let rideStarted = false;
let playStarted = false;
let recorder: MediaRecorder | null = null;
let shownShot = '';
const lockParam = params.get('shot');
if (lockParam === 'chase' || lockParam === 'pov') rideCam.lock = lockParam;

/** Newest-touched first: the order the arrow keys walk. */
const rideOrder = (): Rider[] => [...riders.values()].sort((a, b) => b.view.lastTouched - a.view.lastTouched);

function startRide(r: Rider): void {
  riding = r;
  rideCam.cut();
  document.body.classList.add('riding');
  rideName.textContent = `RIDING ${r.view.name}`;
  rideBar.hidden = false;
  shownShot = '';
}

function stopRide(): void {
  endPlay();
  stopRecording();
  riding = null;
  for (const r of riders.values()) r.root.visible = true;
  document.body.classList.remove('riding');
  rideBar.hidden = true;
  stage.release();
}

function startRecording(): void {
  const name = riding?.view.name ?? 'ride';
  const type = ['video/webm;codecs=vp9', 'video/webm', 'video/mp4'].find((t) => MediaRecorder.isTypeSupported(t));
  const chunks: Blob[] = [];
  const rec = new MediaRecorder(stage.renderer.domElement.captureStream(60), type ? { mimeType: type, videoBitsPerSecond: 12_000_000 } : undefined);
  rec.ondataavailable = (e) => chunks.push(e.data);
  rec.onstop = () => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob(chunks, { type: rec.mimeType }));
    link.download = `trailhead-${name}.${rec.mimeType.includes('mp4') ? 'mp4' : 'webm'}`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  };
  rec.start();
  recorder = rec;
  recButton.textContent = '■ stop';
}

function stopRecording(): void {
  recorder?.stop();
  recorder = null;
  recButton.textContent = '● rec';
}

recButton.addEventListener('click', () => (recorder ? stopRecording() : startRecording()));
addEventListener('keyup', (e) => held.delete(e.code));
addEventListener('blur', () => held.clear());
addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === 'm' || e.key === 'M') {
    ambience.toggle();
    renderHud();
    return;
  }
  if (play) {
    playKey(e, play);
    return;
  }
  const order = rideOrder();
  if (e.key === 'p' || e.key === 'P') {
    const who = riding ?? order[0];
    if (who) startPlay(who);
  } else if (e.key === 'r' || e.key === 'R') {
    if (riding) stopRide();
    else if (order[0]) startRide(order[0]);
  } else if (!riding) {
    return;
  } else if (e.key === 'Escape') {
    stopRide();
  } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
    e.preventDefault();
    const step = e.key === 'ArrowRight' ? 1 : -1;
    startRide(order[(order.indexOf(riding) + step + order.length) % order.length]!);
  } else if (e.key === 'v' || e.key === 'V') {
    rideCam.lock = rideCam.lock === null ? 'pov' : rideCam.lock === 'pov' ? 'chase' : null;
    shownShot = '';
  }
});

// --- play ----------------------------------------------------------------
// P puts you on a repo's rider at the gate of the jump line. A/D steer, W boost, S brake, Space pops off the lip,
// the arrow keys held at the pop pick the trick. The repo's data decides the rider and bike; the score is yours.
interface Play {
  rider: Rider;
  run: Run;
  control: PlayControl;
  summary: RunSummary | null;
  best: number;
}
let play: Play | null = null;
const held = new Set<string>();
const playEl = document.createElement('div');
playEl.id = 'play';
playEl.hidden = true;
const playTop = document.createElement('div');
const playCall = document.createElement('div');
const playCard = document.createElement('div');
playTop.className = 'top';
playCall.className = 'call';
playCard.className = 'card';
playEl.append(playTop, playCall, playCard);
document.body.append(playEl);
let shownTop = '';
let callUntil = 0;

const BEST_KEY = 'trailhead.best';
function bests(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(BEST_KEY) ?? '{}') as Record<string, number>;
  } catch {
    return {};
  }
}

function call(text: string, kind: string, seconds = 1.4): void {
  playCall.textContent = text;
  playCall.className = `call ${kind}`;
  callUntil = clock.elapsedTime + seconds;
}

function startPlay(r: Rider): void {
  if (play) play.rider.releaseControl();
  if (riding !== r) startRide(r);
  rideBar.hidden = true;
  rideCam.lock = 'chase';
  const route = world.routes.jump;
  const run = new Run((route.length / JUMP_RUN_SPEED) * 1.15);
  const control: PlayControl = { steer: 0, brake: false, boost: false, hold: true, trick: 'hop', pressedAt: -Infinity };
  r.onJump = (index, wanted, trick, grade) => {
    const res = run.land(index, wanted, trick, grade);
    if (res.cased) call(`CASED ${wanted.toUpperCase()}  +${res.points}`, 'bad');
    else call(`${grade === 'weak' ? 'SKETCHY ' : grade === 'perfect' ? 'PERFECT ' : ''}${trick.toUpperCase()}  +${res.points}`, grade);
  };
  r.startRun(world, control);
  rideCam.cut();
  held.clear();
  play = { rider: r, run, control, summary: null, best: bests()[r.view.path] ?? 0 };
  playCard.hidden = true;
  playEl.hidden = false;
  shownTop = '';
}

function endPlay(): void {
  if (!play) return;
  play.rider.releaseControl();
  play.rider.onJump = null;
  play = null;
  playEl.hidden = true;
  rideCam.lock = lockParam === 'chase' || lockParam === 'pov' ? lockParam : null;
}

function finishRun(p: Play): void {
  const summary = (p.summary = p.run.finish());
  p.rider.releaseControl();
  p.rider.onJump = null;
  const record = summary.score > p.best;
  if (record) {
    try {
      localStorage.setItem(BEST_KEY, JSON.stringify({ ...bests(), [p.rider.view.path]: summary.score }));
    } catch {
      // Storage blocked: the record just doesn't persist.
    }
  }
  const v = p.rider.view;
  const age = Math.max(0, Date.now() - v.firstSeen);
  const rows = summary.jumps.map((j) => `<li>${j.cased ? `cased ${j.wanted}` : j.trick}<b>+${j.points}</b></li>`).join('');
  playCard.innerHTML = `<h2>${v.name}</h2>
    <p class="meta">last push ${ago(Date.now() - v.lastTouched)} · repo age ${ago(age)} · ${v.events} events${v.url ? ` · <a href="${v.url}" target="_blank" rel="noopener">open repo</a>` : ''}</p>
    <p class="score">${summary.score}${record ? ' <em>new best</em>' : p.best ? ` <small>best ${p.best}</small>` : ''}</p>
    <ul>${rows}<li>time ${summary.time.toFixed(1)}s<b>+${summary.timeBonus}</b></li></ul>
    <p class="hint">Enter ride again · ← → other repo · Esc exit</p>`;
  playCard.hidden = false;
  call('', '');
}

const PLAY_KEYS: Record<string, true> = { Space: true, Enter: true, ArrowUp: true, ArrowDown: true, ArrowLeft: true, ArrowRight: true, KeyW: true, KeyA: true, KeyS: true, KeyD: true };
function playKey(e: KeyboardEvent, p: Play): void {
  if (PLAY_KEYS[e.code]) e.preventDefault();
  held.add(e.code);
  if (e.code === 'Escape') {
    stopRide();
  } else if (e.code === 'Space') {
    if (!e.repeat) p.control.pressedAt = clock.elapsedTime;
  } else if (p.summary) {
    const order = rideOrder();
    if (e.code === 'Enter') startPlay(p.rider);
    else if (e.code === 'ArrowRight' || e.code === 'ArrowLeft') {
      const step = e.code === 'ArrowRight' ? 1 : -1;
      startPlay(order[(order.indexOf(p.rider) + step + order.length) % order.length]!);
    }
  }
}

function renderPlay(): void {
  if (!play) return;
  const { run, rider } = play;
  const top = `${rider.view.name} · ${run.score} · ${run.time.toFixed(1)}s`;
  if (top !== shownTop) playTop.textContent = shownTop = top;
  if (run.phase === 'ready') {
    const n = Math.ceil(run.clock);
    if (playCall.textContent !== String(n)) call(String(n), 'count', run.clock);
  } else if (run.phase === 'running' && run.time < 0.8 && playCall.textContent !== 'GO') call('GO', 'go', 0.8);
  else if (clock.elapsedTime > callUntil && playCall.textContent) call('', '');
}

// --- data ---------------------------------------------------------------
/** Simulated projects across every stage. */
function startDemo(): void {
  const demo = new Demo();
  status = 'simulated projects';
  apply(demo.snapshot());
  setInterval(() => apply(demo.snapshot()), 5_000);
  setInterval(() => demo.poke(), 12_000);
}

/** A GitHub user's real public repos, refreshed every few minutes; falls back to simulated data if the API refuses us. */
function startGithub(user: string): void {
  let inputs: ProjectInput[] = [];
  let fellBack = false;
  const render = (): void => {
    if (!fellBack && inputs.length > 0) apply(buildViews(inputs, Date.now()));
  };
  const refresh = (): void => {
    fetchGithubProjects(user)
      .then((next) => {
        inputs = next;
        status = `live · github.com/${user}`;
        render();
      })
      .catch(() => {
        if (inputs.length === 0 && !fellBack) {
          fellBack = true;
          startDemo();
        } else {
          status = 'github unavailable, showing last data';
          renderHud();
        }
      });
  };
  refresh();
  setInterval(refresh, 5 * 60_000);
  setInterval(render, 5_000);
}

if (params.has('demo')) startDemo();
else if (HOSTED) startGithub(params.get('user') ?? 'squarepegg');
else {
  connectLive({
    onViews: apply,
    onStatus: (text) => {
      status = text;
      renderHud();
    },
    onUnavailable: startDemo, // database not running: show something anyway
  });
}

// --- loop ---------------------------------------------------------------
const clock = new THREE.Clock();
let snapped = false;
let ready = false;
let lastHourSet = -Infinity;
const fixedHour = params.has('hour') ? Number(params.get('hour')) : null;
frame();

function frame(): void {
  requestAnimationFrame(frame);
  stage.perf?.begin();
  const dt = Math.min(0.1, clock.getDelta());
  const now = clock.elapsedTime;
  if (now - lastHourSet > 1) {
    lastHourSet = now;
    world.setHour(fixedHour ?? new Date().getHours() + new Date().getMinutes() / 60);
  }
  world.update(dt);
  // Riders on the same route get the gap to the one ahead of them, so the field can space itself out.
  const byRoute = new Map<string, Rider[]>();
  for (const r of riders.values()) {
    if (!r.riding || r.control) continue;
    const list = byRoute.get(r.route.name);
    if (list) list.push(r);
    else byRoute.set(r.route.name, [r]);
  }
  for (const list of byRoute.values()) {
    list.sort((a, b) => b.distance - a.distance);
    list.forEach((r, i) => (r.gapAhead = i === 0 ? Infinity : list[i - 1]!.distance - r.distance));
  }
  // Resting riders each take the first free parking spot at their stop.
  for (const spot of ['pub', 'summit'] as const) {
    const here = [...riders.values()].filter((r) => r.resting === spot);
    const taken = new Set(here.filter((r) => r.slot >= 0).map((r) => r.slot));
    const capacity = spot === 'pub' ? 40 : 24;
    for (const r of here) {
      if (r.slot >= 0) continue;
      let free = 0;
      while (taken.has(free) && free < capacity - 1) free++;
      r.slot = free;
      taken.add(free);
    }
  }
  for (const r of riders.values()) {
    r.setDistance(stage.camera.position.distanceTo(r.root.position));
    const at = r.update(dt, now, world);
    if (at) puff(at);
    const landed = r.takeLanding();
    if (landed) for (let k = 0; k < 14; k++) puff(landed, 1.2, 2.5);
  }
  stepDust(dt);
  // Soft contact shadow under every rider on the ground (not those hanging in a cabin).
  world.contact.setRiders(
    [...riders.values()]
      .filter((r) => !(r.leg === 'lift' && r.riding))
      .map((r) => ({ position: r.root.position, yaw: r.root.rotation.y, rx: r.root.scale.x * 1.05, rz: r.root.scale.x * (r.resting ? 0.9 : 0.5) })),
  );
  if (playParam !== null && !playStarted && riders.size > 0) {
    playStarted = true;
    const order = rideOrder();
    startPlay(order.find((r) => r.view.name === playParam) ?? order[0]!);
  }
  if (rideParam !== null && !rideStarted && riders.size > 0) {
    rideStarted = true;
    const order = rideOrder();
    startRide(order.find((r) => r.view.name === rideParam) ?? order[0]!);
  }
  if (play) {
    const { run, control, rider } = play;
    run.tick(dt);
    control.hold = run.phase === 'ready';
    control.steer = (held.has('KeyD') ? 1 : 0) - (held.has('KeyA') ? 1 : 0);
    control.brake = held.has('KeyS');
    control.boost = held.has('KeyW');
    control.trick = trickFor({ up: held.has('ArrowUp'), down: held.has('ArrowDown'), left: held.has('ArrowLeft'), right: held.has('ArrowRight') });
    if (run.phase === 'running' && !rider.riding && !play.summary) finishRun(play);
    renderPlay();
  }
  if (riding) {
    stage.drive(rideCam.update(dt, riding));
    // Other riders bunch up on the trail: hide any that would fill the lens.
    const lens = stage.camera.position;
    const body = new THREE.Vector3();
    for (const r of riders.values()) r.root.visible = r === riding || body.copy(r.root.position).setY(r.root.position.y + 1.5).distanceTo(lens) > 3.2;
    const label = SHOT_LABEL[rideCam.shot] + (rideCam.lock && rideCam.shot !== 'orbit' ? ' (locked)' : '');
    if (label !== shownShot) rideShot.textContent = shownShot = label;
  } else if (followName) {
    const target = [...riders.values()].find((r) => r.view.name === followName);
    if (target) {
      stage.follow(target.root.position.clone().setY(target.root.position.y + 1.4), snapped ? undefined : new THREE.Vector3(5.5, 2.5, 6.5));
      snapped = true;
    }
  }
  const cam = stage.camera.position;
  ambience.update(dt, {
    lift: Math.sqrt(Math.min(...liftPoints.map((p) => p.distanceToSquared(cam)))),
    pub: Math.hypot(cam.x - pubAt.x, cam.z - pubAt.z),
    day: world.day,
    ride: riding && riding.leg !== 'lift' ? { speed: riding.speed } : null,
  });
  stage.render(dt);
  if (!ready) {
    ready = true;
    document.getElementById('loading')?.classList.add('done');
  }
  stage.perf?.end();
}
