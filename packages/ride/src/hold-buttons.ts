/** Keep a button held until its last finger lifts, even if the finger slides off it. */
export function bindHoldButtons(root: HTMLElement, change: (code: string, held: boolean) => void, signal?: AbortSignal): () => void {
  const pressed = new Map<number, HTMLButtonElement>();
  const options = { signal };
  function release(id: number) {
    const button = pressed.get(id);
    if (!button) return;
    pressed.delete(id);
    for (const other of pressed.values()) if (other === button) return;
    button.classList.remove('held');
    change(button.dataset.hold!, false);
  }
  function clear() {
    for (const id of pressed.keys()) release(id);
  }

  root.addEventListener('pointerdown', event => {
    const button = (event.target as Element).closest<HTMLButtonElement>('button[data-hold]');
    if (!button || event.button !== 0) return;
    // Don't let a game press turn into selection or a native long-press gesture.
    event.preventDefault();
    button.setPointerCapture(event.pointerId);
    pressed.set(event.pointerId, button);
    if (!button.classList.contains('held')) {
      button.classList.add('held');
      change(button.dataset.hold!, true);
    }
  }, options);
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
    root.addEventListener(type, event => release(event.pointerId), options);
  }
  root.addEventListener('contextmenu', event => {
    if ((event.target as Element).closest('button')) event.preventDefault();
  }, options);
  window.addEventListener('blur', clear, options);
  document.addEventListener('visibilitychange', () => { if (document.hidden) clear(); }, options);
  return clear;
}
