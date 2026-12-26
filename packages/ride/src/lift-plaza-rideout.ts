import { bindHoldButtons } from './hold-buttons.ts';
import { LIFT_PLAZA_LAYOUT, type LiftPlazaPose } from './lift-plaza-layout.ts';
import { bindTrailMap } from './trail-map-panel.ts';
import './lift-plaza-rideout.css';

export type LiftPlazaRideOutVisit = {
  title: string;
  chairTrail: string;
  source?: string;
  pose: LiftPlazaPose;
  finishX: number;
  time: string;
  personalBest: boolean;
  resume?: true;
  chair: (event: MouseEvent) => void;
  village: (event: MouseEvent) => void;
  again: (event: MouseEvent) => void;
  retry?: { label: string; note: string; action: (event: MouseEvent) => void };
  details: (pose: LiftPlazaPose, event?: MouseEvent) => void;
  guard?: (event: MouseEvent) => boolean;
  paused?: () => boolean;
};

type Control = 'left' | 'right' | 'ride' | 'brake';
const bindings: Readonly<Record<string, Control | undefined>> = {
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  ArrowDown: 'brake', KeyS: 'brake', ArrowUp: 'ride', KeyW: 'ride', Space: 'ride',
};
const DOCK_RADIUS = 3.6;
const destinations = [
  { id: 'village', name: 'Village board', action: 'Enter Main Street', ...LIFT_PLAZA_LAYOUT.village },
  { id: 'chair', name: 'Chairlift', action: 'Board the chair', ...LIFT_PLAZA_LAYOUT.chair },
] as const;

export function mountLiftPlazaRideOut(host: HTMLElement, visit: LiftPlazaRideOutVisit): {
  dispose(): void; tick(dt: number): boolean; pose: LiftPlazaPose;
} {
  const root = document.createElement('section');
  root.className = 'lift-plaza-rideout';
  root.setAttribute('aria-label', 'Lift Plaza');
  root.innerHTML = `<header class="lift-plaza-rideout-hud">
    <div class="lift-plaza-rideout-result">
      <small></small>
      <h2 tabindex="-1"></h2>
      <p>Lap time <time data-plaza-time></time>${visit.personalBest ? ' <b>Personal best!</b>' : ''}</p>
      ${visit.retry ? '<p data-plaza-nudge></p>' : ''}
    </div>
    <div class="lift-plaza-rideout-shortcuts" role="group" aria-label="Lap actions">
      <button type="button" data-plaza-again>Ride again</button>
      <button type="button" data-plaza-lift></button>
      <button type="button" data-plaza-details aria-keyshortcuts="Escape">Lap details</button>
      ${visit.retry ? '<button type="button" data-plaza-retry></button>' : ''}
    </div>
    <button type="button" data-trail-map-trigger aria-haspopup="dialog">Trail map</button>
    <div class="lift-plaza-rideout-signs" role="group" aria-label="Plaza directions">
      <p data-plaza-sign="village"><strong>Village board</strong><span>← Main Street</span></p>
      <p data-plaza-sign="chair"><strong>Chairlift</strong><span></span></p>
    </div>
  </header>
  <footer class="lift-plaza-rideout-deck">
    <div class="lift-plaza-rideout-approach">
      <p role="status" data-plaza-status></p>
      <button type="button" data-plaza-destination hidden></button>
    </div>
    <div class="lift-plaza-rideout-holds" role="group" aria-label="Hold to steer, brake or ride">
      <button type="button" data-hold="left" aria-keyshortcuts="A ArrowLeft">Left <kbd aria-hidden="true">A</kbd></button>
      <button type="button" data-hold="right" aria-keyshortcuts="D ArrowRight">Right <kbd aria-hidden="true">D</kbd></button>
      <button type="button" data-hold="brake" aria-keyshortcuts="S ArrowDown">Brake <kbd aria-hidden="true">S</kbd></button>
      <button type="button" data-hold="ride" aria-keyshortcuts="W ArrowUp Space">Ride <kbd aria-hidden="true">W</kbd></button>
    </div>
  </footer>`;
  const heading = root.querySelector('h2')!;
  const again = root.querySelector<HTMLButtonElement>('[data-plaza-again]')!;
  const status = root.querySelector('[data-plaza-status]')!;
  const destination = root.querySelector<HTMLButtonElement>('[data-plaza-destination]')!;
  heading.textContent = visit.title;
  root.querySelector('small')!.textContent = `${visit.source ?? 'Lift Plaza'} · Untimed`;
  root.querySelector('[data-plaza-time]')!.textContent = visit.time;
  root.querySelector('[data-plaza-lift]')!.textContent = `Take the lift to ${visit.chairTrail}`;
  root.querySelector('[data-plaza-sign="chair"] span')!.textContent = `${visit.chairTrail} →`;

  const pose = { ...visit.pose };
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const maxSpeed = reduced ? 3.2 : 5.6;
  if (visit.resume || reduced) pose.speed = 0;
  // Coast down the middle of the apron from the actual finish pose without touching the ranked bike.
  const coastStart = pose.x, coastDistance = Math.max(1, visit.finishX + LIFT_PLAZA_LAYOUT.stop - coastStart);
  const coastBrake = pose.speed ** 2 / (2 * coastDistance);
  let coasting = pose.speed > 0, coastLine = coasting;
  let first = true;
  const events = new AbortController();
  const options = { signal: events.signal };
  const capturing = { ...options, capture: true };
  const keys = new Map<string, string>();
  const fingers = new Set<string>();
  let escapePressed = false;
  let assist: { code: string; seconds: number } | undefined;
  const trailMap = bindTrailMap(root, root.querySelector<HTMLButtonElement>('[data-trail-map-trigger]')!, 'plaza', {
    signal: events.signal,
    pause: clearControls,
    accept: event => !visit.paused?.() && visit.guard?.(event) !== false,
  });

  function nearDestination() {
    return destinations.find(dock => (pose.x - visit.finishX - dock.x) ** 2 + (pose.d - dock.d) ** 2 <= DOCK_RADIUS ** 2);
  }

  function publish(): void {
    const { dataset } = root;
    dataset.plazaX = String(pose.x);
    dataset.plazaD = String(pose.d);
    dataset.plazaYaw = String(pose.yaw);
    dataset.plazaSpeed = String(pose.speed);
    const dock = nearDestination();
    const stopped = pose.speed === 0;
    destination.hidden = !dock || !stopped;
    if (dock && stopped && destination.textContent !== dock.action) destination.textContent = dock.action;
    const note = !dock ? 'Village left, chair right. Stop to enter.' : stopped ? `Stopped at the ${dock.name}.` : `Brake at the ${dock.name}.`;
    if (status.textContent !== note) status.textContent = note;
  }

  function held(code: Control): boolean {
    if (fingers.has(code) || assist?.code === code) return true;
    for (const control of keys.values()) if (control === code) return true;
    return false;
  }

  function tick(dt: number): boolean {
    if (events.signal.aborted || trailMap.open || visit.paused?.()) return false;
    dt = Math.max(0, Math.min(dt, .05));
    const { x, d, yaw, speed } = pose;
    const ride = held('ride'), brake = held('brake');
    const steer = Number(held('right')) - Number(held('left'));
    if (assist && (assist.seconds -= dt) <= 0) assist = undefined;
    if (steer || brake) coastLine = false;
    const decel = coasting ? (brake ? Math.max(18, coastBrake * 1.8) : coastBrake) : brake ? 18 : ride ? 0 : 8;
    if (decel) pose.speed = Math.max(0, speed - decel * dt);
    else if (ride) pose.speed = Math.min(maxSpeed, speed + 5 * dt);
    const turn = steer * (reduced ? 1.15 : 1.65) * dt / (1 + Math.max(0, speed - maxSpeed) / maxSpeed);
    const nextYaw = yaw + turn;
    pose.yaw = nextYaw > Math.PI ? nextYaw - 2 * Math.PI : nextYaw <= -Math.PI ? nextYaw + 2 * Math.PI : nextYaw;
    const movingFor = decel ? Math.min(dt, speed / decel) : dt;
    const distance = (speed + pose.speed) * .5 * movingFor;
    if (distance && coasting && coastLine) {
      pose.x = pose.speed ? Math.min(coastStart + coastDistance, x + distance) : coastStart + coastDistance;
      const u = (pose.x - coastStart) / coastDistance;
      const align = u * u * (3 - 2 * u);
      pose.d = visit.pose.d * (1 - align);
      pose.yaw = visit.pose.yaw * (1 - align);
    } else if (distance) {
      pose.d = Math.max(-LIFT_PLAZA_LAYOUT.width, Math.min(LIFT_PLAZA_LAYOUT.width, d + Math.sin(yaw + turn / 2) * distance));
      // The lane extends farther down the middle than beside the signs, where the stop bays end.
      const bay = Math.max(0, Math.min(1, (Math.abs(pose.d) - 2) / 2));
      const end = visit.finishX + LIFT_PLAZA_LAYOUT.end - 3 * bay;
      pose.x = Math.max(visit.finishX, Math.min(end, x + Math.cos(yaw + turn / 2) * distance));
      if (pose.x === x && pose.d === d) pose.speed = 0;
    }
    if (pose.speed === 0) coasting = false;
    const changed = x !== pose.x || d !== pose.d || yaw !== pose.yaw || speed !== pose.speed;
    if (changed) publish();
    const draw = first || changed;
    first = false;
    return draw;
  }

  function onClick(selector: string, action: (event: MouseEvent) => void): void {
    root.querySelector(selector)!.addEventListener('click', event => {
      if (!(event instanceof MouseEvent) || visit.paused?.() || visit.guard?.(event) === false) return;
      clearControls();
      action(event);
    }, options);
  }
  onClick('[data-plaza-again]', visit.again);
  onClick('[data-plaza-lift]', visit.chair);
  onClick('[data-plaza-details]', event => visit.details({ ...pose }, event));
  if (visit.retry) {
    root.querySelector('[data-plaza-nudge]')!.textContent = visit.retry.note;
    root.querySelector('[data-plaza-retry]')!.textContent = visit.retry.label;
    onClick('[data-plaza-retry]', visit.retry.action);
  }
  onClick('[data-plaza-destination]', event => {
    const dock = nearDestination();
    if (dock && pose.speed === 0) visit[dock.id](event);
  });

  const clearHolds = bindHoldButtons(root, (control, active) => {
    if (active) fingers.add(control);
    else fingers.delete(control);
  }, events.signal);
  // Assistive clicks have no held pointer or key. Give them a short input of their own.
  root.addEventListener('click', event => {
    const button = (event.target as Element).closest<HTMLButtonElement>('button[data-hold]');
    if (event.detail === 0 && button) assist = { code: button.dataset.hold!, seconds: .24 };
  }, options);

  function clearControls(): void {
    keys.clear();
    escapePressed = false;
    assist = undefined;
    clearHolds();
  }

  window.addEventListener('keydown', event => {
    if (trailMap.handleKey(event) || visit.paused?.() || event.altKey || event.metaKey || event.ctrlKey) return;
    event.stopImmediatePropagation();
    if (event.code === 'KeyR') {
      event.preventDefault();
      if (!event.repeat) again.click();
      return;
    }
    if (event.code === 'Escape') {
      event.preventDefault();
      if (!event.repeat) escapePressed = true;
      return;
    }
    const focused = document.activeElement;
    const buttonActivation = (event.code === 'Space' || event.code === 'Enter') && focused instanceof HTMLButtonElement;
    const control = buttonActivation ? focused.dataset.hold : bindings[event.code];
    if (!control) return;
    event.preventDefault();
    if (!event.repeat) keys.set(event.code, control);
  }, capturing);
  window.addEventListener('keyup', event => {
    if (trailMap.handleKey(event) || visit.paused?.()) return;
    event.stopImmediatePropagation();
    if (event.code === 'Escape' && escapePressed) {
      event.preventDefault();
      clearControls();
      visit.details({ ...pose });
    } else if (keys.delete(event.code)) event.preventDefault();
  }, capturing);
  window.addEventListener('blur', clearControls, options);
  document.addEventListener('visibilitychange', () => { if (document.hidden) clearControls(); }, options);

  publish();
  host.append(root);
  heading.focus({ preventScroll: true });
  return { pose, tick, dispose() { clearControls(); events.abort(); root.remove(); } };
}
