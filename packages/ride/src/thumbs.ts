import { bindHoldButtons } from './hold-buttons.ts';
import type { Keys } from './input.ts';
import './thumbs.css';

export function mountThumbs(keys: Keys, restart: () => void, leave: () => void) {
  const touch = matchMedia('(any-pointer: coarse)');
  const root = document.createElement('div');
  root.id = 'thumbs';
  root.hidden = true;
  root.innerHTML = `<div><button data-hold="KeyA" aria-label="Steer left">L</button><button data-hold="KeyD" aria-label="Steer right">R</button></div>
    <div><button data-hold="KeyS">Brake</button><button data-hold="Space">Crouch</button>
      <button data-hold="ShiftLeft" aria-label="Sprint" aria-description="Hold to sprint">Sprint<small>Hold</small></button></div>
    <nav><button data-retry>Retry</button><button data-exit aria-label="Leave ride">Exit</button></nav>`;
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
