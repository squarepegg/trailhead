import * as THREE from 'three';
import { CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { buildViews, type ProjectInput, type ProjectView, type Stage } from '@viz/core';
import { Demo } from './demo.ts';
import { fetchGithubProjects } from './github.ts';
import { connectLive } from './live.ts';
import { Rider } from './rider.ts';
import { World } from './world.ts';

/** The GitHub Pages build has no database; it shows a GitHub user's public repos instead. */
const HOSTED = import.meta.env.VITE_DEMO === '1';

/** Each rendered pixel is PIXEL screen pixels; this is most of the voxel look. */
const PIXEL = 3;

const params = new URLSearchParams(location.search);
const app = document.getElementById('app')!;
const hud = document.getElementById('hud')!;

const renderer = new THREE.WebGLRenderer({ antialias: false });
renderer.setPixelRatio(1);
app.append(renderer.domElement);
const labels = new CSS2DRenderer();
labels.domElement.id = 'labels';
app.append(labels.domElement);

const world = new World();
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -300, 600);
// ?zoom=3&look=x,y,z for close-ups.
const [lx = 2, ly = 6, lz = 4] = (params.get('look') ?? '').split(',').map(Number).filter(Number.isFinite);
const zoom = Number(params.get('zoom') ?? 1) || 1;
const target = new THREE.Vector3(lx, ly, lz);
camera.position.copy(target).add(new THREE.Vector3(16, 44, 56));
camera.lookAt(target);

function resize(): void {
  const w = innerWidth;
  const h = innerHeight;
  renderer.setSize(Math.ceil(w / PIXEL), Math.ceil(h / PIXEL), false);
  labels.setSize(w, h);
  const aspect = w / h;
  const viewHeight = Math.max(62, 104 / aspect) / zoom;
  camera.left = (-viewHeight * aspect) / 2;
  camera.right = (viewHeight * aspect) / 2;
  camera.top = viewHeight / 2;
  camera.bottom = -viewHeight / 2;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

// --- dust ---------------------------------------------------------------
const DUST = 240;
const dustPos = new Float32Array(DUST * 3).fill(-1000);
const dustAge = new Float32Array(DUST).fill(Infinity);
const dustGeo = new THREE.BufferGeometry();
dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({ color: 0xd9c39a, size: 2, sizeAttenuation: false }));
dust.frustumCulled = false;
world.scene.add(dust);
let dustNext = 0;
function puff(at: THREE.Vector3): void {
  const i = dustNext++ % DUST;
  dustPos.set([at.x, at.y, at.z], i * 3);
  dustAge[i] = 0;
}
function stepDust(dt: number): void {
  for (let i = 0; i < DUST; i++) {
    const age = (dustAge[i] = dustAge[i]! + dt);
    if (age > 0.7) dustPos[i * 3 + 1] = -1000;
    else dustPos[i * 3 + 1]! += dt * 1.4;
  }
  dustGeo.attributes.position!.needsUpdate = true;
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
      const r = new Rider(v);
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
  const counts: Record<Stage, number> = { climb: 0, summit: 0, descent: 0, pub: 0 };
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
let lastHourSet = -Infinity;
renderer.setAnimationLoop(() => {
  const dt = Math.min(0.1, clock.getDelta());
  const now = clock.elapsedTime;
  if (now - lastHourSet > 1) {
    lastHourSet = now;
    world.setHour(params.has('hour') ? Number(params.get('hour')) : new Date().getHours() + new Date().getMinutes() / 60);
  }
  world.update(dt);
  for (const r of riders.values()) {
    const at = r.update(dt, now, world);
    if (at) puff(at);
  }
  stepDust(dt);
  renderer.render(world.scene, camera);
  labels.render(world.scene, camera);
});
