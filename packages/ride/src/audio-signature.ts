import { enhanced } from './pressure.ts';
import { FIREWORKS, isSignatureId, MINE_EXIT, type SignatureId, WATER_CROSSINGS, WATERFALL } from './signature.ts';

/** Four bars of eighth notes, in MIDI pitch numbers; zero is a rest. */
export interface Score {
  id: SignatureId;
  bpm: number;
  accent: number;
  bass: readonly [number, number, number, number];
  melody: readonly number[];
  voice: 'sine' | 'triangle';
  attack: number;
  sustain: number;
}

const pitch = (note: number): number => 440 * 2 ** ((note - 69) / 12);

const SCORES: { [K in SignatureId]: Score & { id: K } } = {
  cathedral: {
    id: 'cathedral', bpm: 78, accent: pitch(74), bass: [38, 41, 36, 43],
    voice: 'sine', attack: 0.16, sustain: 5,
    melody: [62, 0, 0, 69, 0, 0, 65, 0,  64, 0, 0, 0, 60, 0, 0, 0,
             67, 0, 0, 72, 0, 0, 69, 0,  71, 0, 0, 0, 67, 0, 64, 0],
  },
  quarry: {
    id: 'quarry', bpm: 132, accent: pitch(76), bass: [40, 40, 41, 38],
    voice: 'triangle', attack: 0.003, sustain: 1.3,
    melody: [52, 0, 59, 52, 0, 64, 0, 59,  52, 0, 59, 52, 0, 0, 65, 64,
             53, 0, 60, 53, 0, 65, 0, 60,  50, 0, 57, 62, 0, 60, 0, 57],
  },
  avalanche: {
    id: 'avalanche', bpm: 95, accent: pitch(78), bass: [35, 31, 38, 33],
    voice: 'sine', attack: 0.04, sustain: 4.5,
    melody: [78, 0, 0, 0, 0, 74, 76, 0,  71, 0, 0, 0, 0, 0, 0, 0,
             69, 0, 0, 0, 0, 74, 78, 0,  76, 0, 0, 0, 73, 0, 0, 0],
  },
  waterworks: {
    id: 'waterworks', bpm: 116, accent: pitch(79), bass: [43, 40, 36, 38],
    voice: 'sine', attack: 0.005, sustain: 2.1,
    melody: [67, 71, 74, 0, 79, 0, 74, 71,  64, 67, 71, 0, 76, 0, 74, 0,
             60, 64, 67, 0, 72, 0, 67, 64,  62, 66, 69, 0, 74, 0, 76, 78],
  },
  'last-light': {
    id: 'last-light', bpm: 123, accent: pitch(81), bass: [45, 40, 42, 38],
    voice: 'triangle', attack: 0.058, sustain: 3.5,
    melody: [69, 0, 73, 0, 76, 0, 0, 73,  71, 0, 0, 68, 0, 0, 64, 0,
             66, 0, 69, 0, 73, 0, 0, 76,  78, 0, 76, 0, 74, 0, 73, 71],
  },
  underground: {
    id: 'underground', bpm: 106, accent: pitch(72), bass: [36, 32, 36, 31],
    voice: 'triangle', attack: 0.018, sustain: 2.3,
    melody: [48, 0, 0, 55, 0, 51, 0, 0,  0, 56, 0, 0, 55, 0, 51, 0,
             48, 0, 0, 55, 0, 60, 0, 0,  0, 59, 0, 0, 53, 0, 50, 0],
  },
};

export function scoreFor(id: string | undefined): Score | undefined {
  return id && isSignatureId(id) ? SCORES[id] : undefined;
}

// Only finite sources feed the ride's score bus. No timers, feedback paths or
// per-ride loop nodes survive a restart, seek, mute or change of trail.
function envelope(out: AudioNode, at: number, seconds: number, level: number, attack: number, pan: number): GainNode {
  const gain = out.context.createGain();
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(level, at + attack);
  gain.gain.exponentialRampToValueAtTime(0.001, at + seconds);
  if (pan) {
    const stereo = out.context.createStereoPanner();
    stereo.pan.value = pan;
    gain.connect(stereo).connect(out);
  } else gain.connect(out);
  return gain;
}

function tone(out: AudioNode, at: number, hz: number, seconds: number, level: number,
  attack = 0.008, type: Score['voice'] = 'sine', to = hz, pan = 0): void {
  const oscillator = out.context.createOscillator();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(hz, at);
  if (hz !== to) oscillator.frequency.exponentialRampToValueAtTime(to, at + seconds);
  oscillator.connect(envelope(out, at, seconds, level, attack, pan));
  oscillator.start(at);
  oscillator.stop(at + seconds);
}

export function playBeat(s: Score, out: AudioNode, at: number, span: number, beat: number, links: number): void {
  const pulse = beat % 8;
  if (!pulse || pulse === 4 || (links >= 2 && pulse % 4 === 2)) {
    const bass = pitch(s.bass[beat >> 3]!);
    tone(out, at, pulse % 4 ? bass * 1.5 : bass, span * 3.6, pulse ? 0.39 : 0.56, 0.022, 'triangle');
    if (enhanced && links >= 1 && !pulse) tone(out, at, bass / 2, span * 4, 0.23, 0.03);
    if (enhanced && links >= 5 && pulse === 6) tone(out, at + span / 2, bass * 3, span * 2, 0.18, 0.008, 'triangle');
  }
  const note = s.melody[beat]!;
  if (!note) return;
  const hz = pitch(note);
  tone(out, at, hz, span * s.sustain, 0.34, s.attack, s.voice);
  // The organ has a soft fifth, the quarry a struck-metal overtone. A linked
  // line adds a high answer off the beat, without changing the phrase length.
  if (s.id === 'cathedral') tone(out, at, hz * 1.5, span * 4, 0.14, 0.2);
  if (s.id === 'quarry') tone(out, at, hz * 3.02, span, 0.12, 0.002);
  if (links >= 3 && pulse % 2 === 0) tone(out, at + span * 0.5, hz * 2, span * 2, 0.13);
  if (enhanced && links >= 4 && pulse % 2) tone(out, at, hz * 1.5, span * 1.6, 0.12, 0.012, s.voice);
}

function wash(out: AudioNode, noise: AudioBuffer, at: number, hz: number, seconds: number, level: number, pan: number): void {
  const src = out.context.createBufferSource();
  src.buffer = noise;
  const filter = out.context.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = hz;
  filter.Q.value = 0.85;
  const gain = out.context.createGain();
  const edge = seconds > 1 ? 0.34 : 0.009;
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(level, at + edge);
  gain.gain.linearRampToValueAtTime(level * 0.8, at + seconds * 0.76);
  gain.gain.linearRampToValueAtTime(0, at + seconds);
  const stereo = out.context.createStereoPanner();
  stereo.pan.value = pan;
  src.connect(filter).connect(gain).connect(stereo).connect(out);
  src.start(at, Math.random() * (noise.duration - seconds));
  src.stop(at + seconds);
}

/** Overlapping swells are independent of the beat, with the rider passing
 * from one side of the source to the other. Use the existing two-second noise. */
export function playAmbience(s: Score, out: AudioNode, noise: AudioBuffer, x: number): void {
  const t = out.context.currentTime;
  const side = Math.sin(x * 0.053) * 0.72;
  const variation = Math.random();
  switch (s.id) {
    case 'cathedral': {
      wash(out, noise, t, 940, 1.82, 0.36, side);
      if (variation < 0.5) {
        const bird = 1480 + 520 * variation;
        tone(out, t + 0.1, bird, 0.18, 0.18, 0.065, 'sine', bird * 1.6, -side);
        tone(out, t + 0.31, bird * 1.3, 0.27, 0.14, 0.072, 'sine', bird * 0.8, -side);
      }
      break;
    }
    case 'quarry':
      wash(out, noise, t, 102, 1.82, 0.29, side);
      // A hollow length of pipe ringing across the excavation.
      tone(out, t + 0.18, 328, 1.25, 0.23, 0.003, 'triangle', 322, -side);
      tone(out, t + 0.18, 887, 0.56, 0.15, 0.003, 'sine', 882, -side);
      tone(out, t + 0.4, 328, 0.85, 0.09, 0.012, 'sine', 322, side);
      break;
    case 'avalanche':
      wash(out, noise, t, 220 + variation * 450, 1.86, 0.44, side);
      tone(out, t, 580 + 80 * variation, 1.85, 0.12, 0.81, 'sine', 460, side);
      if (variation > 0.68) wash(out, noise, t + 0.5, 85, 0.74, 0.57, -side);
      break;
    case 'waterworks': {
      const falls = 1 / (1 + Math.abs(x - WATERFALL) / 24);
      wash(out, noise, t, 1450, 1.84, 0.61 + falls, side);
      wash(out, noise, t, 320, 1.81, 0.25 + falls * 0.58, -side);
      for (let i = 0; i < 3; i++) {
        const bubble = 510 + 490 * Math.random();
        tone(out, t + 0.34 * i + 0.23 * Math.random(), bubble, 0.105, 0.12, 0.013, 'sine', bubble * 1.8, side);
      }
      break;
    }
    case 'last-light':
      wash(out, noise, t, 610, 1.88, 0.26, side);
      for (let i = 0; i < 4; i++) {
        const cricket = 3860 + 270 * variation;
        tone(out, t + 0.08 * i, cricket, 0.068, 0.063, 0.018, 'sine', cricket * 1.04, side);
      }
      break;
    case 'underground':
      if (x >= MINE_EXIT) {
        wash(out, noise, t, 1820, 1.8, 0.48, side);
        break;
      }
      wash(out, noise, t, 78, 1.8, 0.46, side);
      // Paired rail joints and a fainter reflection off the other wall.
      for (let i = 0; i < 4; i++) {
        const at = t + i * 0.11;
        tone(out, at, 215, 0.16, i < 2 ? 0.29 : 0.1, 0.003, 'triangle', 155, i < 2 ? side : -side);
        wash(out, noise, at, 2300, 0.064, i < 2 ? 0.7 : 0.21, i < 2 ? side : -side);
      }
      break;
  }
}

export type Cue = 'creek' | 'curtain' | 'exit' | 'fireworks';

/** Crossing, not proximity: a single long frame can clear a whole creek. */
export function crossing(id: SignatureId, previous: { x?: number; surface: string },
  current: { x: number; surface: string }, finishX: number): Cue | undefined {
  const from = previous.x;
  const x = current.x;
  if (from === undefined || x < from) return;
  if (id === 'waterworks') {
    if (from < WATERFALL && x >= WATERFALL) return 'curtain';
    if (current.surface === 'air') return;
    for (const { x0, x1 } of WATER_CROSSINGS) {
      // Landing in the stream counts; clearing the water in a jump doesn't.
      if (x >= x0 && (previous.surface === 'air' ? x < x1 : from < x0)) return 'creek';
    }
  }
  if (id === 'underground' && from < MINE_EXIT && x >= MINE_EXIT) return 'exit';
  if (id === 'last-light' && from < finishX - FIREWORKS && x >= finishX - FIREWORKS) return 'fireworks';
}

export function playCrossing(cue: Cue, out: AudioNode, noise: AudioBuffer): void {
  const t = out.context.currentTime;
  if (cue === 'creek' || cue === 'curtain') {
    const span = cue === 'creek' ? 0.33 : 0.84;
    wash(out, noise, t, 800, span, 1.2, -0.6);
    wash(out, noise, t + 0.063, 2250, span, 1.5, 0.6);
  } else if (cue === 'exit') {
    tone(out, t, 153, 0.86, 0.92, 0.02, 'sine', 38);
    wash(out, noise, t, 230, 0.52, 0.9, -0.48);
    wash(out, noise, t + 0.075, 1800, 0.75, 1.1, 0.48);
  } else {
    for (let i = 0; i < 3; i++) {
      const at = t + 0.46 * i;
      const pan = i % 2 ? 0.63 : -0.63;
      tone(out, at, 580, 0.24, 0.19, 0.13, 'sine', 1980, pan);
      tone(out, at + 0.22, 155, 0.47, 0.72, 0.005, 'sine', 49, pan);
      wash(out, noise, at + 0.22, 2850, 0.34, 1.32, pan);
    }
  }
}
