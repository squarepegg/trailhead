import type { Desk } from './activity.ts';
import type { Bank } from './freestyle.ts';
import type { Run } from './run.ts';

const KEY = 'trailhead.ride2.signatures';
const RECENT = 12;
const SAVED = 32;
const TITLE = 32;

type Signature = { line: string; points: number; name: string };
type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** Include earlier jumps only when the tyres actually linked them. Don't
 * stitch together unrelated banks or add the first jump to the ride twice. */
function combination(banks: readonly Bank[], last: Bank): Signature {
  let points = 0;
  const parts: string[] = [];
  let bank: Bank | undefined = last;
  while (bank) {
    points += bank.points;
    parts.push(bank.variants.join(' + ').replaceAll(' + → ', ' → '));
    bank = bank.linked === undefined ? undefined : banks[bank.linked];
  }
  return { line: parts.reverse().join(' / '), points, name: '' };
}

export class StyleBook {
  readonly entries: Signature[] = [];
  #store?: Store;
  get local(): boolean { return !!this.#store; }

  constructor(store?: Store) {
    try {
      this.#store = store ?? globalThis.localStorage;
      const raw = this.#store?.getItem(KEY);
      if (!raw) return;
      const rows: unknown = JSON.parse(raw);
      if (Array.isArray(rows)) for (const row of rows) {
        if (typeof row?.name !== 'string' || row.name.length > TITLE || typeof row.line !== 'string' || !row.line ||
          !Number.isSafeInteger(row.points) || row.points < 1 || this.entries.length >= SAVED + RECENT) continue;
        this.entries.push({ line: row.line, points: row.points, name: row.name });
      }
    } catch (error) {
      if (error instanceof DOMException) this.#store = undefined;
      else if (!(error instanceof SyntaxError)) throw error;
    }
  }

  #save(): void {
    try { this.#store?.setItem(KEY, JSON.stringify(this.entries)); }
    catch (error) {
      if (!(error instanceof DOMException)) throw error;
      this.#store = undefined;
    }
  }

  capture(run: Run): void {
    if (!run.over || run.dead) return;
    let changed = false;
    const banks = run.freestyle.banks;
    for (const bank of banks) {
      if (bank.variants.length < 2 && bank.linked === undefined) continue;
      const combo = combination(banks, bank);
      const index = this.entries.findIndex(s => s.line === combo.line);
      if (index >= 0) {
        const previous = this.entries[index]!;
        combo.name = previous.name;
        combo.points = Math.max(previous.points, combo.points);
        this.entries.splice(index, 1);
      }
      this.entries.unshift(combo);
      changed = true;
    }
    if (!changed) return;
    let recent = 0;
    for (let i = 0; i < this.entries.length; i++) {
      if (!this.entries[i]!.name && ++recent > RECENT) this.entries.splice(i--, 1);
    }
    this.#save();
  }

  name(entry: Signature, value: string): string {
    const name = value.trim();
    if (!name || name.length > TITLE) return `Choose a name up to ${TITLE} characters.`;
    if (this.entries.some(s => s !== entry && s.name.toLowerCase() === name.toLowerCase())) return 'That name already belongs to another combination.';
    if (!entry.name && this.entries.filter(s => s.name).length >= SAVED) return 'Book full. Remove a signature first.';
    entry.name = name;
    this.#save();
    return this.local ? 'Saved in this browser.' : 'Saved for this session only.';
  }

  remove(entry: Signature): void {
    const index = this.entries.indexOf(entry);
    if (index < 0) return;
    this.entries.splice(index, 1);
    this.#save();
  }
}

let book: StyleBook | undefined;
export function rememberStyle(run: Run): void {
  if (run.freestyle.seq) (book ??= new StyleBook()).capture(run);
}

export function stylePanel(desk: Desk): HTMLElement {
  const library = book ??= new StyleBook();
  const panel = document.createElement('div');
  panel.innerHTML = `<h2>Signature book</h2>
    <p>Land two moves in a single jump or link jumps with a manual. Finish the ride, then name the combination here. Your last ${RECENT} unnamed lines stay on the rack.</p>
    <button type="button" class="primary">Ride Style Jam</button> <button type="button">All festivals</button>
    <p role="status"></p><div class="grid"></div>
    <h2>Advanced moves</h2><div class="grid">
      <section><small>Sideways</small><h3>Scrub whip</h3><p>Hold Z + A or D as you rise. The further you lay it over, the lower you fly. Steer the other way to catch it. Right is natural; left rotations and tweaks earn 25% extra.</p></section>
      <section><small>In the air</small><h3>Pose transfers</h3><p>Hold W for no hands, T for tabletop or Y for Superman. After a quarter second, switch directly to another hold. Release at least 0.3 s before landing.</p></section>
      <section><small>Inverted</small><h3>Off-axis & cork</h3><p>Hold ← or → for a flip on a big jump. Bank with A/D through inversion; tap Q while turning over for a cork. Hold a pose upside down for an extension. Dip the nose with E (B after a 180) to match the landing.</p></section>
      <section><small>Front wheel</small><h3>Endo & nose pivot</h3><p>On a fast flat, squeeze E to lift the rear. Steer A/D to swing it round. Centre the bars before releasing E to set it down.</p></section>
      <section><small>Rear wheel</small><h3>Tap & manual link</h3><p>Tap B just as the back tyre touches first, then release. To link a trick to the next jump, lean ← at touchdown and keep the front up until takeoff. Feather B to balance.</p></section>
      <section><small>Flat ground</small><h3>Bunny-hop spins</h3><p>Charge Space on flat dirt, release and hit Q at takeoff. Tap Q twice quickly for a full turn. A half turn lands switch and reverses steering.</p></section>
    </div>`;
  const [jam, festivals] = panel.querySelectorAll('button');
  jam!.onclick = () => desk.ride({ kind: 'jam', trail: 'jam' });
  festivals!.onclick = () => desk.show('festivals');
  const grid = panel.querySelector('.grid')!;
  const status = panel.querySelector('[role=status]')!;
  const draw = (message = '') => {
    status.textContent = message || (!library.local ? 'Storage unavailable. This book lasts for this session only.' : '');
    grid.replaceChildren();
    for (const entry of library.entries) {
      const card = document.createElement('section');
      card.innerHTML = `<small></small><h3></h3><p></p><form><input aria-label="Signature name" maxlength="${TITLE}" placeholder="Name this line" required>
        <button type="submit" class="primary">${entry.name ? 'Rename' : 'Save signature'}</button> <button type="button">Remove</button></form>`;
      card.querySelector('small')!.textContent = `${entry.points} pts · ${entry.name ? 'Signature' : 'Landed'}`;
      card.querySelector('h3')!.textContent = entry.name || 'New combination';
      card.querySelector('p')!.textContent = entry.line;
      const input = card.querySelector('input')!;
      input.value = entry.name;
      card.querySelector('form')!.onsubmit = event => {
        event.preventDefault();
        const message = library.name(entry, input.value);
        if (entry.name === input.value.trim() && entry.name) draw(message);
        else status.textContent = message;
      };
      card.querySelector<HTMLButtonElement>('button[type=button]')!.onclick = () => {
        library.remove(entry);
        draw('Removed from the book.');
      };
      grid.append(card);
    }
  };
  draw();
  return panel;
}
