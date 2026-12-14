import { Sound } from './audio.ts';
import { Bike, NO_INPUT, STEP, TUNING, type Controls } from './bike.ts';
import { Camera } from './camera.ts';
import { FEEL } from './feel.ts';
import { Fx } from './fx.ts';
import { PEDAL, PEDAL_LABEL, PEDAL_MODES, Pedaler, type PedalMode } from './pedaling.ts';
import { draw, type View } from './render.ts';
import { Run } from './run.ts';
import { tricksFromKeys } from './tricks.ts';
import { buildSandbox, SANDBOX } from './sandbox.ts';
import { Telemetry, type LapRecord } from './telemetry.ts';
import { mountTune } from './tune.ts';

const params = new URLSearchParams(location.search);
const LOG_KEY = 'trailhead.sandbox.log';
const MUTE_KEY = 'trailhead.ride2.mute';
/** Minutes to play each mode before rating it. */
const SESSION_S = 300;
/** Seconds the lap card stays up before the next lap starts by itself. */
const CARD_S = 0.6;

const canvas = document.querySelector<HTMLCanvasElement>('#c')!;
const ctx = canvas.getContext('2d')!;
const course = buildSandbox();
const tel = new Telemetry(SANDBOX.slope);
const pedaler = new Pedaler();
const camera = new Camera();
const sound = new Sound(localStorage.getItem(MUTE_KEY) === '1');
const keys = new Set<string>();
/** Keys pressed since the last sim tick, so a tap shorter than one tick still counts. */
const latched = new Set<string>();
const modeTime: Record<PedalMode, number> = { auto: 0, hold: 0, tap: 0, cadence: 0 };
const startMode = params.get('mode');
let mode: PedalMode = PEDAL_MODES.includes(startMode as PedalMode) ? (startMode as PedalMode) : 'auto';
pedaler.mode = mode;

let simNow = 0;
let run: Run;
/** Rolls the same track doing nothing, so you can see what your pumping and pedalling are worth. */
let ghost: Bike;
let card: { lap: LapRecord; left: number } | null = null;
let pendingStroke = 0;
let lastStroke = { strength: 0, at: -10 };
let seenImpact = 0;
let seenCycles = 0;
const toasts: { text: string; age: number; color: string }[] = [];
const view: View = { ctx, W: 0, H: 0, run: null as unknown as Run, best: 0, status: '', toasts: [], phase: 'run', camX: 0, camY: 0, scale: 30, shakeX: 0, shakeY: 0, time: 0, fx: null as unknown as Fx, hud: false, ghost: null, roll: 0 };

if (params.has('tune')) mountTune({ TUNING, FEEL, PEDAL });

function newLap(): void {
  run = new Run(course, TUNING, 2, SANDBOX.startSpeed);
  camera.snap(run.bike, course.ground.height(run.bike.x), innerHeight);
  ghost = new Bike(course.ground, TUNING, 2, SANDBOX.startSpeed);
  view.fx = new Fx(run.bike);
  seenImpact = run.bike.impactSeq;
  pedaler.reset();
  pendingStroke = 0;
  tel.beginLap(mode, simNow);
}

function endLap(outcome: LapRecord['outcome']): void {
  const lap = tel.endLap(outcome, run, simNow, outcome === 'crash' ? run.lastCrash : null);
  card = { lap, left: CARD_S };
  save();
}

function save(): void {
  localStorage.setItem(LOG_KEY, JSON.stringify(tel));
}

function setMode(next: PedalMode): void {
  if (next === mode) return;
  if (!card) endLap('restart');
  mode = next;
  pedaler.mode = mode;
}

function download(): void {
  const blob = new Blob([JSON.stringify(tel, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'trailhead-sandbox-log.json';
  a.click();
  URL.revokeObjectURL(a.href);
}

const GAME_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyR', 'KeyM', 'KeyE', 'KeyH', 'KeyZ', 'KeyX', 'KeyC', 'Tab', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5']);
addEventListener('keydown', (e) => {
  if ((e.target as Element).closest?.('#tune')) return;
  if (!GAME_KEYS.has(e.code)) return;
  e.preventDefault();
  sound.unlock();
  if (e.code === 'Tab') return setMode(PEDAL_MODES[(PEDAL_MODES.indexOf(mode) + (e.shiftKey ? 2 : 1)) % PEDAL_MODES.length]!);
  if (e.code === 'KeyM') {
    sound.setMuted(!sound.muted);
    localStorage.setItem(MUTE_KEY, sound.muted ? '1' : '0');
    return;
  }
  if (e.code === 'KeyE') return download();
  if (e.code === 'KeyH') {
    coach = !coach;
    return;
  }
  if (e.code === 'KeyR') {
    if (!card) endLap('restart');
    return;
  }
  if (e.code.startsWith('Digit')) {
    tel.ratings[mode] = Number(e.code.slice(5));
    save();
    return;
  }
  if (e.repeat) return;
  keys.add(e.code);
  latched.add(e.code);
  const side = e.code === 'ArrowLeft' || e.code === 'KeyA' ? 'L' : e.code === 'ArrowRight' || e.code === 'KeyD' ? 'R' : null;
  if (side && !card) {
    const s = pedaler.press(side, simNow);
    if (s > 0) {
      pendingStroke = Math.max(pendingStroke, s);
      lastStroke = { strength: s, at: simNow };
    }
  }
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

function controls(): Controls {
  const result = controlsNow();
  latched.clear();
  return result;
}

function controlsNow(): Controls {
  const left = keys.has('ArrowLeft') || keys.has('KeyA');
  const right = keys.has('ArrowRight') || keys.has('KeyD');
  const leaning = left === right ? 0 : left ? -1 : 1;
  const stroke = pendingStroke;
  pendingStroke = 0;
  return {
    ...NO_INPUT,
    pedal: mode === 'auto' || (mode === 'hold' && (keys.has('ArrowUp') || keys.has('KeyW'))),
    pump: keys.has('Space'),
    brake: keys.has('ArrowDown') || keys.has('KeyS'),
    // In the tap modes left/right are the pedals on the ground and the spin control in the air.
    lean: (mode === 'tap' || mode === 'cadence') && run.bike.grounded ? 0 : leaning,
    stroke,
    tricks: tricksFromKeys(new Set([...keys, ...latched])),
  };
}

function resize(): void {
  const dpr = devicePixelRatio || 1;
  canvas.width = Math.round(innerWidth * dpr);
  canvas.height = Math.round(innerHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
addEventListener('resize', resize);
resize();

const mmss = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

let coach = true;

/** Green dot where to start holding Space (just past the crest's rising face), orange where to let go (just before the trough). Press H to hide. */
function drawCoach(): void {
  const g = course.ground;
  const sx = (x: number) => (x - view.camX) * view.scale + view.W * FEEL.anchorX + view.shakeX;
  const sy = (y: number) => view.H * FEEL.anchorY - (y - view.camY) * view.scale + view.shakeY;
  const sections: [number, number, number][] = [[SANDBOX.leadIn, SANDBOX.aRolls, SANDBOX.aRoll], [SANDBOX.leadIn + SANDBOX.aRolls * SANDBOX.aRoll, SANDBOX.bRolls, SANDBOX.bRoll]];
  ctx.font = '11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  for (const [x0, n, roll] of sections) {
    for (let i = 0; i < n; i++) {
      for (const [f, color, label] of [[4 / 14, '#2a9a4b', 'hold'], [12 / 14, '#e8a33d', 'push']] as const) {
        const x = x0 + (i + f) * roll;
        const px = sx(x);
        if (px < -20 || px > view.W + 20) continue;
        const py = sy(g.height(x)) + 22;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(px, py, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#222';
        ctx.fillText(label, px, py + 20);
      }
    }
  }
}

function hud(): void {
  const { W, H } = view;
  const b = run.bike;
  const laps = tel.laps.filter((l) => l.mode === mode);
  const finished = laps.filter((l) => l.outcome === 'finish');
  const best = finished.length ? Math.min(...finished.map((l) => l.time)) : null;
  const last = laps[laps.length - 1];
  ctx.textAlign = 'left';
  ctx.fillStyle = '#222';
  ctx.font = '600 15px system-ui, sans-serif';
  ctx.fillText(PEDAL_LABEL[mode], 16, 26);
  ctx.font = '12px system-ui, sans-serif';
  ctx.fillText('Space: hold to load, let go to push · ↓ brake · Tab: next mode · 1-5 rate this mode · R restart · H hide guide dots · E save log · M sound', 16, 44);
  ctx.fillText(`${mmss(modeTime[mode])} / ${mmss(SESSION_S)} in this mode · ${laps.length} laps · ${laps.filter((l) => l.outcome === 'crash').length} crashes · best ${best?.toFixed(1) ?? '-'} s · last ${last ? `${last.time.toFixed(1)} s (${last.outcome})` : '-'}`, 16, 62);
  ctx.font = '700 40px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(b.speed.toFixed(1), W - 56, 56);
  ctx.font = '12px system-ui, sans-serif';
  ctx.fillText('m/s', W - 56, 72);
  const lead = b.x - ghost.x;
  ctx.fillStyle = lead > 1 ? '#2a7a3b' : lead < -1 ? '#c33' : '#222';
  ctx.font = '600 14px system-ui, sans-serif';
  ctx.fillText(`vs coasting: ${lead >= 0 ? '+' : ''}${lead.toFixed(0)} m, ${b.speed - ghost.speed >= 0 ? '+' : ''}${(b.speed - ghost.speed).toFixed(1)} m/s`, W - 56, 96);
  ctx.fillStyle = '#222';

  if (mode !== 'hold') {
    // Stroke meter: the strength of the last stroke, fading, so you can see your rhythm.
    const age = simNow - lastStroke.at;
    const w = 160;
    ctx.fillStyle = '#0003';
    ctx.fillRect(W / 2 - w / 2, H - 40, w, 10);
    if (age < 0.6) {
      ctx.fillStyle = lastStroke.strength > 0.85 ? '#2a9a4b' : lastStroke.strength > 0.5 ? '#e8a33d' : '#c33';
      ctx.globalAlpha = 1 - age / 0.6;
      ctx.fillRect(W / 2 - w / 2, H - 40, w * lastStroke.strength, 10);
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = '#222';
    ctx.fillText('stroke strength', W / 2, H - 14);
  }

  ctx.font = '700 22px system-ui, sans-serif';
  for (const [i, t] of toasts.entries()) {
    ctx.globalAlpha = Math.max(0, 1 - t.age / 1.4);
    ctx.fillStyle = t.color;
    ctx.fillText(t.text, W / 2, H * 0.3 - t.age * 22 + i * 26);
  }
  ctx.globalAlpha = 1;

  if (modeTime[mode] >= SESSION_S) {
    ctx.fillStyle = '#fffe';
    ctx.fillRect(W / 2 - 250, H * 0.42, 500, 70);
    ctx.fillStyle = '#222';
    ctx.font = '600 16px system-ui, sans-serif';
    ctx.fillText('5 minutes done in this mode', W / 2, H * 0.42 + 26);
    ctx.font = '13px system-ui, sans-serif';
    ctx.fillText('Press 1-5 to rate it (5 = I would keep riding), then Tab for the next mode, E to save the log', W / 2, H * 0.42 + 50);
  }
  if (card) {
    ctx.fillStyle = '#fffe';
    ctx.fillRect(W / 2 - 170, H * 0.18, 340, 70);
    ctx.fillStyle = card.lap.outcome === 'crash' ? '#c33' : '#222';
    ctx.font = '700 20px system-ui, sans-serif';
    const why = card.lap.cause ? ` · ${card.lap.cause}` : '';
    ctx.fillText(`${card.lap.outcome.toUpperCase()}${why}`, W / 2, H * 0.18 + 28);
    ctx.fillStyle = '#222';
    ctx.font = '13px system-ui, sans-serif';
    ctx.fillText(`${card.lap.time.toFixed(1)} s · exit ${card.lap.exitSpeed.toFixed(1)} m/s · ${card.lap.pumps} pumps · ${card.lap.strokes} strokes`, W / 2, H * 0.18 + 52);
  }
}

let last = performance.now();
let acc = 0;
function frame(now: number): void {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (card) {
    card.left -= dt;
    if (card.left <= 0) {
      card = null;
      newLap();
    }
  } else {
    acc += dt;
    while (acc >= STEP && !card) {
      const c = controls();
      run.step(c);
      ghost.step(NO_INPUT);
      simNow += STEP;
      modeTime[mode] += STEP;
      tel.tick(run, c, simNow);
      acc -= STEP;
      if (run.crashSeq > 0) endLap('crash');
      else if (run.over) endLap('finish');
    }
    const b = run.bike;
    view.fx.update(dt, b, keys.has('ArrowDown') || keys.has('KeyS'));
    if (b.impactSeq !== seenImpact) {
      seenImpact = b.impactSeq;
      if (b.impact >= FEEL.landMin) {
        sound.thud(b.impact, b.surface);
        camera.kick(b.impact * FEEL.shakeLanding);
      }
    }
    sound.update({ speed: b.speed, surface: b.surface, brake: keys.has('ArrowDown') || keys.has('KeyS') });
  }
  if (tel.cycles.length !== seenCycles) {
    const c = tel.cycles[tel.cycles.length - 1]!;
    seenCycles = tel.cycles.length;
    toasts.push({ text: `PUMP ${c.gain >= 0 ? '+' : ''}${c.gain.toFixed(1)}`, age: 0, color: c.gain >= 0.3 ? '#2a7a3b' : c.gain >= -0.3 ? '#b36b00' : '#c33' });
  }
  for (const t of toasts) t.age += dt;
  while (toasts.length && toasts[0]!.age > 1.4) toasts.shift();
  const b = run.bike;
  camera.follow(dt, b, course.ground.height(b.x), innerHeight);
  const shake = camera.shake(b.speed);
  Object.assign(view, { ghost, W: innerWidth, H: innerHeight, run, shakeX: shake.x, shakeY: shake.y, camX: camera.x, camY: camera.y, scale: camera.scale, time: view.time + dt });
  draw(view);
  if (coach) drawCoach();
  hud();
  requestAnimationFrame(frame);
}

// Headless checks: the telemetry (laps and pump cycles), the pedalling mode and what the page is saying on screen.
Object.assign(window, { __sandbox: { tel, setMode, get mode() { return mode; }, get toasts() { return toasts.map((t) => t.text); } } });
newLap();
requestAnimationFrame(frame);
