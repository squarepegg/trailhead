import type { Controls } from './bike.ts';
import { bindFullscreen } from './game-mode.ts';
import { bindHoldButtons } from './hold-buttons.ts';
import type { Keys } from './input.ts';
import './thumbs.css';

/** What a shared button does now: its key, label and full name. */
type Move = readonly [code: string, label: string, name: string];
const SPRINT: Move = ['ShiftLeft', 'Sprint', 'Sprint'], BRAKE: Move = ['KeyS', 'Brake', 'Brake'];
const WHIP: Move = ['KeyZ', 'Whip', 'Whip'], BARSPIN: Move = ['KeyX', 'Barspin', 'Barspin'];
const TABLE: Move = ['KeyT', 'Table', 'Tabletop'];

const touch = globalThis.matchMedia?.('(any-pointer: coarse)');

export function hasRideTouch(): boolean {
  return touch?.matches ?? false;
}

/** The same advice in the words on the buttons. A phone has no Space, X or T. */
export function touchWords(text: string): string {
  if (!hasRideTouch()) return text;
  return text.replace('X barspin · hold T tabletop', 'Barspin or Table')
    .replace(/\bSpace\b/g, 'Crouch')
    .replace('S BRAKE', 'BRAKE')
    .replace('A TO CATCH', 'STEER LEFT TO CATCH')
    .replace('D TO CATCH', 'STEER RIGHT TO CATCH');
}

export function choiceRetryLabel(name: string): string {
  return `Retry section: ${name}`;
}

export function mountThumbs(keys: Keys, restart: () => void, leave: () => void, switchView: () => void, retrySection: () => void) {
  const root = document.createElement('div');
  root.id = 'thumbs';
  root.hidden = true;
  root.innerHTML = `<div class="thumb-pad" role="group" aria-label="Steer and pitch">
      <span aria-hidden="true">▲</span><span aria-hidden="true">◀</span>
      <span aria-hidden="true">▶</span><span aria-hidden="true">▼</span><i></i>
    </div>
    <nav aria-label="Ride menu"><button data-retry>Retry</button><button data-exit aria-label="Leave ride">Exit</button>
      <button data-view aria-label="First-person view" aria-pressed="false">POV</button>
      <button data-fullscreen hidden>Full screen</button>
      <button data-section-retry hidden></button></nav>
    <div class="thumb-actions" role="group" aria-label="Ride and tricks">
      <button data-upper></button><button data-side></button><button data-hold="Space">Crouch</button>
    </div>`;
  const upper = root.querySelector<HTMLButtonElement>('[data-upper]')!, side = root.querySelector<HTMLButtonElement>('[data-side]')!;
  const view = root.querySelector<HTMLButtonElement>('[data-view]')!, load = root.querySelector<HTMLButtonElement>('[data-hold="Space"]')!;
  const retryLap = root.querySelector<HTMLButtonElement>('[data-retry]')!;
  const section = root.querySelector<HTMLButtonElement>('[data-section-retry]')!;
  let shownSection: string | undefined;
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

  function retry(action: () => void) {
    return () => {
      clearStick();
      clearButtons();
      action();
    };
  }
  retryLap.onclick = retry(restart);
  section.onclick = retry(retrySection);
  root.querySelector<HTMLButtonElement>('[data-exit]')!.onclick = leave;
  view.onclick = switchView;
  const leaveFullscreen = bindFullscreen(root.querySelector<HTMLButtonElement>('[data-fullscreen]')!);

  function assign(button: HTMLButtonElement, move: Move) {
    // A held button keeps its job until it is let go, so a sprint off a lip never turns into a trick.
    if (button.dataset.hold === move[0] || button.classList.contains('held')) return;
    button.dataset.hold = move[0];
    button.textContent = move[1];
    button.ariaLabel = move[2];
    button.classList.toggle('thumb-trick', move !== SPRINT && move !== BRAKE);
  }
  document.body.append(root);
  return {
    /** `air`: high enough to trick, so Sprint and Brake give their places to the tricks.
     * `pop`: the bike rides low by itself, so the big button only loads a jump. */
    show(active: boolean, air: boolean, firstPerson: boolean, pop: boolean, sectionName: string | undefined, sectionOnly: boolean) {
      const hide = !active || !hasRideTouch();
      if (!hide) {
        // A whip needs a side to go to; with the stick centred the same button spins the bars.
        assign(upper, !air ? SPRINT : Math.abs(steer) > .3 ? WHIP : BARSPIN);
        assign(side, air ? TABLE : BRAKE);
        const pressed = String(firstPerson);
        if (view.ariaPressed !== pressed) view.ariaPressed = pressed;
        const label = pop ? 'Pop' : 'Crouch';
        if (load.textContent !== label) load.textContent = label;
        if (retryLap.hidden !== sectionOnly) retryLap.hidden = sectionOnly;
        if (shownSection !== sectionName) {
          shownSection = sectionName;
          section.hidden = sectionName === undefined;
          if (sectionName !== undefined) section.textContent = choiceRetryLabel(sectionName);
        }
      }
      if (root.hidden === hide) return;
      root.hidden = hide;
      if (hide) {
        leaveFullscreen?.();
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
