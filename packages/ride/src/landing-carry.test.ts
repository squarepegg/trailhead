import { expect, it } from 'vitest';
import { NO_INPUT, TUNING } from './bike.ts';
import { shippedSurvey } from './descent-pair.ts';
import { Ground, type Feature } from './ground.ts';
import { buildTrail } from './park.ts';
import { Plan } from './plan.ts';
import { Run } from './run.ts';
import { A_LINE_RUSH } from './rush.ts';

const lip: Feature = { kind: 'table', lip: 12, x0: 4, x1: 32 };
const next: Feature = { kind: 'table', lip: 37, x0: 32, x1: 60 };
const straight = new Plan(90, [], 1);
const base = buildTrail({ ...A_LINE_RUSH, id: 'flat-landing', track: { width: 1.1, shoulder: .9, swing: 0 } });
const living = shippedSurvey('squarepegg', 'trailhead')!;

// Set up the contact on uniform ground so changing the station does not also
// change the slope, and the actual bike solver still computes load and pitch.
function touchdown(x: number, normal: number, { pitch = 0, cross = 0, deck = false, linked = false, bounce = false,
  nextDeck = false, owned = true, authoredEnd }: { pitch?: number; cross?: number; deck?: boolean; linked?: boolean; bounce?: boolean;
    nextDeck?: boolean; owned?: boolean; authoredEnd?: number } = {}) {
  const cases = deck ? [{ x0: x - 1, x1: x + 1 }] : nextDeck ? [{ x0: next.lip!, x1: 43 }] : [];
  const ground = new Ground([0, 90], [0, 0], [], [], [], cases);
  const face = authoredEnd === undefined ? lip : { ...lip, zone: { x0: 20, x1: authoredEnd } };
  const features = linked ? [face, next] : [face];
  const sections = features.map((f, i) => ({ kind: 'send' as const, x0: f.x0, x1: f.x1, grade: 0, pullRequest: living.prs![i]!.number }));
  const course = { ...base, ground, plan: straight, features, checkpoints: [0], stretches: [{ ...base.stretches[0]!, sections }] };
  const run = new Run(course, bounce ? { ...TUNING, minAir: .1 } : TUNING, lip.lip! - (owned ? .04 : 2), 16, false, {
    activity: { kind: 'living', trail: 'living', living },
  });
  const b = run.bike, r = run.rush!;
  const step = () => run.step(NO_INPUT);
  step();
  b.frontOn = b.rearOn = false;
  b.y = 2;
  step();
  Object.assign(b, { x, angle: pitch, w: 0, vy: -normal, airTime: .7,
    y: TUNING.wheelRadius + TUNING.wheelDrop * Math.cos(pitch) + TUNING.wheelbase * .5 * Math.abs(Math.sin(pitch)) + .001 });
  r.whip = cross;
  for (let i = 0; i < 12 && !b.landingPending && !b.crashed; i++) step();
  const contact = { x: b.x, impact: b.impact, seq: b.impactSeq };
  if (bounce && !b.crashed) {
    b.vy = 2.5;
    b.frontOn = b.rearOn = false;
  }
  let retain = NaN;
  for (let i = 0; i < 80 && !b.landings && !b.crashed; i++) {
    const before = b.speed;
    step();
    if (b.landings) retain = b.speed / before;
  }
  return { b, r, contact, retain, run };
}

it('banks aligned, controlled overshoots without the distance scrub, but keeps ordinary catches ordinary', () => {
  for (const load of [4, 6, 9.5]) {
    for (const x of [25, 30.5, 31.5, 36, 42]) {
      const { b, r, retain } = touchdown(x, load);
      expect(b.last?.clean).toBe(true);
      expect(b.points).toBeGreaterThan(0);
      expect(r.lastBigSend).toBe(x > 31);
      expect(r.lastMiss).toBeNull();
      expect(retain).toBeGreaterThan(.98);
      r.crash();
      expect(r.lastBigSend).toBe(false);
    }
  }
  expect(touchdown(32, 6, { authoredEnd: 34 }).r.lastBigSend).toBe(false);
  expect(touchdown(32, 6, { authoredEnd: 30 }).r.lastBigSend).toBe(true);
});

it('preserves an in-window catch but charges a hard overshoot by load, not distance', () => {
  const stations = [31.5, 36, 42];
  let lastRetain = 1;
  for (const load of [10.02, 10.55, 11.1, 11.7]) {
    const catchLanding = touchdown(25, load);
    expect(catchLanding.b.last?.clean).toBe(true);
    expect(catchLanding.r.lastBigSend).toBe(false);
    expect(catchLanding.retain).toBeGreaterThan(.98);
    const near = touchdown(stations[0]!, load).retain;
    for (const x of stations) {
      const { b, r, retain } = touchdown(x, load);
      expect(b.crashed).toBe(false);
      expect(b.last?.clean).toBe(false);
      expect(b.points).toBe(0);
      expect(r.lastBigSend).toBe(false);
      expect(r.lastMiss).toBe('LANDED FLAT · SPEED LOST');
      expect(retain).toBeLessThan(lastRetain);
      expect(retain).toBeCloseTo(near, 3);
      if (load === 10.02) expect(retain).toBeGreaterThan(.9);
    }
    lastRetain = near;
  }
});

it('keeps crooked alignment, an actual deck case, and excessive load distinct', () => {
  for (const sign of [-1, 1]) {
    const recoverable = touchdown(38, 4, { cross: sign * .52 });
    const crooked = touchdown(38, 4, { cross: sign * .85 });
    expect(crooked.retain).toBeLessThan(recoverable.retain);
    expect(crooked.r.lastMiss).toBe('SIDEWAYS · STRAIGHTEN UP');
    expect(crooked.r.lastBigSend).toBe(false);
    const tilted = touchdown(38, 4, { pitch: sign * .6 });
    expect(tilted.retain).toBeLessThan(touchdown(38, 4, { pitch: sign * .42 }).retain);
    expect(tilted.r.lastMiss).toBe(sign > 0 ? 'NOSE HIGH' : 'NOSE LOW');
    expect(tilted.r.lastBigSend).toBe(false);
  }
  const cased = touchdown(38, 5, { deck: true });
  expect(cased.b.last?.cased).toBe(true);
  expect(cased.r.lastMiss).toBe('CASED IT');
  expect(cased.b.points).toBe(0);
  expect(cased.retain).toBeLessThan(.9);
  const hardCase = touchdown(38, 12.1, { deck: true });
  expect(hardCase.r.lastMiss).toBe('CASED IT');
  expect(hardCase.retain).toBeCloseTo(touchdown(38, 12.1).retain, 3);
  expect(touchdown(25, 13).b.crashCause).toBe('landing');
  expect(touchdown(38, 13).b.crashCause).toBe('overshot');
});

it('keeps a hard first contact through a softer bounce and a new lip before grading', () => {
  const { b, r, contact } = touchdown(35, 10.55, { linked: true, bounce: true });
  expect(b.impactSeq).toBeGreaterThan(contact.seq);
  expect(b.impact).toBeLessThan(contact.impact);
  expect(b.x).toBeGreaterThan(next.lip!);
  expect(b.last?.x).toBeCloseTo(contact.x, 10);
  expect(b.last?.clean).toBe(false);
  expect(r.lastBigSend).toBe(false);
  expect(r.lastMiss).toBe('LANDED FLAT · SPEED LOST');
});

it('does not case the first jump when a later rebound touches the next deck', () => {
  const { b, r, contact, run } = touchdown(35, 6, { linked: true, bounce: true, nextDeck: true });
  expect(b.impactSeq).toBeGreaterThan(contact.seq);
  expect(b.touchdown.some(x => b.ground.casedAt(x))).toBe(true);
  expect(b.last?.clean).toBe(true);
  expect(r.lastBigSend).toBe(true);
  expect(b.last?.takeoff).toEqual({ lip: lip.lip, line: 'ROLL' });
  expect(run.cleanMerges).toEqual(new Set([living.prs![0]!.number]));
  expect(run.flow).toMatchObject({ links: 1, last: 'CLEAN' });
});

it('does not credit a merge or link for a hop into the catch without taking off its lip', () => {
  const { b, r, run } = touchdown(26, 6, { owned: false, authoredEnd: 31 });
  expect(b.last?.clean).toBe(true);
  expect(r.lastBigSend).toBe(false);
  expect(run.cleanMerges).toBeUndefined();
  expect(run.flow.links).toBe(0);
});
