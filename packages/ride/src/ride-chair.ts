import { LIFT_LANDMARKS, LIFT_PLAZA, LIFT_SUMMIT, LIFT_TRAIL_NAMES } from '@viz/core';
import { CHAIR_LOOKOUT, mountChairVista, type ChairVista } from './chair-vista.ts';
import type { Course } from './course.ts';
import './ride-chair.css';

const TRIP_MS = 10_000;
const flags = LIFT_LANDMARKS.trailhead, table = LIFT_LANDMARKS['a-line-rush'];

/** The result desk stays underneath: cancelling the chair doesn't recreate or mutate a run. */
export function rideChair(courses: () => { trailhead: Course; aLine: Course }, close: () => void,
    arrive: (event?: MouseEvent) => void, accept: (event: MouseEvent) => boolean): void {
  const dialog = document.createElement('dialog');
  dialog.className = 'chair-trip';
  dialog.setAttribute('aria-label', `Chair to ${LIFT_SUMMIT}`);
  dialog.innerHTML = `<div class="chair-vista" aria-hidden="true"></div>
    <header><small>${LIFT_PLAZA} → ${LIFT_SUMMIT}</small><h2>Chair to ${LIFT_SUMMIT}</h2>
      <p data-chair-status role="status">Leaving the plaza</p>
      <progress aria-label="Chair progress" max="1" value="0"></progress>
    </header>
    <div class="chair-landmarks" data-chair-landmark hidden>
      <p><strong>${flags.name}</strong><span>${LIFT_TRAIL_NAMES.trailhead} · left at Summit</span></p>
      <p><strong>${table.name}</strong><span>${LIFT_TRAIL_NAMES['a-line-rush']} · right at Summit</span></p>
    </div>
    <footer><button type="button" data-chair-back>Back to ${LIFT_PLAZA}</button>
      <button type="button" data-chair-skip autofocus>Skip to ${LIFT_SUMMIT}</button></footer>`;
  const status = dialog.querySelector('[data-chair-status]')!;
  const landmarks = dialog.querySelector<HTMLElement>('[data-chair-landmark]')!;
  const progress = dialog.querySelector('progress')!;
  let frame = 0, done = false;
  let vista: ChairVista | undefined;
  const events = new AbortController();
  function finish(takeChair: boolean, event?: MouseEvent) {
    if (done) return;
    done = true;
    cancelAnimationFrame(frame);
    events.abort();
    vista?.dispose();
    dialog.close();
    dialog.remove();
    close();
    if (takeChair) arrive(event);
  }
  dialog.querySelector<HTMLButtonElement>('[data-chair-back]')!.onclick = event => {
    if (accept(event)) finish(false);
  };
  dialog.querySelector<HTMLButtonElement>('[data-chair-skip]')!.onclick = event => {
    if (accept(event)) finish(true, event);
  };
  dialog.oncancel = event => { event.preventDefault(); finish(false); };
  document.body.append(dialog);
  dialog.showModal();

  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    status.textContent = 'Motion off · choose Skip to Summit when ready';
    landmarks.hidden = false;
    progress.hidden = true;
    return;
  }
  try {
    vista = mountChairVista(dialog.querySelector('.chair-vista')!, courses());
  } catch (error) {
    console.warn('Chair view unavailable', error);
    status.textContent = 'Chair view unavailable · Skip to Summit';
    landmarks.hidden = false;
    progress.hidden = true;
    return;
  }

  let elapsed = 0, last = performance.now();
  document.addEventListener('visibilitychange', () => { last = performance.now(); }, { signal: events.signal });
  function tick(now: number) {
    if (done) return;
    if (!document.hidden) elapsed += Math.max(0, now - last);
    last = now;
    if (elapsed >= TRIP_MS) return finish(true);
    const fraction = elapsed / TRIP_MS;
    progress.value = fraction;
    const looking = fraction >= CHAIR_LOOKOUT.start && fraction < CHAIR_LOOKOUT.end;
    const phase = fraction >= CHAIR_LOOKOUT.end ? 'Arriving at Summit' : looking ? 'Look down at the two trails' :
      fraction >= .23 ? 'Above the valley' : 'Leaving the plaza';
    if (status.textContent !== phase) status.textContent = phase;
    landmarks.hidden = !looking;
    vista!.render(fraction);
    frame = requestAnimationFrame(tick);
  }
  frame = requestAnimationFrame(tick);
}
