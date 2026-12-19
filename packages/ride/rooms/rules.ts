import type { Heat, Member, RoomState } from './wire.ts';

/** Include the winner until the next match. Letters are cumulative even as old heats expire. */
export function bikeBoard(history: readonly Heat[]): Map<string, string> {
  return new Map(Object.entries(history.at(-1)?.letters ?? {}));
}

export function startHeat(state: RoomState, now: number): Heat | undefined {
  const last = state.history.at(-1);
  // Snapshot the field: changing role after a heat must not rewrite a past result.
  const entrants: Member[] = state.members.filter(m => m.role === 'ride').map(m => ({ ...m }));
  let riders = entrants;
  let leader = entrants[0];
  let letters: Record<string, string> | undefined;
  if (state.config.mode === 'bike') {
    if (entrants.length < 2) return;
    const board = bikeBoard(state.history);
    const continuing = entrants.filter(m => board.has(m.id) && board.get(m.id) !== 'BIKE');
    if (continuing.length < 2) board.clear();
    riders = entrants.filter(m => board.get(m.id) !== 'BIKE');
    // Watching for one round doesn't erase an eliminated player's letters.
    letters = Object.fromEntries(state.members.filter(m => m.role === 'ride' || board.has(m.id)).map(m => [m.id, board.get(m.id) ?? '']));
    const previous = entrants.findIndex(m => m.id === last?.leader);
    // Rotate in lobby order even if the previous caller was just knocked out.
    for (let i = 1; i <= entrants.length; i++) {
      const next = entrants[(previous + i) % entrants.length]!;
      if (letters[next.id] !== 'BIKE') { leader = next; break; }
    }
  }
  if (!leader) return;
  return { ...state.config, id: (last?.id ?? 0) + 1, startAt: now + 4000, leader: leader.id,
    riders, letters, tricks: [], results: [] };
}

export function endHeat(state: RoomState, heat: Heat): void {
  if (heat.letters) {
    const call = heat.tricks.find(t => t.id === heat.leader)?.move;
    for (const { id } of heat.riders) {
      const missed = call ? heat.tricks.find(t => t.id === id)?.move !== call : id === heat.leader;
      if (missed) heat.letters[id] = 'BIKE'.slice(0, heat.letters[id]!.length + 1);
    }
  }
  if (heat.mode !== 'bike' && heat.mode !== 'sync') heat.tricks = [];
  state.history.push(heat);
  if (state.history.length > 24) state.history.shift();
  delete state.heat;
}
