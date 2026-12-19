import type { Scene3D } from './render3d.ts';
import type { Run } from './run.ts';
import { TAP_TRICKS, TRICK_LABEL, type TrickPose } from './tricks.ts';

const KEEP = 12;
const STORE = 'prints';
interface Photo {
  id: number;
  title: string;
  score: number;
  image: Blob;
}

/** Rating bands: speed, air, extended tricks, fully kicked-out whips. A pose hides steering yaw. */
export function shotScore(speed: number, air: number, whip: number, pose: TrickPose | null): number {
  if (pose) {
    const extension = TAP_TRICKS.some(id => pose.id === id) ? Math.sin(Math.PI * pose.p) : pose.p;
    if (pose.id === 'whip') whip = pose.whip ?? extension;
    else if (extension > 0.2) return 200 + extension;
    else whip = 0;
  }
  if (Math.abs(whip) > 0.25) return 300 + Math.abs(whip);
  if (air > 0.5) return 100 + Math.min(99, Math.floor(air * 2));
  return Math.min(99, Math.floor(speed / 3));
}

/** Read in the very same animation frame as WebGLRenderer.render, before the browser discards the buffer. */
export function expose(scene: Scene3D, ctx: CanvasRenderingContext2D): void {
  const source = scene.canvas;
  if (!source.width || !source.height || source.getContext('webgl2')?.isContextLost()) throw new Error('No camera frame.');
  const { width, height } = ctx.canvas;
  // A transparent WebGL sky normally shows the CSS gradient on the scene canvas.
  // Both destination contexts belong to the studio. Resizing resets fillStyle to black.
  if (typeof ctx.fillStyle === 'string') {
    const sky = ctx.createLinearGradient(0, 0, 0, height);
    sky.addColorStop(0, scene.ink ? '#cfdde0' : '#5f98c9');
    sky.addColorStop(scene.ink ? 0.42 : 0.38, scene.ink ? '#e8e6d6' : '#a9cbe0');
    sky.addColorStop(scene.ink ? 0.7 : 0.62, scene.ink ? '#f1e9d5' : '#dbe6ea');
    ctx.fillStyle = sky;
  }
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(source, 0, 0, width, height);
}

/** Keep the roll usable even in private windows and when a disk write fails. */
const roll: Photo[] = [];
let refresh: (() => void) | undefined;
let storageFailed = false;
let cameraFailed = false;
let db: IDBOpenDBRequest | undefined;
function album(mode: IDBTransactionMode, use: (store: IDBObjectStore) => void): void {
  function transact() {
    try {
      const tx = db!.result.transaction(STORE, mode);
      tx.onabort = unavailable;
      use(tx.objectStore(STORE));
    } catch { unavailable(); }
  }
  try {
    if (!db) {
      const request = db = indexedDB.open('trailhead.ride.photos', 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
      request.onerror = request.onblocked = unavailable;
    }
    if (db.readyState === 'done') transact();
    else db.addEventListener('success', transact, { once: true });
  } catch { unavailable(); }
}

/** An earlier JPEG can finish after a better shot. Never replace the better negative. */
export function keepPhoto(photos: Photo[], photo: Photo): boolean {
  const at = photos.findIndex(p => p.id === photo.id);
  if (at >= 0 && photos[at]!.score >= photo.score) return false;
  if (at >= 0) photos.splice(at, 1);
  photos.push(photo);
  photos.sort((a, b) => b.id - a.id);
  if (photos.length > KEEP && photos.pop() === photo) return false;
  return true;
}

function unavailable(): void {
  storageFailed = true;
  refresh?.();
}

function save(photo: Photo): void {
  if (!keepPhoto(roll, photo)) return;
  refresh?.();
  album('readwrite', store => {
    store.put(photo);
    const keys = store.getAllKeys();
    keys.onsuccess = () => {
      for (const key of keys.result.slice(0, -KEEP)) store.delete(key);
    };
  });
}

let lastId = 0;
let rider: WeakRef<Run> | undefined;
let best = -1;
let print: CanvasRenderingContext2D | undefined;
let negative: Omit<Photo, 'image'> | undefined;
let developTimer: number | undefined;
function failed(): void {
  cameraFailed = true;
  refresh?.();
}
function develop(): void {
  if (!negative) return;
  clearTimeout(developTimer);
  document.removeEventListener('visibilitychange', develop);
  const frame = negative;
  negative = undefined;
  try {
    // toBlob takes its snapshot now; the same canvas can immediately follow another rider.
    print!.canvas.toBlob(image => {
      if (image?.size) save({ ...frame, image });
      else failed();
    }, 'image/jpeg', 0.9);
  } catch { failed(); }
}

/** One keeper per ride. Only copy improving frames and encode once the moment has passed. */
export function shoot(scene: Scene3D, run: Run): void {
  if (rider?.deref() !== run) {
    develop();
    rider = new WeakRef(run);
    lastId = Math.max(Date.now(), lastId + 1);
    best = -1;
  }
  const { bike, rush } = run;
  if (bike.crashed || rush?.wipeout || bike.time < 0.4) return;
  const airborne = !bike.grounded && !bike.landingPending;
  const pose = airborne ? bike.jumpTricks.pose : null;
  const air = airborne ? bike.y - bike.ground.line(bike.x) - 0.7 : 0;
  const speed = bike.speed;
  const score = shotScore(speed, air, airborne ? rush?.whip ?? 0 : 0, pose);
  if (score <= best) return;
  try {
    print ??= document.createElement('canvas').getContext('2d', { alpha: false })!;
    const { width, height } = scene.canvas;
    const scale = Math.min(1, 1600 / Math.max(width, height));
    const w = Math.round(width * scale), h = Math.round(height * scale);
    if (print.canvas.width !== w || print.canvas.height !== h) {
      develop();
      print.canvas.width = w;
      print.canvas.height = h;
    }
    expose(scene, print);
  } catch { failed(); return; }
  best = score;
  const moment = score >= 300 ? 'WHIP' : score >= 200 ? TRICK_LABEL[pose!.id] : score >= 100 ? 'AIR' : 'AT SPEED';
  const title = `${moment} · ${run.course.trail?.name ?? 'Cross country'} · ${Math.round(bike.x)} m`;
  if (!negative) document.addEventListener('visibilitychange', develop);
  negative = { id: lastId, score, title };
  clearTimeout(developTimer);
  developTimer = window.setTimeout(develop, 180);
}

export function gallery(section: HTMLElement): () => void {
  develop();
  section.innerHTML = `<h3>Photographer</h3><p>The best frame from each ride, up to ${KEEP} rides. Save a print to keep it.</p>
    <small role="status"></small><div class="grid"></div>`;
  const status = section.querySelector('small')!;
  const grid = section.querySelector('div')!;
  const urls: string[] = [];
  function release() {
    for (const url of urls) URL.revokeObjectURL(url);
    urls.length = 0;
  }
  refresh = () => {
    const messages: string[] = [];
    if (storageFailed) messages.push('Photo storage unavailable. Download new shots before leaving this tab.');
    if (cameraFailed) messages.push('The camera could not capture a frame.');
    if (!roll.length) messages.push('No prints yet. Take a run and come back for your shot.');
    status.textContent = messages.join(' ');
    release();
    grid.replaceChildren();
    for (const photo of roll) {
      const card = document.createElement('section');
      const img = document.createElement('img');
      img.src = URL.createObjectURL(photo.image);
      urls.push(img.src);
      img.alt = photo.title;
      img.style.width = '100%';
      const zoom = document.createElement('button');
      zoom.setAttribute('aria-label', `Enlarge ${photo.title}`);
      zoom.setAttribute('aria-pressed', 'false');
      zoom.append(img);
      zoom.onclick = () => {
        const enlarge = zoom.getAttribute('aria-pressed') === 'false';
        card.style.gridColumn = enlarge ? '1 / -1' : '';
        zoom.setAttribute('aria-pressed', String(enlarge));
        zoom.setAttribute('aria-label', `${enlarge ? 'Shrink' : 'Enlarge'} ${photo.title}`);
      };
      const title = document.createElement('p');
      title.textContent = photo.title;
      const link = document.createElement('a');
      link.href = img.src;
      link.download = `trailhead-${photo.id}.${photo.image.type === 'image/jpeg' ? 'jpg' : 'png'}`;
      link.textContent = 'Download photo';
      card.append(zoom, title, link);
      grid.append(card);
    }
  };
  status.textContent = 'Opening the album…';
  album('readonly', store => {
    const request = store.getAll();
    request.onsuccess = () => {
      for (const photo of request.result) keepPhoto(roll, photo);
      refresh?.();
    };
  });
  return () => { refresh = undefined; release(); };
}
