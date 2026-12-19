import { expect, test } from 'vitest';
import { apply, lobby } from './actions.ts';
import { bikeBoard } from './rules.ts';
import type { Member } from './wire.ts';

test('BIKE charges the first mismatch or a missed call, then rotates past eliminated riders even after history expires', () => {
  const state = lobby();
  const host: Member = { id: 'A', name: 'Alex', role: 'ride' };
  state.host = host.id;
  state.members = [host, ...['B', 'C'].map(id => ({ id, name: id, role: 'ride' as const }))];
  apply(state, host, { type: 'config', config: { ...state.config, mode: 'bike', trail: 'bike' } }, 0);
  function play(misses: string[]) {
    apply(state, host, { type: 'start' }, 0);
    const heat = state.heat!;
    const call = !misses.includes(heat.leader);
    if (call) {
      for (const rider of heat.riders) {
        const moves = misses.includes(rider.id) ? ['WHIP', 'BARSPIN'] : ['BARSPIN'];
        for (const move of moves) apply(state, rider, { type: 'trick', heat: heat.id,
          trick: { move, x: 40, time: 3.2 } }, heat.startAt + 3200);
      }
    }
    apply(state, host, { type: 'end', heat: heat.id }, heat.startAt + 5000);
    return heat;
  }
  for (let i = 0; i < 4; i++) {
    const heat = play(['B']);
    expect(heat.leader).toBe('ABCA'[i]);
    expect(Object.fromEntries(bikeBoard(state.history))).toEqual({ A: '', B: 'BIKE'.slice(0, i + 1), C: '' });
  }
  for (let i = 0; i < 26; i++) {
    const heat = play([]);
    expect(heat.leader).toBe(i % 2 === 0 ? 'C' : 'A');
    expect(heat.riders.map(r => r.id)).toEqual(['A', 'C']);
  }
  expect(state.history.map(h => h.id)).toEqual(Array.from({ length: 24 }, (_, i) => i + 7));
  for (let i = 0; i < 4; i++) play(['C']);
  expect(Object.fromEntries(bikeBoard(state.history))).toEqual({ A: '', B: 'BIKE', C: 'BIKE' });
  const next = play([]);
  expect(next.riders.map(r => r.id)).toEqual(['A', 'B', 'C']);
  expect(next.letters).toEqual({ A: '', B: '', C: '' });
});
