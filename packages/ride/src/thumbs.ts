import { bindHoldButtons } from './hold-buttons.ts';
import type { Keys } from './input.ts';
import './thumbs.css';

export function mountThumbs(keys: Keys, restart: () => void, leave: () => void) {
  const touch = matchMedia('(any-pointer: coarse)');
  const root = document.createElement('div');
  root.id = 'thumbs';
  root.hidden = true;
  root.innerHTML = `<div class="thumb-steer" role="group" aria-label="Steer and pitch">
      <button class="thumb-air" data-hold="ArrowLeft" aria-label="Nose up">Nose ↑</button>
      <button class="thumb-air" data-hold="ArrowRight" aria-label="Nose down">Nose ↓</button>
      <button data-hold="KeyA" aria-label="Steer left">L</button><button data-hold="KeyD" aria-label="Steer right">R</button>
    </div>
    <div class="thumb-actions" role="group" aria-label="Ride and tricks">
      <nav><button data-retry>Retry</button><button data-exit aria-label="Leave ride">Exit</button></nav>
      <button class="thumb-air" data-hold="KeyZ">Whip</button>
      <button class="thumb-air" data-hold="KeyX">Barspin</button>
      <button class="thumb-air" data-hold="KeyT" aria-label="Tabletop" aria-description="Hold in the air, release before landing">Table</button>
      <button data-hold="KeyS">Brake</button><button data-hold="Space">Crouch</button>
      <button data-hold="ShiftLeft" aria-label="Sprint" aria-description="Hold to sprint">Sprint<small>Hold</small></button>
    </div>`;
  const clear = bindHoldButtons(root, (code, held) => held ? keys.down(code) : keys.up(code));
  root.querySelector<HTMLButtonElement>('[data-retry]')!.onclick = restart;
  root.querySelector<HTMLButtonElement>('[data-exit]')!.onclick = leave;
  document.body.append(root);
  return (active: boolean) => {
    const hide = !active || !touch.matches;
    if (root.hidden === hide) return;
    root.hidden = hide;
    if (hide) clear();
  };
}
