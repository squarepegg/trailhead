import type { Controls } from './bike.ts';
import { bindHoldButtons } from './hold-buttons.ts';
import type { Keys } from './input.ts';
import './thumbs.css';

export function mountThumbs(keys: Keys, restart: () => void, leave: () => void) {
  const touch = matchMedia('(any-pointer: coarse)');
  const root = document.createElement('div');
  root.id = 'thumbs';
  root.hidden = true;
  root.innerHTML = `<div class="thumb-pad" role="group" aria-label="Steer and pitch">
      <span aria-hidden="true">▲</span><span aria-hidden="true">◀</span>
      <span aria-hidden="true">▶</span><span aria-hidden="true">▼</span><i></i>
    </div>
    <nav aria-label="Ride menu"><button data-retry>Retry</button><button data-exit aria-label="Leave ride">Exit</button></nav>
    <div class="thumb-actions" role="group" aria-label="Ride and tricks">
      <button class="thumb-trick" data-hold="KeyZ">Whip</button>
      <button class="thumb-trick" data-hold="KeyX">Barspin</button>
      <button class="thumb-trick" data-hold="KeyT" aria-label="Tabletop" aria-description="Hold in the air, release before landing">Table</button>
      <button data-hold="KeyS">Brake</button><button data-hold="Space">Crouch</button>
      <button data-hold="ShiftLeft" aria-description="Hold to sprint">Sprint</button>
    </div>`;
  const pad = root.querySelector<HTMLElement>('.thumb-pad')!;
  const knob = pad.querySelector('i')!;
  const clearButtons = bindHoldButtons(root, (code, held) => held ? keys.down(code) : keys.up(code));
  let stickId: number | undefined, centerX = 0, centerY = 0, radius = 1;
  let steer = 0, lean: Controls['lean'] = 0;

  function clearStick() {
    const id = stickId;
    if (id === undefined) return;
    stickId = undefined;
    steer = lean = 0;
    knob.style.translate = '';
    pad.classList.remove('held');
    if (pad.hasPointerCapture(id)) pad.releasePointerCapture(id);
  }
  function move(event: PointerEvent) {
    if (event.pointerId !== stickId) return;
    const x = (event.clientX - centerX) / radius;
    const y = (event.clientY - centerY) / radius;
    // Quiet around centre, progressive through a berm, full lock before the rim.
    const travel = Math.min(1, Math.max(0, (Math.abs(x) - .12) / .53));
    steer = Math.sign(x) * travel * (.65 + .35 * travel);
    // Pitch needs deliberate vertical travel; a diagonal can still steer and pitch together.
    lean = Math.abs(y) >= .43 && Math.abs(y) >= Math.abs(x) * .7 ? y < 0 ? -1 : 1 : 0;
    const scale = radius * .62 / Math.max(1, Math.hypot(x, y));
    knob.style.translate = `${x * scale}px ${y * scale}px`;
  }

  pad.addEventListener('pointerdown', event => {
    event.preventDefault();
    if (stickId !== undefined || event.button !== 0) return;
    const bounds = pad.getBoundingClientRect();
    radius = bounds.width / 2;
    centerX = bounds.left + radius;
    centerY = bounds.top + radius;
    pad.setPointerCapture(event.pointerId);
    stickId = event.pointerId;
    pad.classList.add('held');
    move(event);
  });
  pad.addEventListener('pointermove', move);
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
    pad.addEventListener(type, event => { if (event.pointerId === stickId) clearStick(); });
  }
  pad.addEventListener('contextmenu', event => event.preventDefault());
  window.addEventListener('blur', clearStick);
  window.addEventListener('resize', clearStick);
  document.addEventListener('visibilitychange', () => { if (document.hidden) clearStick(); });

  root.querySelector<HTMLButtonElement>('[data-retry]')!.onclick = () => {
    clearStick();
    clearButtons();
    restart();
  };
  root.querySelector<HTMLButtonElement>('[data-exit]')!.onclick = leave;
  document.body.append(root);
  return {
    show(active: boolean) {
      const hide = !active || !touch.matches;
      if (root.hidden === hide) return;
      root.hidden = hide;
      if (hide) {
        clearStick();
        clearButtons();
      }
    },
    apply(input: Controls) {
      if (steer && !input.steer) input.steer = steer;
      if (lean && !input.lean) input.lean = lean;
      return input;
    },
  };
}
