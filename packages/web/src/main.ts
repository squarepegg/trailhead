import * as THREE from 'three';
import { buildViews, type ProjectInput, type ProjectView, type Stage as StageName } from '@viz/core';
import { Demo } from './demo.ts';
import { fetchGithubProjects } from './github.ts';
import { connectLive } from './live.ts';
import { loadAssets } from './assets.ts';
import { Rider } from './rider.ts';
import { createStage } from './stage.ts';
import { World } from './world.ts';

/** The GitHub Pages build has no database; it shows a GitHub user's public repos instead. */
const HOSTED = import.meta.env.VITE_DEMO === '1';

const params = new URLSearchParams(location.search);
const followName = params.get('follow');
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
function puff(at: THREE.Vector3): void {
  const i = dustNext++ % DUST;
  dustPos.set([at.x + (Math.random() - 0.5) * 0.3, at.y, at.z + (Math.random() - 0.5) * 0.3], i * 3);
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
    dustColor.set([0.78, 0.68, 0.52, 0.55 * (1 - life)], i * 4);
  }
  dustGeo.attributes.position!.needsUpdate = true;
  dustGeo.attributes.color!.needsUpdate = true;
}

// --- riders -------------------------------------------------------------
const riders = new Map<string, Rider>();

function apply(views: ProjectView[]): void {
  const seen = new Set<string>();
  for (const v of views) {
    seen.add(v.path);
    const existing = riders.get(v.path);
    if (existing) existing.setView(v);
    else {
      // ?follow=name&start=0.5 starts just that rider mid-loop (for inspecting tricks).
      const start = params.get('start');
      const r = new Rider(v, assets, world, start !== null && v.name === followName ? Number(start) : v.progress);
      riders.set(v.path, r);
      world.scene.add(r.root);
    }
  }
  for (const [path, r] of riders) {
    if (!seen.has(path)) {
      world.scene.remove(r.root);
      r.element.remove();
      riders.delete(path);
    }
  }
  [...riders.values()]
    .filter((r) => r.view.stage === 'pub')
    .sort((a, b) => a.view.path.localeCompare(b.view.path))
    .forEach((r, i) => (r.yardIndex = i));
  renderHud();
}

let status = 'connecting…';
function renderHud(): void {
  const counts: Record<StageName, number> = { climb: 0, summit: 0, descent: 0, pub: 0 };
  for (const r of riders.values()) counts[r.view.stage]++;
  hud.innerHTML = `<h1>TRAILHEAD</h1>
    ⛰ summit ${counts.summit}<br>🚵 climbing ${counts.climb}<br>🚴 descending ${counts.descent}<br>🍺 at the pub ${counts.pub}
    <div class="status">${status}</div>`;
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
let lastHourSet = -Infinity;
const fixedHour = params.has('hour') ? Number(params.get('hour')) : null;
frame();

function frame(): void {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, clock.getDelta());
  const now = clock.elapsedTime;
  if (now - lastHourSet > 1) {
    lastHourSet = now;
    world.setHour(fixedHour ?? new Date().getHours() + new Date().getMinutes() / 60);
  }
  world.update(dt);
  for (const r of riders.values()) {
    const at = r.update(dt, now, world);
    if (at) puff(at);
  }
  stepDust(dt);
  if (followName) {
    const target = [...riders.values()].find((r) => r.view.name === followName);
    if (target) {
      stage.follow(target.root.position.clone().setY(target.root.position.y + 1.4), snapped ? undefined : new THREE.Vector3(5.5, 2.5, 6.5));
      snapped = true;
    }
  }
  stage.render(dt);
}
