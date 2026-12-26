import { liftMap, type LiftPlace } from '@viz/core';
import './trail-map-panel.css';

export function bindTrailMap(host: HTMLElement, trigger: HTMLButtonElement, place: LiftPlace, options: {
  signal: AbortSignal;
  pause: () => void;
  resume?: () => void;
  accept?: (event: MouseEvent) => boolean;
}) {
  let panel: HTMLDialogElement | undefined;
  const held = new Set<string>();

  function close(): void {
    if (!panel?.open) return;
    panel.close();
    trigger.focus({ preventScroll: true });
    options.resume?.();
  }

  trigger.addEventListener('click', event => {
    event.stopPropagation();
    if (options.accept?.(event) === false) return;
    if (!panel) {
      panel = document.createElement('dialog');
      panel.className = 'trail-map-panel';
      panel.setAttribute('aria-label', 'Trail map');
      panel.innerHTML = `<div class="trail-map-heading"><h2>Trail map</h2>
        <button type="button" class="trail-map-close" autofocus>Close map</button></div>
        ${liftMap(place)}
        <p>Blue bench starts below Summit. Choose streaming-ops on Your Mountain to drop in.</p>`;
      panel.querySelector('button')!.addEventListener('click', close);
      panel.addEventListener('click', event => event.stopPropagation());
      panel.addEventListener('cancel', event => { event.preventDefault(); event.stopPropagation(); close(); });
      host.append(panel);
    }
    panel.showModal();
    options.pause();
  }, { signal: options.signal });

  options.signal.addEventListener('abort', () => { panel?.close(); panel?.remove(); }, { once: true });

  return {
    get open() { return panel?.open ?? false; },
    // The scene owns the window's capture listeners. Keep button activation and Tab native but
    // swallow scene shortcuts; close on Escape's release so holding it cannot leave the scene.
    handleKey(event: KeyboardEvent): boolean {
      const press = event.type === 'keydown';
      const downInMap = press ? held.has(event.code) : held.delete(event.code);
      if (!panel?.open) {
        // Don't let a key held through a pointer dismissal re-activate a scene control.
        if (!downInMap || (press && !event.repeat)) {
          if (press) held.delete(event.code);
          return false;
        }
        event.stopImmediatePropagation();
        event.preventDefault();
        return true;
      }
      if (press) held.add(event.code);
      event.stopImmediatePropagation();
      if (event.key === 'Escape' || (event.repeat && (event.code === 'Enter' || event.code === 'Space'))) {
        event.preventDefault();
        if (!press) close();
      }
      return true;
    },
  };
}
