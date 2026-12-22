// `lock` is missing from TypeScript's DOM types, and from every browser on iOS.
type Orientation = ScreenOrientation & { lock?(to: 'landscape'): Promise<void> };

const phone = matchMedia('(hover: none) and (pointer: coarse)');
const installed = matchMedia('(display-mode: fullscreen)');

/** A browser tab on iPhone or iPad: only a Home Screen launch can hide the browser there. */
export const needsHomeScreen = 'standalone' in navigator && navigator.standalone === false;

async function enter() {
  const orientation = screen.orientation as Orientation | undefined;
  if (!orientation?.lock || document.fullscreenElement || installed.matches) return;
  try {
    await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    await orientation.lock('landscape');
  } catch {
    // The browser may refuse either one. The ride works in a tab and in portrait too.
  }
}

/**
 * Fill a phone's screen with the game, sideways. Browsers only allow this from a tap, so any tap
 * during a ride does it, which also brings it back after an accidental swipe out.
 */
export function mountGameMode(riding: () => boolean) {
  // Buttons start the ride in their own handlers, before the click bubbles up to here.
  addEventListener('click', () => { if (phone.matches && riding()) void enter(); });
}
