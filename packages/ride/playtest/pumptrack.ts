import { NO_INPUT, STEP, TUNING, type Controls } from '../src/bike.ts';
import { Run } from '../src/run.ts';
import { buildSandbox, SANDBOX } from '../src/sandbox.ts';
import { Telemetry } from '../src/telemetry.ts';
import { tricksFromKeys } from '../src/tricks.ts';

/**
 * A lap of the pump track in Node, the way the sandbox page runs it in auto mode (it pedals for you), with Space held when `pump`
 * says, decided once every 2 ticks as on a 60 Hz screen. Returns the ticks Space goes down and up, so a browser test can press them,
 * and the lap the sandbox should record.
 */
export function pumpTrackLap(pump: (x: number) => boolean): { presses: { down: number; up: number }[]; ticks: number; time: number; outcome: 'finish' | 'crash'; tel: Telemetry } {
  const course = buildSandbox();
  const run = new Run(course, TUNING, 2, SANDBOX.startSpeed);
  const tel = new Telemetry(SANDBOX.slope);
  tel.beginLap('auto', 0);
  const presses: { down: number; up: number }[] = [];
  let held = false;
  let t = 0;
  for (; t < 120 * 120; ) {
    if (t % 2 === 0) {
      const want = pump(run.bike.x);
      if (want && !held) presses.push({ down: t, up: -1 });
      if (!want && held) presses[presses.length - 1]!.up = t;
      held = want;
    }
    const c: Controls = { ...NO_INPUT, pedal: true, pump: held, tricks: tricksFromKeys(new Set(held ? ['Space'] : [])) };
    run.step(c);
    t++;
    tel.tick(run, c, t * STEP);
    if (run.crashSeq > 0 || run.over) break;
  }
  if (held) presses[presses.length - 1]!.up = t;
  const outcome = run.crashSeq > 0 ? 'crash' : 'finish';
  const lap = tel.endLap(outcome, run, t * STEP);
  return { presses, ticks: t, time: lap.time, outcome, tel };
}

/**
 * Pump (Space held) over the long rollers of section A from `from` to `to`, on a scale where each roller is 14 long: its crest is at 7
 * and its trough at 14. 4 to 12 loads over the crest and pushes into the trough, which is how to pump; 0 to 3 pushes uphill.
 */
export function rollersA(from: number, to: number): (x: number) => boolean {
  const a0 = SANDBOX.leadIn;
  const a1 = a0 + SANDBOX.aRolls * SANDBOX.aRoll;
  return (x) => {
    const phase = (((x - a0) % SANDBOX.aRoll) / SANDBOX.aRoll) * 14;
    return x >= a0 && x < a1 && phase >= from && phase < to;
  };
}
