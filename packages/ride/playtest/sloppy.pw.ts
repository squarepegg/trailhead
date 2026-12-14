import { expect, test } from '@playwright/test';
import { trailById } from '../src/park.ts';
import { cleanTricks, crashes, crashText, onKeys, open, rideLikeNode } from './checks.ts';

/**
 * Riders who get it wrong, in a real browser on the keyboard. Every ride must go exactly as it does in Node, and every crash must be
 * told on screen for what it was.
 *
 * - On the blue trails nobody should crash, whatever they do: not pumping, pumping too late or too early, or never braking.
 * - On the jump trails a late or early pump costs distance, not a crash.
 * - Letting it run into the pro lines without braking flies past the landings: the game must say overshot, never cased.
 * - A trick rider on the keyboard lands clean tricks over the park's jumps.
 */

const BLUES = ['crank-it-up', 'b-line', 'a-line'];
const SLOPPY = ['coast', 'late-pump', 'early-pump', 'no-brake'];
const name = (id: string) => trailById(id)!.name;

for (const id of BLUES) {
  for (const bot of SLOPPY) {
    test(`${bot} rider gets down ${name(id)} without crashing`, async ({ page }, info) => {
      const rec = onKeys(bot, id);
      const errors = await open(page, id);
      const { got } = await rideLikeNode(page, info, rec, `${id}-${bot}`);
      expect(got.expect!.finished, 'finished the lap').toBe(true);
      expect(got.expect!.crashes, 'no crashes').toBe(0);
      expect(errors, 'no errors on the page').toEqual([]);
    });
  }
}

for (const [id, bot] of [
  ['crabapple', 'late-pump'],
  ['crabapple', 'early-pump'],
  ['dirt-merchant', 'late-pump'],
  ['joyride', 'early-pump'],
] as const) {
  test(`${bot} rider clears the jumps on ${name(id)}`, async ({ page }, info) => {
    const rec = onKeys(bot, id);
    const errors = await open(page, id);
    const { got } = await rideLikeNode(page, info, rec, `${id}-${bot}`);
    expect(got.expect!.finished, 'finished the lap').toBe(true);
    expect(got.expect!.crashes, 'no crashes').toBe(0);
    expect(errors, 'no errors on the page').toEqual([]);
  });
}

for (const id of ['crabapple', 'freight-train']) {
  test(`a rider who never brakes on ${name(id)} is told they overshot, never that they cased it`, async ({ page }, info) => {
    const rec = onKeys('no-brake', id);
    const all = crashes(rec);
    expect(all.length, 'not braking crashes in Node').toBeGreaterThan(0);
    expect(all.map((c) => c.cause), 'every crash is an overshoot').toEqual(all.map(() => 'overshot'));
    const errors = await open(page, id);
    const { said } = await rideLikeNode(page, info, rec, `${id}-no-brake`);
    expect(said.length, 'a screenshot after every crash').toBe(all.length);
    for (const [i, text] of crashText(rec).entries()) {
      expect(said[i], `crash ${i + 1}`).toContain(text);
      expect(said[i], `crash ${i + 1}`).not.toContain('CASED IT');
    }
    expect(errors, 'no errors on the page').toEqual([]);
  });
}

for (const id of ['a-line', 'dirt-merchant', 'crabapple']) {
  test(`a trick rider on the keyboard lands clean tricks on ${name(id)}`, async ({ page }, info) => {
    const rec = onKeys('keyboard-trickster', id);
    const errors = await open(page, id);
    const { got } = await rideLikeNode(page, info, rec, `${id}-tricks`);
    expect(got.expect!.finished, 'finished the lap').toBe(true);
    expect(got.expect!.crashes, 'no crashes').toBe(0);
    expect(cleanTricks(got), 'clean landings with a trick in them').toBeGreaterThanOrEqual(5);
    expect(errors, 'no errors on the page').toEqual([]);
  });
}
