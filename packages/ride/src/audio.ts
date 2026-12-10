import { FEEL, type Feel } from './feel.ts';

type Surface = 'air' | 'dirt' | 'wood' | 'rock';

export interface SoundState {
  speed: number;
  surface: Surface;
  brake: boolean;
}

export interface Mix {
  wind: { gain: number; freq: number };
  tyre: { gain: number; freq: number; q: number };
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

/** Continuous voices for a bike state (pure). Wind rises with speed; the tyre voice is silent in the air, a low hiss on dirt, a hollow hum on wood, a squeal on brake. */
export function mix(s: SoundState, feel: Feel = FEEL): Mix {
  const v = clamp01(s.speed / 25);
  const grounded = s.surface !== 'air';
  let tyre = { gain: 0, freq: 500, q: 0.7 };
  if (grounded) {
    const roll = Math.sqrt(clamp01(s.speed / 20));
    tyre = s.surface === 'wood' ? { gain: feel.tyreGain * 1.3 * roll, freq: 220 + 500 * roll, q: 4 } : { gain: feel.tyreGain * roll, freq: 400 + 900 * roll, q: 0.7 };
    if (s.brake) tyre = { gain: feel.tyreGain * 1.4 * clamp01(s.speed / 6), freq: 2400, q: 5 };
  }
  return { wind: { gain: feel.windGain * v * v, freq: 300 + 2200 * v }, tyre };
}

/** Landing thud loudness: nothing below landMin, full at 12 m/s. */
export function thudGain(impact: number, feel: Feel = FEEL): number {
  return impact < feel.landMin ? 0 : feel.thudGain * Math.min(1, impact / 12);
}

const PENTATONIC = [0, 2, 4, 7, 9, 12];

/** Chime pitch for the combo after a clean landing: rises a pentatonic step per combo, capped at the multiplier cap. */
export function chimeFreq(combo: number): number {
  return 440 * 2 ** (PENTATONIC[Math.min(Math.max(combo, 1), PENTATONIC.length) - 1]! / 12);
}

/** Synthesised sound (no assets). Starts on the first key press; every call is a no-op until then. */
export class Sound {
  muted: boolean;
  #ctx: AudioContext | null = null;
  #master!: GainNode;
  #noise!: AudioBuffer;
  #wind!: { gain: GainNode; filter: BiquadFilterNode };
  #tyre!: { gain: GainNode; filter: BiquadFilterNode };

  constructor(muted: boolean) {
    this.muted = muted;
  }

  unlock(): void {
    if (!this.#ctx) {
      if (typeof AudioContext === 'undefined') return;
      this.#ctx = new AudioContext();
      this.#build(this.#ctx);
    }
    void this.#ctx.resume();
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.#ctx) this.#master.gain.setTargetAtTime(m ? 0 : FEEL.volume, this.#ctx.currentTime, 0.02);
  }

  #build(ctx: AudioContext): void {
    this.#master = ctx.createGain();
    this.#master.gain.value = this.muted ? 0 : FEEL.volume;
    this.#master.connect(ctx.destination);
    const n = ctx.sampleRate * 2;
    this.#noise = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = this.#noise.getChannelData(0);
    let last = 0;
    for (let i = 0; i < n; i++) {
      // Brown-ish noise: less hiss than white.
      last = (last + 0.06 * (Math.random() * 2 - 1)) / 1.03;
      d[i] = last * 6;
    }
    const voice = (type: BiquadFilterType) => {
      const src = ctx.createBufferSource();
      src.buffer = this.#noise;
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = type;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(filter).connect(gain).connect(this.#master);
      src.start();
      return { gain, filter };
    };
    this.#wind = voice('bandpass');
    this.#tyre = voice('bandpass');
  }

  update(s: SoundState): void {
    const ctx = this.#ctx;
    if (!ctx) return;
    const m = mix(s);
    const t = ctx.currentTime;
    this.#wind.gain.gain.setTargetAtTime(m.wind.gain, t, 0.08);
    this.#wind.filter.frequency.setTargetAtTime(m.wind.freq, t, 0.08);
    this.#tyre.gain.gain.setTargetAtTime(m.tyre.gain, t, 0.04);
    this.#tyre.filter.frequency.setTargetAtTime(m.tyre.freq, t, 0.04);
    this.#tyre.filter.Q.setTargetAtTime(m.tyre.q, t, 0.04);
  }

  /** A burst of filtered noise, optionally with a falling sine under it. */
  #hit(gain: number, dur: number, filter: BiquadFilterType, freq: number, sine?: { from: number; to: number }): void {
    const ctx = this.#ctx;
    if (!ctx || gain <= 0) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.#noise;
    const f = ctx.createBiquadFilter();
    f.type = filter;
    f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(this.#master);
    src.start(t, Math.random());
    src.stop(t + dur);
    if (sine) {
      const o = ctx.createOscillator();
      const og = ctx.createGain();
      o.frequency.setValueAtTime(sine.from, t);
      o.frequency.exponentialRampToValueAtTime(sine.to, t + dur);
      og.gain.setValueAtTime(gain, t);
      og.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(og).connect(this.#master);
      o.start(t);
      o.stop(t + dur);
    }
  }

  thud(impact: number, surface: Surface): void {
    const g = thudGain(impact);
    if (surface === 'wood') this.#hit(g, 0.2, 'bandpass', 900, { from: 160, to: 70 });
    else this.#hit(g, 0.22, 'lowpass', 500, { from: 120, to: 45 });
  }

  crash(): void {
    this.#hit(FEEL.thudGain, 0.45, 'lowpass', 900, { from: 90, to: 30 });
  }

  chime(combo: number): void {
    const ctx = this.#ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const f = chimeFreq(combo);
    for (const [mult, level] of [[1, 1], [2, 0.4]] as const) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'triangle';
      o.frequency.value = f * mult;
      g.gain.setValueAtTime(FEEL.chimeGain * level, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
      o.connect(g).connect(this.#master);
      o.start(t);
      o.stop(t + 0.45);
    }
  }
}
