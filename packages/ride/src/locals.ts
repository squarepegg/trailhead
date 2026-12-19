import type { CREW } from './rivals.ts';

/** Stable simulation role → name printed on a jersey. Never rename a replay opponent. */
export const LOCAL_NAMES: Record<typeof CREW[number]['name'], string> = {
  Racer: 'Inez', Local: 'Kai', Sender: 'Sol', Technician: 'Ren', Stylist: 'Bea',
};

export function localName(role: string): string {
  return Object.hasOwn(LOCAL_NAMES, role) ? LOCAL_NAMES[role as keyof typeof LOCAL_NAMES] : role;
}
