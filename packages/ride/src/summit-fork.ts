import type { LiftTrailId } from '@viz/core';
import { mountSummitVista, type SummitVista } from './chair-vista.ts';
import type { Course } from './course.ts';
import { summitGateShot } from './gate-sign.ts';
import { bindHoldButtons } from './hold-buttons.ts';
import { FORK_BOUNDS, FORK_GATES, FORK_HUT, FORK_START, type ForkPose } from './summit-fork-layout.ts';
import { bindTrailMap } from './trail-map-panel.ts';
import './summit-fork.css';

export type { ForkPose } from './summit-fork-layout.ts';
type GatePreview = {
  note: string;
  drop: () => void;
  practice?: () => void;
};
export type SummitForkVisit = {
  courses: () => { trailhead: Course; aLine: Course };
  pose?: ForkPose;
  preview?: LiftTrailId;
  gate: (id: LiftTrailId, pose: ForkPose) => GatePreview;
  shortcuts: (event?: MouseEvent) => void;
  accept: (event: MouseEvent) => boolean;
  guard: (event: MouseEvent) => (next: MouseEvent) => boolean;
};

type Gate = (typeof FORK_GATES)[number];
const MAX_SPEED = 6.2;
const { xMin, xMax, zMin, zMax } = FORK_BOUNDS;

function heading(yaw: number): number {
  return yaw > Math.PI ? yaw - 2 * Math.PI : yaw <= -Math.PI ? yaw + 2 * Math.PI : yaw;
}

function gateNear(pose: ForkPose): Gate | undefined {
  for (const gate of FORK_GATES) {
    if ((pose.x - gate.x) ** 2 + (pose.z - gate.z) ** 2 <= gate.radius ** 2) return gate;
  }
}

function steerBike(pose: ForkPose, dt: number, ride: boolean, steer: number, brake: boolean): boolean {
  const { x, z, yaw, speed, roll } = pose;
  pose.speed = brake ? Math.max(0, speed - 15 * dt) : ride
    ? Math.min(MAX_SPEED, speed + 4.8 * dt) : Math.max(0, speed - 7.6 * dt);
  if (pose.speed < .005 && (brake || !ride)) pose.speed = 0;
  // Positive yaw steers left when looking downhill (+Z).
  const turn = steer * (1.38 - .3 * pose.speed / MAX_SPEED) * dt;
  pose.yaw = heading(yaw + turn);
  const distance = (speed + pose.speed) * .5 * dt;
  if (distance) {
    pose.x = Math.max(xMin, Math.min(xMax, x + Math.sin(yaw + turn / 2) * distance));
    pose.z = Math.max(zMin, Math.min(zMax, z + Math.cos(yaw + turn / 2) * distance));
    if (Math.abs(pose.x - FORK_HUT.x) < FORK_HUT.halfWidth && Math.abs(pose.z - FORK_HUT.z) < FORK_HUT.halfDepth) {
      pose.x = x;
      pose.z = z;
    }
    if (pose.x === x && pose.z === z) pose.speed = 0;
  }
  const lean = steer * .17 * pose.speed / MAX_SPEED;
  pose.roll += (lean - roll) * Math.min(1, dt * 9);
  if (Math.abs(pose.roll) < .001) pose.roll = 0;
  return x !== pose.x || z !== pose.z || yaw !== pose.yaw || speed !== pose.speed || roll !== pose.roll;
}

const bindings: Readonly<Record<string, string | undefined>> = {
  ArrowUp: 'ride', KeyW: 'ride', Space: 'ride',
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  ArrowDown: 'brake', KeyS: 'brake',
};
const EXPLORE = 'Follow either branch. Stop at the gate to open it.';

export function openSummitFork(host: HTMLElement, visit: SummitForkVisit): () => void {
  const dialog = document.createElement('dialog');
  dialog.className = 'summit-fork';
  dialog.setAttribute('aria-label', 'Summit fork');
  dialog.innerHTML = `<div class="summit-fork-vista" aria-hidden="true"></div>
    <header class="summit-fork-hud">
      <div class="summit-fork-title"><small>Untimed terrace</small><h2 tabindex="-1" autofocus>Summit fork</h2></div>
      <div class="summit-fork-signs" role="group" aria-label="Downhill directions">
        ${FORK_GATES.map(({ id, landmark, name, color }) => `<p style="--sign-color:${color}">
          <strong>${landmark}</strong><span>${id === 'trailhead' ? `← ${name}` : `${name} →`}</span></p>`).join('')}
      </div>
      <div class="summit-fork-shortcuts">
        <button type="button" data-fork-shortcuts aria-keyshortcuts="Escape">Trail shortcuts</button>
        <button type="button" data-trail-map-trigger aria-haspopup="dialog">Trail map</button>
      </div>
    </header>
    <footer class="summit-fork-deck">
      <div class="summit-fork-actions">
        <p role="status" data-fork-status>${EXPLORE}</p>
        <button type="button" data-fork-gate hidden></button>
        <button type="button" data-fork-turn>Turn around</button>
      </div>
      <div class="summit-fork-holds" role="group" aria-label="Hold to ride or steer">
        <button type="button" data-hold="left" aria-keyshortcuts="A ArrowLeft">Left <kbd aria-hidden="true">A</kbd></button>
        <button type="button" data-hold="right" aria-keyshortcuts="D ArrowRight">Right <kbd aria-hidden="true">D</kbd></button>
        <button type="button" data-hold="brake" aria-keyshortcuts="S ArrowDown">Brake <kbd aria-hidden="true">S</kbd></button>
        <button type="button" data-hold="ride" aria-keyshortcuts="W ArrowUp Space">Ride <kbd aria-hidden="true">W</kbd></button>
      </div>
    </footer>
    <section class="summit-gate-panel" data-fork-preview aria-label="Start gate preview" hidden>
      <div><small>Summit · Start gate</small><h2 tabindex="-1" data-gate-title></h2><p data-gate-note></p></div>
      <div class="summit-gate-buttons">
        <button type="button" data-gate-drop>Drop in</button>
        <button type="button" data-gate-practice>Try Upper table</button>
        <button type="button" data-gate-back>Back to Summit fork</button>
        <button type="button" data-gate-turn>Turn around</button>
      </div>
    </section>`;
  const deck = dialog.querySelector<HTMLElement>('.summit-fork-deck')!;
  const title = dialog.querySelector<HTMLElement>('.summit-fork-title')!;
  const signs = dialog.querySelector<HTMLElement>('.summit-fork-signs')!;
  const panel = dialog.querySelector<HTMLElement>('[data-fork-preview]')!;
  const gateTitle = panel.querySelector<HTMLElement>('[data-gate-title]')!;
  const gateNote = panel.querySelector<HTMLElement>('[data-gate-note]')!;
  const practiceButton = panel.querySelector<HTMLButtonElement>('[data-gate-practice]')!;
  const status = dialog.querySelector<HTMLParagraphElement>('[data-fork-status]')!;
  const gateButton = dialog.querySelector<HTMLButtonElement>('[data-fork-gate]')!;
  const turnButton = dialog.querySelector<HTMLButtonElement>('[data-fork-turn]')!;
  const shortcutsButton = dialog.querySelector<HTMLButtonElement>('[data-fork-shortcuts]')!;
  const pose: ForkPose = { ...FORK_START, ...visit.pose, speed: 0, roll: 0 };
  const events = new AbortController();
  const options = { signal: events.signal };
  const capturing = { ...options, capture: true };
  const fingers = new Set<string>();
  const keys = new Map<string, string>();
  let vista: SummitVista | undefined;
  let preview: GatePreview | undefined;
  let accept = visit.accept;
  let frame = 0, last = 0, closed = false, escapePressed = false;
  let nearby: Gate | undefined, stopped = false;
  const trailMap = bindTrailMap(dialog, dialog.querySelector<HTMLButtonElement>('[data-trail-map-trigger]')!, 'summit', {
    signal: events.signal,
    pause: clearControls,
    resume: () => { if (pose.speed || pose.roll) wake(); },
    accept: event => accept(event),
  });

  function publish(): void {
    const { dataset } = dialog;
    const x = pose.x.toFixed(2), z = pose.z.toFixed(2), yaw = pose.yaw.toFixed(3), speed = pose.speed.toFixed(2);
    if (dataset.forkX !== x) dataset.forkX = x;
    if (dataset.forkZ !== z) dataset.forkZ = z;
    if (dataset.forkYaw !== yaw) dataset.forkYaw = yaw;
    if (dataset.forkSpeed !== speed) dataset.forkSpeed = speed;
    const nextGate = gateNear(pose), atRest = pose.speed === 0;
    if (nearby !== nextGate || stopped !== atRest) {
      nearby = nextGate;
      stopped = atRest;
      gateButton.hidden = !nextGate || !atRest;
      status.classList.toggle('summit-fork-sr', !gateButton.hidden);
      if (nextGate && atRest) gateButton.textContent = `Open ${nextGate.name} gate`;
      const note = nextGate ? (atRest ? `Stopped at the ${nextGate.name} gate.` : `Brake for the ${nextGate.name} gate.`) : EXPLORE;
      if (status.textContent !== note) status.textContent = note;
    }
  }

  function held(code: string): boolean {
    if (fingers.has(code)) return true;
    for (const control of keys.values()) if (control === code) return true;
    return false;
  }

  function tick(now: number): void {
    frame = 0;
    if (closed || preview || trailMap.open) return;
    const dt = Math.max(0, Math.min(.05, (now - last) / 1000));
    last = now;
    const ride = held('ride'), brake = held('brake'), steer = Number(held('left')) - Number(held('right'));
    if (dt && steerBike(pose, dt, ride, steer, brake)) {
      vista?.render(pose);
      publish();
    }
    if (steer || (ride && !brake) || pose.speed || pose.roll) frame = requestAnimationFrame(tick);
  }

  function wake(): void {
    if (frame || closed || preview || trailMap.open || !vista || document.hidden) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  }

  host.append(dialog);
  try {
    dialog.showModal();
  } catch (error) {
    dialog.remove();
    throw error;
  }

  const clearHolds = bindHoldButtons(dialog, (code, active) => {
    if (active) fingers.add(code);
    else fingers.delete(code);
    wake();
  }, events.signal);

  function clearControls(): void {
    escapePressed = false;
    keys.clear();
    clearHolds();
    cancelAnimationFrame(frame);
    frame = 0;
  }

  function stop(): void {
    clearControls();
    if (trailMap.open || (!pose.speed && !pose.roll)) return;
    pose.speed = pose.roll = 0;
    vista?.render(pose);
    publish();
  }

  function close(): void {
    if (closed) return;
    closed = true;
    clearControls();
    events.abort();
    vista?.dispose();
    dialog.close();
    dialog.remove();
  }

  function shortcuts(event?: MouseEvent): void {
    if (event && !accept(event)) return;
    close();
    visit.shortcuts(event);
  }

  function showPreview(gate: Gate, event?: MouseEvent): void {
    if (event) accept = visit.guard(event);
    pose.roll = 0;
    preview = visit.gate(gate.id, { ...pose });
    clearControls();
    gateTitle.textContent = gate.name;
    gateNote.textContent = preview.note;
    practiceButton.hidden = !preview.practice;
    deck.hidden = title.hidden = signs.hidden = true;
    panel.hidden = false;
    vista?.render({ ...pose, x: gate.x, z: gate.z - summitGateShot.gateAhead, yaw: 0, roll: 0, gate: true });
    gateTitle.focus({ preventScroll: true });
  }

  function turn(): void {
    clearControls();
    pose.speed = pose.roll = 0;
    pose.yaw = heading(pose.yaw + Math.PI);
    vista?.render(pose);
    publish();
  }

  function leavePreview(rotate = false, event?: MouseEvent): void {
    if (event) accept = visit.guard(event);
    preview = undefined;
    panel.hidden = true;
    deck.hidden = title.hidden = signs.hidden = false;
    if (rotate) turn();
    else vista?.render(pose);
    // Space should ride after either a keyboard or a pointer return.
    title.querySelector<HTMLElement>('h2')!.focus({ preventScroll: true });
  }

  function back(): void {
    if (preview) leavePreview();
    else shortcuts();
  }

  shortcutsButton.addEventListener('click', shortcuts, options);
  turnButton.addEventListener('click', event => { if (accept(event)) turn(); }, options);
  gateButton.addEventListener('click', event => {
    const gate = gateNear(pose);
    if (gate && pose.speed === 0 && accept(event)) showPreview(gate, event);
  }, options);
  panel.querySelector<HTMLButtonElement>('[data-gate-back]')!.addEventListener('click', event => {
    if (preview && accept(event)) leavePreview(false, event);
  }, options);
  panel.querySelector<HTMLButtonElement>('[data-gate-turn]')!.addEventListener('click', event => {
    if (preview && accept(event)) leavePreview(true, event);
  }, options);
  panel.querySelector<HTMLButtonElement>('[data-gate-drop]')!.addEventListener('click', event => {
    if (!preview || !accept(event)) return;
    // Keep this match cut in the current orientation. The normal ride can enter fullscreen on a later tap.
    event.stopPropagation();
    preview.drop();
  }, options);
  practiceButton.addEventListener('click', event => {
    if (accept(event)) preview?.practice?.();
  }, options);
  dialog.addEventListener('cancel', event => { event.preventDefault(); back(); }, options);
  dialog.addEventListener('close', close, options);
  window.addEventListener('keydown', event => {
    if (trailMap.handleKey(event) || event.altKey || event.metaKey || event.ctrlKey) return;
    event.stopImmediatePropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      if (!event.repeat) escapePressed = true;
      return;
    }
    if (preview) return;
    const focused = document.activeElement;
    const activating = (event.code === 'Space' || event.code === 'Enter') && focused instanceof HTMLButtonElement;
    const control = activating ? focused.dataset.hold : bindings[event.code];
    if (!control || !vista) return;
    event.preventDefault();
    if (!event.repeat) {
      keys.set(event.code, control);
      wake();
    }
  }, capturing);
  window.addEventListener('keyup', event => {
    if (trailMap.handleKey(event)) return;
    event.stopImmediatePropagation();
    if (event.key === 'Escape' && escapePressed) {
      event.preventDefault();
      // Own the full press so repeats cannot dismiss the screen we return to.
      back();
    } else if (keys.delete(event.code)) {
      event.preventDefault();
      wake();
    }
  }, capturing);
  window.addEventListener('blur', stop, options);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); }, options);

  publish();
  try {
    vista = mountSummitVista(dialog.querySelector<HTMLElement>('.summit-fork-vista')!, visit.courses());
    const gate = gateNear(pose);
    if (gate && gate.id === visit.preview) showPreview(gate);
    else vista.render(pose);
  } catch (error) {
    vista?.dispose();
    vista = undefined;
    console.warn('Summit fork view unavailable', error);
    status.textContent = 'Summit view unavailable. Choose Trail shortcuts to continue.';
    gateButton.hidden = turnButton.hidden = true;
    status.classList.remove('summit-fork-sr');
    dialog.querySelector<HTMLElement>('.summit-fork-holds')!.hidden = true;
  }
  return close;
}
