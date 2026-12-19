import type { Desk } from './activity.ts';
import { STEP } from './bike.ts';
import { Clip } from './clip.ts';
import { expose, gallery, shoot } from './photographer.ts';
import type { View } from './render.ts';
import type { Scene3D } from './render3d.ts';
import { check, type Recording } from './replay.ts';
import type { Run } from './run.ts';

let scene: Scene3D;
let latest: () => Recording | undefined;
let dispose: (() => void) | undefined;

export function connectStudio(renderer: Scene3D, recording: () => Recording | undefined): void {
  scene = renderer;
  latest = recording;
}

export function photograph(run: Run): void {
  shoot(scene, run);
}

/** Called before leaving the desk, not on the next animation frame: Playback owns the tunables. */
export function closeStudio(): void {
  dispose?.();
  dispose = undefined;
}

const FPS = 30;
const WIDTH = 1280, HEIGHT = 720;
const seconds = (tick: number) => `${(tick * STEP).toFixed(2)} s`;

interface Export {
  finish(): void;
  cancel(): void;
}

/** Record the clean, fixed-size preview canvas. No microphone, screen or HUD capture. */
function record(canvas: HTMLCanvasElement, ready: (blob: Blob) => void, fail: () => void): Export {
  const mimeType = ['video/webm;codecs=vp8', 'video/webm', 'video/mp4'].find(t => MediaRecorder.isTypeSupported(t));
  const stream = canvas.captureStream(FPS);
  const release = () => stream.getTracks().forEach(track => track.stop());
  const chunks: Blob[] = [];
  let recorder: MediaRecorder;
  let finishing = false;
  try {
    recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 5_000_000 });
    recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
    recorder.onerror = fail;
    recorder.onstop = () => {
      release();
      if (!finishing || !chunks.length) return fail();
      ready(new Blob(chunks, { type: chunks[0]!.type || recorder.mimeType }));
    };
    recorder.start();
  } catch (error) {
    release();
    throw error;
  }
  return {
    finish() {
      finishing = true;
      if (recorder.state === 'inactive') return fail();
      recorder.stop();
    },
    cancel() {
      // Error and cancel can both be followed by late data and stop events.
      recorder.onstop = recorder.onerror = recorder.ondataavailable = null;
      if (recorder.state !== 'inactive') recorder.stop();
      release();
    },
  };
}

function editor(section: HTMLElement): () => void {
  section.innerHTML = `<h3>Replay cutter</h3>
    <label>Open a saved ride <input type="file" accept=".json,application/json"></label>
    <p class="source"></p>
    <div class="cut" hidden>
      <canvas width="${WIDTH}" height="${HEIGHT}" aria-label="Replay preview"></canvas>
      <div><fieldset>
        <label>Seek <input aria-label="Seek" type="range" min="0" step="1"><output></output></label>
        <label>In <input aria-label="In" type="range" min="0" step="1"><output></output></label>
        <label>Out <input aria-label="Out" type="range" min="1" step="1"><output></output></label>
        <button>Set in here</button> <button>Set out here</button>
        <select aria-label="Camera"><option value="auto">Director</option><option value="trackside">Trackside</option><option value="chase">Chase</option></select>
      </fieldset>
      <p><strong></strong> · 720p · Silent video</p>
      <button class="primary">Preview cut</button> <button>Export video</button>
      <small class="support"></small></div>
    </div>
    <p role="status"></p><div class="result"></div>`;
  const file = section.querySelector('input')!;
  const source = section.querySelector<HTMLElement>('.source')!;
  const cut = section.querySelector<HTMLElement>('.cut')!;
  const canvas = section.querySelector('canvas')!;
  const ctx = canvas.getContext('2d', { alpha: false });
  const fields = section.querySelector('fieldset')!;
  const sliders = fields.querySelectorAll('input');
  const labels = fields.querySelectorAll('output');
  const seek = sliders[0]!, start = sliders[1]!, end = sliders[2]!;
  const camera = fields.querySelector('select')!;
  const duration = section.querySelector('strong')!;
  const buttons = section.querySelectorAll('button');
  const markIn = buttons[0]!, markOut = buttons[1]!, preview = buttons[2]!, render = buttons[3]!;
  const status = section.querySelector<HTMLElement>('[role=status]')!;
  const result = section.querySelector<HTMLElement>('.result')!;
  const supported = typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function'
    && typeof canvas.captureStream === 'function';
  if (!supported) section.querySelector('small')!.textContent = 'This browser cannot record canvas video. You can still trim and preview.';
  let clip: Clip | undefined;
  let view: View;
  let frame = 0;
  let timer = 0;
  let recording: Export | undefined;
  let video: HTMLVideoElement | undefined;
  let closed = false;

  function discard() {
    if (!video) return;
    video.onloadeddata = video.onerror = null;
    video.pause();
    URL.revokeObjectURL(video.src);
    result.replaceChildren();
    video = undefined;
  }

  function stop(message = '') {
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    frame = 0;
    recording?.cancel();
    recording = undefined;
    file.disabled = fields.disabled = preview.disabled = false;
    render.disabled = !supported;
    preview.textContent = 'Preview cut';
    render.textContent = 'Export video';
    status.textContent = message;
  }

  function fail() {
    discard();
    stop('No playable video was produced. Try a longer cut or another browser.');
  }

  function offer(blob: Blob) {
    const ext = blob.type.startsWith('video/mp4') ? 'mp4' : blob.type.startsWith('video/webm') ? 'webm' : undefined;
    if (!ext) return fail();
    const player = video = document.createElement('video');
    player.controls = player.playsInline = true;
    player.muted = true;
    player.preload = 'auto';
    player.onerror = fail;
    player.onloadeddata = () => {
      if (!player.videoWidth) return fail();
      player.onloadeddata = null;
      const link = document.createElement('a');
      link.href = player.src;
      link.download = `trailhead-${clip!.start}-${clip!.end}.${ext}`;
      link.textContent = `Download video · ${ext.toUpperCase()}`;
      result.prepend(link);
      stop();
    };
    player.src = URL.createObjectURL(blob);
    result.append(player);
  }

  function draw(tick: number) {
    const c = clip!;
    c.seek(tick);
    view.run = c.run;
    view.fx = c.fx;
    view.time = tick * STEP;
    view.film = c.run.rush ? camera.value as View['film'] : undefined;
    scene.render(view);
    expose(scene, ctx!);
    seek.valueAsNumber = tick;
    labels[0]!.textContent = seconds(tick);
  }

  function update() {
    const c = clip!;
    start.valueAsNumber = c.start;
    end.valueAsNumber = c.end;
    labels[1]!.textContent = seconds(c.start);
    labels[2]!.textContent = seconds(c.end);
    duration.textContent = `${c.seconds.toFixed(2)} s cut`;
  }

  function show(tick: number) {
    stop();
    video?.pause();
    try { draw(tick); }
    catch { stop('Could not display this replay frame.'); }
  }

  function mark(edge: 'in' | 'out', tick: number) {
    discard();
    clip!.mark(edge, tick);
    update();
    show(edge === 'in' ? clip!.start : clip!.end);
  }

  function play(exporting: boolean) {
    const c = clip!;
    if (frame || recording) {
      if (recording) discard();
      stop();
      return;
    }
    video?.pause();
    if (exporting) discard();
    status.textContent = exporting ? 'Recording in real time. Keep this tab visible.' : '';
    fields.disabled = file.disabled = true;
    preview.disabled = exporting;
    render.disabled = !exporting;
    if (exporting) render.textContent = 'Cancel export';
    else preview.textContent = 'Stop preview';
    let began: number;
    function advance() {
      const elapsed = (performance.now() - began) / 1000;
      // Match the game's 100 ms catch-up ceiling: a shader compile or slow renderer
      // should not turn an entire jump into two frames with nothing in between.
      const target = Math.min(c.at(elapsed), c.tick + Math.round(0.1 / STEP));
      try {
        if (target === c.end || (target - c.tick) * STEP >= 1 / FPS) draw(target);
        if (target < c.end) frame = requestAnimationFrame(advance);
        else if (recording) {
          // Let the capture stream sample the out frame before finalizing its last chunk.
          timer = window.setTimeout(() => {
            if (!recording) return;
            status.textContent = 'Checking video…';
            timer = window.setTimeout(fail, 15_000);
            recording.finish();
          }, 1000 / FPS + 10);
        } else stop();
      } catch { exporting ? fail() : stop('Could not preview this cut.'); }
    }
    try {
      // Warm the renderer and simulate the entire lead-in before starting the encoder clock.
      draw(c.start);
      if (exporting) {
        recording = record(canvas, offer, fail);
        draw(c.start);
      }
      began = performance.now();
      frame = requestAnimationFrame(advance);
    } catch { exporting ? fail() : stop('Could not preview this cut.'); }
  }

  function open(rec: Recording) {
    stop();
    discard();
    clip?.close();
    clip = undefined;
    cut.hidden = true;
    source.textContent = '';
    try {
      if (!ctx) throw new Error('Canvas preview is unavailable.');
      const c = clip = new Clip(rec);
      // Backward seeks recreate the simulation, not the expensive scenery of this same recording.
      scene.load(c.run.course);
      const ratio = Math.min(2, devicePixelRatio || 1);
      view = { ctx, W: WIDTH / ratio, H: HEIGHT / ratio, run: c.run, fx: c.fx, phase: 'run', time: 0,
        best: 0, status: '', toasts: [], shakeX: 0, shakeY: 0, replay: true, cleanFilm: true };
      source.textContent = `${c.run.course.trail?.name ?? 'Cross country'} · ${seconds(rec.ticks)}`;
      camera.hidden = !c.run.rush;
      seek.max = end.max = String(rec.ticks);
      start.max = String(rec.ticks - 1);
      update();
      draw(0);
      cut.hidden = false;
    } catch (error) {
      clip?.close();
      clip = undefined;
      status.textContent = error instanceof Error ? error.message : 'Could not open the replay.';
    }
  }

  sliders.forEach((slider, i) => {
    slider.oninput = () => { labels[i]!.textContent = seconds(slider.valueAsNumber); };
  });
  seek.onchange = () => show(seek.valueAsNumber);
  start.onchange = () => mark('in', start.valueAsNumber);
  end.onchange = () => mark('out', end.valueAsNumber);
  markIn.onclick = () => mark('in', seek.valueAsNumber);
  markOut.onclick = () => mark('out', seek.valueAsNumber);
  camera.onchange = () => { discard(); show(clip!.tick); };
  preview.onclick = () => play(false);
  render.onclick = () => play(true);
  file.onchange = async () => {
    const data = file.files?.[0];
    if (!data) return;
    file.disabled = true;
    try {
      const rec = check(JSON.parse(await data.text()));
      if (!closed) open(rec);
    } catch { status.textContent = 'Choose a ride recording saved with P.'; }
    finally { file.disabled = false; file.value = ''; }
  };
  function visibility() {
    if (document.hidden && (frame || recording)) {
      if (recording) discard();
      stop('Playback stopped because the tab was hidden.');
    }
  }
  document.addEventListener('visibilitychange', visibility);
  const rec = latest();
  if (rec?.ticks) open(rec);
  else source.textContent = 'Ride a trail or open a recording saved with P to make a clip.';
  return () => {
    closed = true;
    document.removeEventListener('visibilitychange', visibility);
    stop();
    discard();
    clip?.close();
  };
}

export function studioPanel(_desk: Desk): HTMLElement {
  closeStudio();
  const panel = document.createElement('div');
  panel.className = 'studio';
  panel.innerHTML = `<style>
    .studio .cut:not([hidden]){display:grid;grid-template-columns:minmax(0,1.3fr) minmax(320px,1fr);align-items:center;gap:1rem}
    .studio .cut button,.studio .cut select{margin:2px}
    .studio .grid button{display:block;padding:3px;width:100%;cursor:zoom-in}
    .studio .grid button[aria-pressed=true]{cursor:zoom-out}
    .studio .grid img{display:block}
    .studio fieldset{border:0;margin:.6rem 0;padding:0;min-width:0}
    .studio fieldset label{display:grid;grid-template-columns:3em minmax(0,1fr) 5em;align-items:center;margin:.35em 0}
    .studio fieldset input{width:100%;padding:0;accent-color:#147566}
    .studio output{text-align:right;font-variant-numeric:tabular-nums}
    .studio canvas,.studio video{width:min(100%,680px);display:block;margin:.5em auto;aspect-ratio:16/9}
    .studio a{font-weight:bold;color:inherit;text-decoration:underline}
    .studio input[type=file]{max-width:100%}
    @media(max-width:750px){.studio .cut:not([hidden]){grid-template-columns:minmax(0,1fr);gap:0}}
  </style><h2>Photo & film studio</h2>`;
  const prints = document.createElement('section');
  const bench = document.createElement('section');
  panel.append(bench, prints);
  const release = gallery(prints);
  const leave = editor(bench);
  dispose = () => { leave(); release(); };
  return panel;
}
