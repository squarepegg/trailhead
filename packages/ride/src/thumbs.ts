import type { Keys } from './input.ts';
import './thumbs.css';

/** Each finger owns its key until capture ends, even when it slides off the control. */
export function mountThumbs(keys: Keys, restart: () => void, leave: () => void) {
  const touch = matchMedia('(any-pointer: coarse)');
  const root = document.createElement('div');
  root.id = 'thumbs';
  root.hidden = true;
  root.innerHTML = `<div><button data-key="KeyA" aria-label="Steer left">L</button><button data-key="KeyD" aria-label="Steer right">R</button></div>
    <div><button data-key="KeyS">Brake</button><button data-key="Space">Crouch</button>
      <button data-key="ShiftLeft" aria-label="Sprint" aria-description="Hold to sprint">Sprint<small>Hold</small></button></div>
    <nav><button data-retry>Retry</button><button data-exit aria-label="Leave ride">Exit</button></nav>`;
  const pressed = new Map<number, HTMLButtonElement>();
  function release(id: number) {
    const b = pressed.get(id);
    if (!b) return;
    pressed.delete(id);
    for (const other of pressed.values()) if (other === b) return;
    b.classList.remove('held');
    keys.up(b.dataset.key!);
  }
  for (const b of root.querySelectorAll<HTMLButtonElement>('[data-key]')) {
    b.onpointerdown = e => {
      e.preventDefault();
      b.setPointerCapture(e.pointerId);
      pressed.set(e.pointerId,b);
      b.classList.add('held');
      keys.down(b.dataset.key!);
    };
    b.onlostpointercapture = e => release(e.pointerId);
    b.oncontextmenu = e => e.preventDefault();
  }
  root.querySelector<HTMLButtonElement>('[data-retry]')!.onclick = restart;
  root.querySelector<HTMLButtonElement>('[data-exit]')!.onclick = leave;
  document.body.append(root);
  return (active: boolean) => {
    const hide = !active || !touch.matches;
    if (root.hidden === hide) return;
    root.hidden = hide;
    if (hide) for (const id of pressed.keys()) release(id);
  };
}
