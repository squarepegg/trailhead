import * as THREE from 'three';
import { appBase, buildViews, Demo, keptNote, loadGithub, readHealthCache, readStamps, rideQuery, writeHealthCache, type ProjectInput, type ProjectView, type Stage as StageName, type StorageLike } from '@viz/core';
import { mountReport } from './report.ts';
import { Budget, conditionOf } from '@viz/core';
import { ciKnown } from './report-data.ts';
import { conditionCounts, decorationOf, SHOWN } from './condition.ts';
import { connectLive } from './live.ts';
import { loadAssets } from './assets.ts';
import { Rider } from './rider.ts';
import { RideCam } from './ride-cam.ts';
import { createStage } from './stage.ts';
import { World } from './world.ts';
import { Ambience } from './audio.ts';
import { atPub } from './terrain.ts';

/** The GitHub Pages build has no database; it shows a GitHub user's public repos instead. */
const HOSTED = import.meta.env.VITE_DEMO === '1';

const params = new URLSearchParams(location.search);
let followName = params.get('follow');
let snapped = false;
addEventListener('pointerdown', event => {
  if (!(event.target as Element).closest('#mountain-report')) followName = null;
});
const rideParam = params.get('ride');
const app = document.getElementById('app')!;
const hud = document.getElementById('hud')!;
/** The game, served under the dashboard at `ride/` (its own dev server under `vite`). */
const RIDE = appBase('ride', import.meta.env.DEV && import.meta.env.VITE_JOINED !== '1', location);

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
const report = mountReport({ ride: RIDE, inspect(v) {
  if (riding) stopRide();
  followName = v.name;
  snapped = false;
} });
let lastViews: ProjectView[] = [];
let stamps = readStamps(storage());

function refreshRecords() {
  stamps = readStamps(storage());
  apply(lastViews);
}
addEventListener('pageshow', e => { if (e.persisted) refreshRecords(); });
addEventListener('storage', e => { if (e.key?.startsWith('trailhead.stamps.') || !e.key) refreshRecords(); });

function apply(views: ProjectView[]): void {
  lastViews = views;
  const records = new Map<string, number>();
  for (const s of stamps) {
    const key = s.url.toLowerCase();
    if (!records.has(key)) records.set(key, s.time);
  }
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
      r.element.addEventListener('click', (e) => openRun(r.view, e));
      added.add(r);
      world.scene.add(r.root);
    }
    const label = riders.get(v.path)!.element;
    const record = records.get((v.url || v.path).toLowerCase());
    if (record) label.dataset.record = `PB ${record.toFixed(2)} s`;
    else delete label.dataset.record;
  }
  const now = Date.now();
  const checked = views.reduce((n, v) => n + Number(ciKnown(v, now)), 0);
  const budget = !demoMode && (HOSTED || params.has('user')) ? new Budget(storage()) : undefined;
  const limits = budget?.blocked(now) ? ' · GitHub rate limit' : budget && !budget.allows(3, now) ? ' · health checks paused for budget' : '';
  report.update(views, demoMode, `${status} · CI checked ${checked}/${views.length}${limits}`);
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
/** Whether the riders are simulated: their runs are the game's simulated lap, which has no GitHub owner to name. */
let demoMode = false;
const STAGES = [['summit', 'at the summit'], ['climb', 'climbing'], ['descent', 'descending'], ['pub', 'at the pub']] as const;
function renderHud(): void {
  const counts: Record<StageName, number> = { climb: 0, summit: 0, descent: 0, pub: 0 };
  for (const r of riders.values()) counts[r.view.stage]++;
  hud.innerHTML = `<header><h1>TRAILHEAD</h1><span class="status"></span></header>
    <ul>${STAGES.map(([key, label]) => `<li class="s-${key}"><i></i>${label}<b>${counts[key]}</b></li>`).join('')}</ul>
    ${conditionRow()}
    <a class="ride" href="${RIDE}" title="Play the bike park; inspect a rider for its repo trail">🚵 ride the park</a>
    <button type="button" title="Sound on or off (M)">${ambience.on ? '🔊 sound on' : '🔇 sound off'}</button>`;
  hud.querySelector('.status')!.textContent = status;
}

/** Trail conditions under the stage rows: how many riders are closed, racing, under construction, overgrown. Nothing when all are open. */
function conditionRow(): string {
  const counts = conditionCounts([...riders.values()].map((r) => r.view));
  const shown = SHOWN.filter((c) => counts[c] > 0);
  if (shown.length === 0) return '';
  return `<p class="conditions">${shown.map((c) => `<span title="${decorationOf(c).label}">${decorationOf(c).glyph} ${counts[c]}</span>`).join('')}</p>`;
}

// --- sound --------------------------------------------------------------
const ambience = new Ambience();
// Points along the two lifts, for how close the camera is to a cable.
const liftPoints = [world.routes.gondola, world.routes.express].flatMap((r) => Array.from({ length: Math.ceil(r.length / 15) + 1 }, (_, i) => r.at(Math.min(r.length, i * 15)).pos));
const pubAt = atPub(34, 9);
// Browsers start audio only after a click or key press.
for (const type of ['pointerdown', 'keydown'] as const) addEventListener(type, () => ambience.start(), { once: true });
hud.addEventListener('click', (e) => {
  if (!(e.target as Element).closest('button')) return;
  ambience.toggle();
  renderHud();
});

/** Inspect first. Cmd/Ctrl goes straight to a ride, Shift goes straight to GitHub. */
function openRun(v: ProjectView, e: MouseEvent): void {
  const query = rideQuery(v, demoMode);
  const run = query === null ? null : RIDE + query;
  const github = v.url || null;
  if (e.shiftKey) {
    if (github) window.open(github, '_blank', 'noopener');
    return;
  }
  // A repo the game cannot build opens its remote, as clicking a rider always did; with no remote, a click does nothing.
  if (run === null) {
    if (github) window.open(github, '_blank', 'noopener');
    return;
  }
  if (e.metaKey || e.ctrlKey) window.open(run, '_blank', 'noopener');
  else report.open(v);
}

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
const rideRun = document.createElement('a');
rideBar.id = 'ride';
rideBar.hidden = true;
rideHint.textContent = '← → rider · V shot · Esc exit';
recButton.textContent = '● rec';
recButton.hidden = typeof MediaRecorder === 'undefined';
rideRun.textContent = 'ride this run';
rideRun.hidden = true;
rideRun.title = "Play this repo's run in the game";
rideBar.append(rideName, rideShot, rideHint, rideRun, recButton);
document.body.append(rideBar);

let riding: Rider | null = null;
let rideStarted = false;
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
  const query = rideQuery(r.view, demoMode);
  rideRun.hidden = query === null;
  if (query !== null) rideRun.href = RIDE + query;
  rideBar.hidden = false;
  shownShot = '';
}

function stopRide(): void {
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
addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || (e.target as Element).closest?.('input,select,textarea,[contenteditable]')) return;
  if (e.key === 'm' || e.key === 'M') {
    ambience.toggle();
    renderHud();
    return;
  }
  const order = rideOrder();
  if (e.key === 'r' || e.key === 'R') {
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

// --- data ---------------------------------------------------------------
/** The demo's refresh timers, so live data that arrives later can stop it. */
let demoTimers: number[] = [];

/** Simulated projects across every stage. */
function startDemo(): void {
  demoMode = true;
  Rider.demo = true;
  const demo = new Demo();
  status = 'simulated projects';
  apply(demo.snapshot());
  demoTimers = [window.setInterval(() => apply(demo.snapshot()), 5_000), window.setInterval(() => demo.poke(), 12_000)];
}

/** Real data arrived after the demo started (the database came up): stop simulating, so clicks ride the real repos. */
function stopDemo(): void {
  if (!demoMode) return;
  demoTimers.forEach(clearInterval);
  demoTimers = [];
  demoMode = false;
  Rider.demo = false;
}

/** `localStorage` where the browser allows it: GitHub's call count and the trail conditions' cache, shared with the game. */
function storage(): StorageLike | undefined {
  try {
    return localStorage;
  } catch {
    return undefined;
  }
}

/** A GitHub outage must never substitute a simulated mountain for the requested owner. */
function startGithub(user: string): void {
  let inputs: ProjectInput[] | undefined;
  const render = (): void => {
    if (inputs) apply(buildViews(inputs, Date.now()));
  };
  const refresh = (): void => {
    loadGithub(user, { storage: storage(), everyMs: 5 * 60_000 })
      .then((next) => {
        inputs = next.inputs;
        status = next.keptAt !== undefined ? `${keptNote(next.keptAt, Date.now())} · github.com/${user}` :
          `${inputs.length ? 'live' : 'no public trails'} · github.com/${user}`;
        render();
      })
      .catch(() => {
        status = inputs ? 'github unavailable, showing last data' : `github unavailable · ${user} · retrying`;
        apply(lastViews);
      });
  };
  refresh();
  setInterval(refresh, 5 * 60_000);
  setInterval(render, 5_000);
}

// An explicit ?user= shows that user's GitHub repos under `vite` too, so the game's "back to the mountain" link keeps them.
if (params.has('demo')) startDemo();
else if (HOSTED || params.has('user')) startGithub(params.get('user') || 'squarepegg');
else {
  connectLive({
    onViews: (views) => {
      stopDemo();
      const store = storage();
      const cache = readHealthCache(store);
      for (const v of views) if (v.url && v.health) cache.set(v.url, v.health);
      writeHealthCache(store, cache);
      apply(views);
    },
    onStatus: (text) => {
      status = text;
      apply(lastViews);
    },
    onUnavailable: startDemo, // database not running: show something anyway
  });
  // The server normally ages these rows. While disconnected, do not leave yesterday's CI failures on the hill.
  setInterval(() => {
    if (demoMode || !lastViews.length) return;
    const now = Date.now();
    apply(lastViews.map(v => ({ ...v, condition: conditionOf(v.health, now) })));
  }, 60_000);
}

// --- loop ---------------------------------------------------------------
const clock = new THREE.Clock();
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
    if (!r.riding) continue;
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
  if (rideParam !== null && !rideStarted && riders.size > 0) {
    rideStarted = true;
    const order = rideOrder();
    startRide(order.find((r) => r.view.name === rideParam) ?? order[0]!);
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
