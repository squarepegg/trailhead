import { NO_INPUT, type Controls } from './bike.ts';
import type { Run } from './run.ts';

let pad: Gamepad | undefined;
let blocked = false;

export function controller(mapping?: GamepadMappingType): Gamepad | undefined {
  if (blocked || !globalThis.navigator?.getGamepads) return;
  try {
    for (const p of navigator.getGamepads()) {
      if (p?.connected && (mapping === undefined || p.mapping === mapping)) return p;
    }
  } catch (e) {
    // Embedding pages may disable gamepads via Permissions Policy.
    if (!(e instanceof DOMException && e.name === 'SecurityError')) throw e;
    blocked = true;
  }
}

/** Continuous outside the dead zone. Record exactly what the bike sees. */
function axis(v = 0, dead = 0.13): number {
  const amount = Math.min(1, (Math.abs(v) - dead) / (1 - dead));
  return amount > 0 ? Math.sign(v) * Math.round(amount * 100) / 100 : 0;
}

/** Merge a standard pad into this tick's fresh Keys.take(). Keys take priority per axis. */
export function rideInput(c: Controls): Controls {
  pad = controller('standard');
  if (!pad) return c;
  if (c === NO_INPUT) c = { ...c };
  const { axes, buttons } = pad;
  const steer = axis(axes[0]), lean = axes[1] ?? 0;
  const x = axis(axes[2]), y = -axis(axes[3]);
  const front = axis(buttons[6]?.value, 0.025), rear = axis(buttons[7]?.value, 0.025);
  if (steer && !c.steer) c.steer = steer;
  if (Math.abs(lean) > 0.55 && !c.lean) c.lean = lean < 0 ? 1 : -1;
  if (x && !c.bodyX) c.bodyX = x;
  if (y && !c.bodyY) c.bodyY = y;
  if (front && !c.front) c.front = front;
  if (rear && !c.rear) c.rear = rear;
  if (buttons[0]?.pressed) c.pump = true;
  if (buttons[1]?.pressed) c.brake = true;
  if (buttons[4]?.pressed) c.spin = true;
  if (buttons[11]?.pressed) c.sprint = true; // R3 leaves the steering thumb free.
  if (buttons[14]?.pressed) c.power = true;
  if (buttons[2]?.pressed || buttons[3]?.pressed || buttons[5]?.pressed || buttons[12]?.pressed || buttons[13]?.pressed || buttons[15]?.pressed) {
    c.tricks = { ...c.tricks };
    if (buttons[2]?.pressed) c.tricks.barspin = true;
    if (buttons[3]?.pressed) c.tricks.kick = true;
    if (buttons[5]?.pressed) c.tricks.whip = true;
    if (buttons[12]?.pressed) c.tricks.hands = true;
    if (buttons[13]?.pressed) c.tricks.table = true;
    if (buttons[15]?.pressed) c.tricks.superman = true;
  }
  return c;
}

const seen = new WeakMap<Run, { impact: number; strike: number; root: number; next: number }>();

/** One impulse per contact, not per rendered frame. Slip pulses persist only
 * while traction is actually lost and never interrupt a landing thump. */
export function vibrateRide(run: Run): void {
  const r = run.rush;
  if (!r || !pad?.connected) return;
  const motor = pad.vibrationActuator ?? (pad as Gamepad & { hapticActuators?: GamepadHapticActuator[] }).hapticActuators?.[0];
  if (!motor) return;
  const b = run.bike, h = r.handling;
  let s = seen.get(run);
  if (!s) {
    s = { impact: 0, strike: 0, root: 0, next: 0 };
    seen.set(run, s);
  }
  const landing = s.impact !== b.impactSeq && b.impact > 1.8;
  const strike = s.strike !== h.strikeSeq, root = s.root !== h.rootSeq;
  s.impact = b.impactSeq;
  s.strike = h.strikeSeq;
  s.root = h.rootSeq;
  const slip = Math.max(h.skid, r.slip);
  let duration: number, strongMagnitude: number, weakMagnitude: number;
  if (landing) {
    strongMagnitude = Math.min(1, b.impact / 10);
    weakMagnitude = strongMagnitude * 0.58;
    duration = 35 + 100 * strongMagnitude;
  } else if (strike || root) {
    strongMagnitude = strike ? 0.75 : 0.16;
    weakMagnitude = strike ? 1 : Math.min(1, 0.32 + r.chatter);
    duration = strike ? 70 : 28;
  } else if (!r.wipeout && b.grounded && slip > 0.27 && b.time >= s.next) {
    strongMagnitude = 0.22 * slip;
    weakMagnitude = 0.72 * slip;
    duration = 48;
  } else return;
  s.next = b.time + duration / 1000 + 0.035;
  // A disconnect, lost focus or unsupported effect can reject a pulse;
  // haptics are never an input to the simulation.
  const actuator = motor as GamepadHapticActuator & { pulse?: (strength: number, ms: number) => Promise<boolean> };
  const result = typeof actuator.playEffect === 'function'
    ? actuator.playEffect('dual-rumble', { duration, strongMagnitude, weakMagnitude })
    : actuator.pulse?.(Math.max(strongMagnitude, weakMagnitude), duration);
  result?.catch(() => {});
}
