import { expect, it } from 'vitest';
import { Stakes } from './stakes.ts';

it('uses the actual A-Line route and keeps a drawn position on its dirt', () => {
  const stage = new Stakes();
  expect(stage.course.trail?.id).toBe('a-line-rush');
  expect(stage.course.stretches[0]!.sections.some(section => section.label === 'Rock roll')).toBe(true);
  stage.draw([{ x: 6, d: .65 }, { x: 25, d: .65 }]);
  while (stage.run.bike.x < 18 && stage.time < 4) stage.step(false);
  expect(stage.run.rush!.offset).toBeCloseTo(.65, 1);
  expect(stage.slow(4)).toBeCloseTo(1.6);
  expect(stage.focus).toBe(0);
  expect(stage.slow(.1)).toBeCloseTo(.1);
});

it('can ride the native route to the finish, banking points at actual checkpoints', () => {
  const stage = new Stakes();
  for (let n = 0; n < 120 * 100 && !stage.finished; n++) {
    const { bike, line } = stage.run;
    if (bike.grounded && !stage.wipingOut && bike.x < 130) {
      const turn = line.plan.turn(bike.x + 3);
      const d = Math.abs(turn) > .02 ? -.85 * Math.sign(turn) : 0;
      if (n % 20 === 0) stage.draw([{ x: bike.x + 2, d }, { x: bike.x + 18, d }]);
    }
    stage.step(false);
  }
  expect(stage.finished, `${stage.run.bike.x.toFixed(1)}m; ${stage.message}; ${stage.crashes} crashes`).toBe(true);
  expect(stage.banked).toBeGreaterThan(0);
  expect(stage.score).toBe(0);
  expect(stage.challenges).toBe(1);
});

it('a center-line coast can finish but cannot qualify for a medal', () => {
  const stage = new Stakes();
  for (let n = 0; n < 120 * 90 && !stage.finished; n++) stage.step(false);
  expect(stage.finished).toBe(true);
  expect(stage.challenges).toBe(0);
});

it('can qualify by drawing onto the high shelf then into the upper transfer', () => {
  const stage = new Stakes();
  while (stage.run.bike.x < 85 && stage.time < 10) stage.step(false);
  stage.draw([{ x: 95, d: 1.28 }, { x: 126, d: 1.28 }, { x: 132, d: .78 }, { x: 164, d: .78 }, { x: 176, d: 0 }]);
  while (stage.run.bike.x < 170 && stage.time < 20 && !stage.crashes) stage.step(false);
  expect(stage.crashes).toBe(0);
  expect(stage.challenges).toBe(2);
  expect(stage.banked).toBeGreaterThanOrEqual(500);
});

it('loses the current section on a gap crash and resumes at the last arch', () => {
  const stage = new Stakes();
  while (!stage.crashes && stage.time < 40) {
    const x = stage.run.bike.x;
    stage.step(x >= 260 && x < 270);
  }
  const banked = stage.banked;
  expect(banked).toBeGreaterThan(0);
  expect(stage.message).toContain('INTO THE GAP');
  expect(stage.wipingOut).toBe(true);
  expect(stage.score).toBe(0);
  while (stage.wipingOut) stage.step(false);
  expect(stage.run.bike.x).toBe(stage.gates.find(x => x > 250 && x < 260));
  expect(stage.banked).toBe(banked);
  expect(stage.path).toEqual([]);
  expect(stage.pop).toBeNull();
});

it('pays the optional upper transfer only when the arch is bypassed and the native line is completed', () => {
  const stage = new Stakes();
  while (stage.run.bike.x < stage.choice - 3 && stage.time < 12) stage.step(false);
  stage.draw([{ x: stage.choice, d: .78 }, { x: stage.transfer.x1, d: .78 }]);
  while (!stage.wipingOut && stage.run.bike.x < stage.choice && stage.time < 13) stage.step(false);
  expect(stage.message).toBe('POINTS AT RISK · UPPER TRANSFER');
  expect(stage.banked).toBe(0);
  while (!stage.wipingOut && stage.message !== 'UPPER TRANSFER +300' && stage.time < 17) stage.step(false);
  expect(stage.run.rush!.completedLine).toBe('Upper transfer');
  expect(stage.message).toBe('UPPER TRANSFER +300');
  expect(stage.score).toBeGreaterThanOrEqual(300);
  expect(stage.challenges).toBe(1);
});

it('hands a drawn Tabletop to the actual bike trick rig and lands it', () => {
  const stage = new Stakes();
  stage.swipe(0);
  expect(stage.message).toBe('');
  while ((!stage.airborne || (stage.run.bike.timeToLand ?? 0) < .65) && stage.time < 20) stage.step(false);
  stage.swipe(0);
  expect(stage.message).toBe('TABLETOP');
  let posed = false;
  for (let i = 0; i < 280; i++) {
    stage.step(false);
    posed ||= stage.run.bike.jumpTricks.pose?.id === 'table';
    if (stage.run.bike.last?.tricks.includes('table')) break;
  }
  expect(posed).toBe(true);
  expect(stage.run.bike.last?.clean).toBe(true);
  expect(stage.run.bike.last?.tricks).toContain('table');
});
