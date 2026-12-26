/** A browser tab on iPhone or iPad: only a Home Screen launch can hide the browser there. */
export const needsHomeScreen = typeof navigator !== 'undefined' && 'standalone' in navigator && navigator.standalone === false;

/** Only this control can enter fullscreen. The rider keeps their chosen orientation. */
export function bindFullscreen(button: HTMLButtonElement): (() => void) | undefined {
  if (!document.fullscreenEnabled || matchMedia('(display-mode: fullscreen)').matches) return;
  const root = document.documentElement;
  let pending = false;
  const update = () => {
    button.setAttribute('aria-pressed', String(document.fullscreenElement === root));
  };
  async function setFullscreen(enter: boolean) {
    if (pending) return;
    pending = true;
    try {
      if (enter) await root.requestFullscreen({ navigationUI: 'hide' });
      // The ride can end while the browser is still granting the request.
      if ((!enter || button.closest('[hidden]')) && document.fullscreenElement === root) await document.exitFullscreen();
    } catch {
      // A browser or embed can refuse the request; continue riding in the tab.
    } finally {
      pending = false;
    }
  }
  document.addEventListener('fullscreenchange', update);
  button.addEventListener('keydown', event => {
    if (event.code === 'Enter' || event.code === 'Space') event.stopPropagation();
  });
  button.addEventListener('click', event => {
    if (event.detail > 0) button.blur(); // A tap should not capture the rider's next keyboard input.
    void setFullscreen(document.fullscreenElement !== root);
  });
  update();
  button.hidden = false;
  return () => { if (document.fullscreenElement === root) void setFullscreen(false); };
}
