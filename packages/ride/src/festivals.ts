import type { Contest, Desk } from './activity.ts';
import type { Course } from './course.ts';
import type { Bank, Furniture } from './freestyle.ts';
import { localName } from './locals.ts';
import { buildTrail, type TrailBuilder } from './park.ts';
import type { Run } from './run.ts';
import { hit } from './rush.ts';
import { TRICK_KEYS, TRICK_LABEL, type TrickId } from './tricks.ts';

const names: Record<Contest, string> = {
  'best-trick': 'Best Trick', slopestyle: 'Slopestyle', jam: 'Style Jam', bike: 'Game of BIKE',
};
const attempts = { 'best-trick': 5, slopestyle: 2, jam: 1 };
const calls: readonly (readonly TrickId[])[] = [
  ['barspin'], ['kick'], ['whip'], ['kick', 'barspin'], ['whip', 'barspin'],
];
const letters = 'BIKE';

/** The 8 m show jump has a long, steep approach. On the linked line the rider
 * already carries speed, so shorten the drop and give each catch a flat exit. */
function table(t: TrailBuilder, name: string, grade: number, runIn: number, blend: number, angle: number, height: number): void {
  t.section('send', name, () => {
    t.go(-grade, runIn, blend);
    t.chunk(p => hit(p, angle, false, height));
    t.bottom(15);
  });
}

export function contestCourse(kind: Contest): Course {
  const jam = kind === 'jam';
  const furniture: Furniture[] = [];
  const checkpoints = [0];
  const course = buildTrail({
    id: kind, name: names[kind], grade: kind === 'best-trick' ? 'pro' : 'blue',
    about: names[kind], real: null, hue: 292, line: {}, brake: false, downhill: true,
    track: { width: 2.5, shoulder: 1.2, swing: 0 },
    build(t) {
      if (kind === 'best-trick') {
        table(t, 'Grandstand', 1, 15, 24, 1.5, 8);
        return;
      }
      table(t, 'Opening act', 0.78, 15, 18, 1.35, 5);
      if (kind === 'bike') return;
      const plaza = (feature: Furniture['kind']) => {
        const x = t.p.x;
        if (jam) checkpoints.push(x);
        t.section('tech', jam ? 'Pick a line' : feature === 'rail' ? 'Down rail' : 'Balance beam', () => t.go(0, 50));
        if (jam || feature === 'rail') furniture.push({ kind: 'rail', x0: x + 16, x1: x + 32, d: -1 });
        if (jam || feature === 'skinny') furniture.push({ kind: 'skinny', x0: x + 16, x1: x + 36, d: 1 });
      };
      plaza('rail');
      table(t, 'Second wind', 0.74, 14, 18, 1.4, 5);
      plaza('skinny');
      if (jam) {
        table(t, 'Encore', 0.74, 14, 18, 1.4, 5);
        plaza('rail');
      }
      table(t, 'Crowd pleaser', 0.95, 15, 24, 1.5, 8);
    },
  });
  course.activity = { kind, trail: kind };
  course.field = [];
  course.furniture = furniture;
  if (jam) {
    course.checkpoints = checkpoints;
    course.respawn = checkpoints.map(() => 12);
  }
  return course;
}

/** A hop on the approach, deck or run-out isn't a trick off the contest lip. */
function contestJump(run: Run, bank: Bank) {
  return run.course.features.find(f => f.lip !== undefined && bank.takeoffX >= f.x0 &&
    bank.takeoffX <= f.lip + 2 && bank.x > f.lip && bank.x <= f.x1);
}

function judge(run: Run): { score: number; card: string } {
  // Three ramps set amplitude. All five stations grade control and accuracy:
  // skipping one forfeits its marks rather than improving the average.
  const moves = new Set<string>();
  const stations = new Set<number>();
  let points = 0, height = 0, control = 0, accuracy = 0;
  for (const bank of run.freestyle.banks) {
    const crossing = bank.names.includes('GRIND') || bank.names.includes('SKINNY');
    const station = crossing ? bank.x : bank.airTime > 0 ? contestJump(run, bank)?.lip : undefined;
    if (station === undefined || stations.has(station)) continue;
    stations.add(station);
    points += bank.points;
    if (!crossing) height += Math.min(1, Math.max(0, bank.height - 0.7) / 4);
    control += bank.smoothness;
    accuracy += bank.precision;
    for (const name of bank.names) moves.add(name);
  }
  const marks = {
    Difficulty: Math.min(20, Math.round(points / 70)),
    Amplitude: Math.round(height * 20 / 3),
    Smoothness: Math.round(control * 4),
    Variety: Math.min(20, 4 * moves.size),
    Precision: Math.round(accuracy * 4),
  };
  const card = Object.entries(marks).map(([label, value]) => `${label} ${value}/20`).join(' · ');
  return { score: Object.values(marks).reduce((a, b) => a + b, 0), card };
}

function jamResult({ banks, total }: Run['freestyle']): string {
  let best: Bank | undefined;
  const moves = new Set<string>();
  for (const bank of banks) {
    for (const name of bank.names) moves.add(name);
    if (!best || bank.points > best.points) best = bank;
  }
  return best ? `${total} style · ${moves.size} distinct ${moves.size === 1 ? 'move' : 'moves'} · Highlight: ${best.names.join(' + ')} · ${best.points} pts`
    : 'Free lap complete · No tricks banked';
}

/** One instance per entry. Only completed rides can score. A restart still
 * consumes the attempt (or the next letter), just like a crash. */
export class Festival {
  readonly kind: Contest;
  #tries = 0;
  #best = 0;
  #bestTrick = '';
  #matched = 0;
  #result = '';
  #objective: string;

  constructor(kind: Contest) {
    this.kind = kind;
    this.#objective = this.#goal();
  }

  get done(): boolean {
    return this.kind === 'bike'
      ? this.#matched === calls.length || this.#tries - this.#matched === letters.length
      : this.#tries === attempts[this.kind];
  }

  get objective(): string { return this.#objective; }

  #goal(): string {
    if (this.kind === 'jam') return 'Style Jam · No clock · Rail left / skinny right';
    if (this.kind === 'bike') {
      const call = calls[this.#matched]!;
      const trick = call.map(id => TRICK_LABEL[id]).join(' + ');
      const input = call.map(id => TRICK_KEYS[id][0]!.replace('Key', '')).join(' then ');
      const word = letters.slice(0, this.#tries - this.#matched).padEnd(letters.length, '–');
      return `${localName('Stylist')}: ${trick} (${input}) · ${this.#matched}/${calls.length} · ${word}`;
    }
    const score = this.kind === 'slopestyle' ? `${this.#best}/100` : `${this.#best} pts`;
    return `${names[this.kind]} ${this.#tries + 1}/${attempts[this.kind]} · Best ${score}`;
  }

  finish(run: Run): string {
    if (this.done) return this.#result;
    this.#tries++;
    const miss = run.dead ? 'Crash' : !run.over ? 'Forfeit' : '';
    if (this.kind === 'bike') {
      const call = calls[this.#matched]!;
      const copy = !miss && run.freestyle.banks.some(bank => contestJump(run, bank) &&
        call.length === bank.names.length && call.every((id, i) => bank.names[i] === TRICK_LABEL[id]));
      if (copy) this.#matched++;
      const word = letters.slice(0, this.#tries - this.#matched);
      const verdict = copy ? 'Matched' : `${miss || 'Missed'} · +${word.at(-1)}`;
      const progress = `${this.#matched}/${calls.length} copied · ${word || 'No letters'}`;
      const outcome = this.done ? (copy ? 'You win' : `${localName('Stylist')} wins`) : verdict;
      this.#result = `${outcome} · ${progress}`;
    } else if (this.kind === 'jam') {
      this.#result = miss || jamResult(run.freestyle);
    } else if (this.kind === 'slopestyle') {
      const { score, card } = miss ? { score: 0, card: miss } : judge(run);
      this.#best = Math.max(this.#best, score);
      this.#result = `Run ${this.#tries}/${attempts.slopestyle} · ${card} · ${score}/100 · Best ${this.#best}/100`;
    } else {
      const trick = !miss && run.freestyle.banks.find(bank => contestJump(run, bank));
      if (trick && trick.points > this.#best) {
        this.#best = trick.points;
        this.#bestTrick = trick.names.join(' + ');
      }
      const result = trick ? `${trick.names.join(' + ')} · ${trick.points} pts` : miss || 'No trick landed';
      const high = this.#best ? `Best: ${this.#bestTrick} · ${this.#best} pts` : 'No score';
      this.#result = `${this.#tries}/${attempts['best-trick']} · ${result} · ${high}`;
    }
    this.#objective = this.done ? this.#result : this.#goal();
    return this.#result;
  }
}

export function festivalsPanel(desk: Desk): HTMLElement {
  const panel = document.createElement('div');
  panel.innerHTML = `<h2>Freestyle festival</h2>
    <p>Let the ramp launch you. Tap X for a barspin, C for a can-can or Z for a whip once airborne. As you fall, tip the nose down with → to match the landing.</p>
    <div class="grid"></div>`;
  const grid = panel.querySelector('.grid')!;
  function card(kind: Contest, format: string, rules: string): void {
    const entry = document.createElement('section');
    entry.innerHTML = `<small>${format}</small><h3>${names[kind]}</h3><p>${rules}</p>
      <button type="button" class="primary">Start ${names[kind]}</button>`;
    entry.querySelector('button')!.onclick = () => desk.ride({ kind, trail: kind });
    grid.append(entry);
  }
  card('best-trick', 'Five tries · One 8 m ramp', 'Land your biggest combo off the show jump. Only your highest-scoring landing counts.');
  card('slopestyle', 'Two judged runs · Best counts', 'Three jumps, a rail left and a skinny right. Up to 20 each for difficulty, amplitude, smoothness, variety and landing precision. Skip a feature and lose its marks.');
  card('jam', 'No clock · Unlimited remounts', 'Your best score on each feature counts. Ride straight onto a rail or skinny at speed, then tap A/D to balance. Try a different line on each pass.');
  card('bike', `Copy ${localName('Stylist')} · Five calls`, 'Copy the exact sequence in one clean jump. Miss and get a letter, then try that call again. Copy all five before you spell BIKE.');
  panel.insertAdjacentHTML('beforeend', '<small>Solo · Unranked. Outside Style Jam, crashing or restarting costs a turn. Ride through the finish to bank your result.</small>');
  const book = document.createElement('button');
  book.type = 'button';
  book.textContent = 'Advanced moves & signature book';
  book.onclick = () => desk.show('style');
  panel.append(book);
  return panel;
}
