export type RideQuality = 'auto' | 'low' | 'high';

const KEY = 'trailhead.ride2.quality';

function saved(): RideQuality {
  try {
    const value = globalThis.localStorage?.getItem(KEY);
    if (value === 'low' || value === 'high') return value;
  } catch { /* Storage can be unavailable in an embed. */ }
  return 'auto';
}

// A shared link can request a different budget without replacing this rider's preference.
const query = new URLSearchParams(globalThis.location?.search).get('q');
let current = (query === 'low' || query === 'high' ? query : undefined) ?? saved();

export function rideQuality(): RideQuality {
  return current;
}

export function setRideQuality(value: RideQuality): void {
  current = value;
  try { globalThis.localStorage?.setItem(KEY, value); }
  catch { /* The setting still carries through the current page's surfaces. */ }
}

export function lowPowerRide(): boolean {
  return current === 'low';
}
