import { expect, it } from 'vitest';
import { calibrated, flatSpell, readDebrief, readMove, report, type Debrief, type Ride, type Session } from './notes.ts';

const debrief = (fun: number, again: number): Debrief => ({ fun, wow: 5, again, frustration: 2, best: '', dull: '', unfair: '', change: '', friend: '' });
const ride = (player: string, trail: string, fun: number, again: number, more: Partial<Ride> = {}): Ride => ({ player, trail, order: 1, chosen: false, beats: [],
  debrief: debrief(fun, again), facts: { time: 60, finished: true, crashes: [], airs: [1.4], topKmh: 80 }, ...more });
const session = (rides: Ride[]): Session => ({ model: 'm', when: 'now', good: 'fun', flat: 'flat', rides, exits: [] });

it('reads a move wrapped in chatter, and rides on with neutral hands when the model invents a control', () => {
  expect(readMove('Sure!\n```json\n{"aim": 3, "do": "jump", "trick": "whip", "feel": 2.4, "say": " whoa \\n that "}\n```')).toEqual(
    { aim: 1, habit: 'pop', trick: 'whip', pulse: 2, say: 'whoa that' });
  expect(readMove('{"aim": "left", "do": "backflip", "trick": "backflip", "feel": null}')).toEqual({ aim: 0, habit: 'steer', trick: undefined, pulse: 0, say: '' });
  expect(readMove('{"do":"constructor"}').habit).toBe('steer');
  expect(() => readMove('I would steer left')).toThrow(/No JSON/);
});

it('never fills in a score the player did not give', () => {
  expect(() => readDebrief('{"fun": 7, "wow": 6, "again": "yes", "frustration": 1}')).toThrow(/again/);
  expect(readDebrief('{"fun": 70, "wow": 6, "again": 0, "frustration": 1}')).toMatchObject({ fun: 10, again: 1, best: '' });
});

it('leaves out a player who cannot tell the good trail from the flat one', () => {
  const rides = [ride('Ada', 'fun', 8, 8), ride('Ada', 'flat', 4, 2), ride('Ada', 'new', 6, 6),
    ride('Bo', 'fun', 7, 7), ride('Bo', 'flat', 7, 7), ride('Bo', 'new', 10, 10)];
  expect(calibrated(rides, 'Ada', 'fun', 'flat')).toBe(true);
  expect(calibrated(rides, 'Bo', 'fun', 'flat')).toBe(false);
  // Liking it more on a second, chosen ride is not evidence of the first impression.
  expect(calibrated([...rides, ride('Bo', 'fun', 9, 9, { chosen: true })], 'Bo', 'fun', 'flat')).toBe(false);
  const text = report(session(rides));
  expect(text).toMatch(/\| new \| 6 \|/);
  expect(text).not.toMatch(/new · Bo/);
  expect(report(session(rides.slice(3)))).toMatch(/exploratory only/);
});

it('scores first rides, and counts going back separately', () => {
  const rides = [ride('Ada', 'fun', 8, 8), ride('Ada', 'flat', 4, 2), ride('Ada', 'new', 6, 6), ride('Ada', 'new', 10, 10, { chosen: true })];
  expect(report(session(rides))).toMatch(/\| new \| 6 \| 5 \| 6 \| 2 \| 1 \|/);
});

it('finds where a person would look up from the phone', () => {
  const beats = [1, 0, -1, 0, 2, 0, 0, 1].map((pulse, i) => ({ t: i * 2, section: i < 4 ? 'climb' : 'gap', pulse, say: '' }));
  expect(flatSpell(beats)).toEqual({ from: 2, to: 6, section: 'climb' });
  expect(flatSpell(beats.filter(b => b.pulse > 0))).toBeUndefined();
});
