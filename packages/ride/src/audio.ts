import { crossing, playAmbience, playBeat, playCrossing, scoreFor, type Cue, type Score } from './audio-signature.ts';
import { FEEL, type Feel } from './feel.ts';
import { openSky } from './fx.ts';
import { Audience, pressSide } from './park-events.ts';
import { enhanced } from './pressure.ts';
import type { Run } from './run.ts';
import { ridingWidth, RUSH, type Rush } from './rush.ts';

type Surface = 'air' | 'dirt' | 'wood' | 'rock';
type CloseTrees = readonly { x: number; d: number }[];
type RushSound = Pick<Rush, 'slip' | 'rough' | 'braking' | 'wipeout' | 'compression' | 'drift' | 'offset'
  | 'tread' | 'chatter' | 'bank' | 'coasting' | 'weight' | 'sprint' | 'stamina'>;

// The continuous tyre note, loose grit and individual wheel strikes are independent:
// a slab can shake the bike hard without throwing any stones.
type Texture = { pitch: number; q: number; grit: number; knockHz: number; spacing: number };
const TEXTURES: Record<RushSound['tread'], Texture> = {
  hardpack: { pitch: 1,    q: 0.8, grit: 0.22, knockHz: 850,  spacing: 1 },
  bumps:    { pitch: 0.8,  q: 1.2, grit: 0.48, knockHz: 510,  spacing: 1.6 },
  marbles:  { pitch: 1.38, q: 0.6, grit: 1.35, knockHz: 2800, spacing: 0.65 },
  roots:    { pitch: 0.7,  q: 2.4, grit: 0.12, knockHz: 1150, spacing: 2.4 },
  rut:      { pitch: 0.55, q: 1.6, grit: 0.55, knockHz: 380,  spacing: 1.2 },
  slab:     { pitch: 1.65, q: 1.8, grit: 0,    knockHz: 2100, spacing: 0.75 },
  granite:  { pitch: 1.5,  q: 0.8, grit: 0,    knockHz: 1500, spacing: 4 },
  blown:    { pitch: 0.85, q: 0.7, grit: 1.1,  knockHz: 710,  spacing: 0.9 },
};

export interface SoundState {
  speed: number;
  surface: Surface;
  brake: boolean;
  rush?: RushSound | null;
  /** Linked downhill features, normalized to 0..1. */
  flow?: number;
  /** Signed rear tyre speed relative to its axle (m/s, positive forward). */
  wheelSpeed?: number;
  /** Inward and outward suspension speeds, normalized to 0..1. */
  stroke?: number;
  rebound?: number;
  airTime?: number;
  sky?: number;
  x?: number;
  trees?: CloseTrees;
  previousX?: number;
}

export interface Mix {
  wind: { gain: number; freq: number };
  music: number;
  snap?: number;
  left: { gain: number; freq: number };
  right: { gain: number; freq: number };
  tyre: { gain: number; freq: number; q: number };
  /** Shared exposure of wind, passing trees and spectators during flight. */
  ambience: number;
  /** Tyre casing loaded against the bank, distinct from losing grip. */
  dig: number;
  skid: number;
  chatter: number;
  rattle: number;
  hub: number;
  gravel: number;
  disc: number;
  hydraulic: number;
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

export class FlightSounds {
  #aloft = false;
  breath = false;
  landed = false;

  update(seconds: number): void {
    this.breath = !this.#aloft && seconds >= 0.24;
    this.landed = this.#aloft && !seconds;
    this.#aloft = seconds >= 0.24;
  }
}

export class RaceSounds {
  #trailing = false;

  /** Positive gap means ahead of the entire field. Ignore the gate scramble. */
  regain(time: number, gap: number): boolean {
    if (time < 3 || !Number.isFinite(gap)) this.#trailing = false;
    else if (gap < -1) this.#trailing = true;
    else if (gap > 1 && this.#trailing) {
      this.#trailing = false;
      return true;
    }
    return false;
  }
}

/** One clunk per deep stroke, one bite per slide. Leaving the ground disarms
 * both: a wheel spinning back up in mid-air isn't a catch. */
export class ContactSounds {
  #load = 0;
  #bottomed = false;
  #peak = 0;
  stroke = 0;
  rebound = 0;
  bottom = false;
  bite = 0;

  update(rush: RushSound | null, dt: number, peakTravel = 0): void {
    this.bottom = false;
    this.bite = this.stroke = this.rebound = 0;
    if (!rush || rush.wipeout) {
      this.#peak = this.#load = 0;
      this.#bottomed = false;
      return;
    }
    const load = rush.compression;
    if (dt > 0) {
      const motion = (load - this.#load) / (dt * 8);
      this.stroke = clamp01(motion);
      this.rebound = clamp01(-motion);
    }
    this.#load = load;
    // A sharp strike can reach the end stop before the smoothed load catches up.
    const travel = Math.max(load, peakTravel);
    if (travel < 0.58) this.#bottomed = false;
    if (travel >= 0.9 && !this.#bottomed) this.#bottomed = this.bottom = true;
    this.#peak = Math.max(this.#peak, rush.slip);
    if (rush.slip < 0.12) {
      if (this.#peak >= 0.4) this.bite = this.#peak;
      this.#peak = 0;
    }
  }
}

/** Rider cues follow simulation time, not the sound card. A brush is a scare;
 * relief needs a return to the packed line or a real catch of a big slide. */
export class RiderSounds {
  effort = 0;
  breath = false;
  grunt = false;
  brush = false;
  relief = false;
  #edge = false;
  #nextBreath = 1.2;
  #nextBrush = 0;
  #nextGrunt = 0;
  #nextSave = 0;
  #time = 0;

  update(time: number, rush: RushSound, speed: number, rolling: boolean, outside: number, hits: ContactSounds): void {
    const dt = time - this.#time;
    this.#time = time;
    this.breath = this.grunt = this.brush = this.relief = false;
    if (!rolling || rush.wipeout || speed < 6) this.#edge = false;
    if (rush.wipeout || dt <= 0) return;

    // A short sprint must be audible before the legs run out. Recover
    // slowly after the drive stops, even if the next section is downhill.
    const work = clamp01(speed / 30 + rush.compression * 0.45 + (rush.coasting ? 0 : 0.3) + 0.45 * rush.sprint);
    this.effort += (work - this.effort) * (1 - Math.exp(-dt * (1 / 9 + 0.36 * rush.sprint)));
    if (!rolling || speed < 6) return;
    if (outside > 0.05 && !this.#edge) {
      this.#edge = true;
      if (time >= this.#nextBrush) {
        this.brush = true;
        this.#nextBrush = time + 1.6;
      }
    }
    const caught = this.#edge && outside < -0.18;
    if (caught) this.#edge = false;
    if ((caught || hits.bite >= 0.68) && time >= this.#nextSave) {
      this.relief = true;
      this.#nextSave = time + 2.1;
    } else if (hits.bottom && time >= this.#nextGrunt) {
      this.grunt = true;
      this.#nextGrunt = time + 1.25;
    } else if (time >= this.#nextBreath) this.breath = true;
    if (this.relief || this.grunt || this.brush || this.breath) {
      this.#nextBreath = time + 2.4 - this.effort * 1.3 - 0.18 * (1 - rush.stamina);
    }
  }
}

/** In Rush the brake loads the rolling tyre; only actual slip adds a skid.
 * The audio thread's caller reuses its mix, while standalone queries own theirs. */
export function mix(s: SoundState, feel: Feel = FEEL, out: Mix = {
  wind: { gain: 0, freq: 0 }, music: 0, left: { gain: 0, freq: 0 }, right: { gain: 0, freq: 0 },
  tyre: { gain: 0, freq: 0, q: 0 }, ambience: 1, dig: 0, skid: 0, chatter: 0, rattle: 0, hub: 0, gravel: 0, disc: 0, hydraulic: 0,
}): Mix {
  const r = s.rush;
  const speed = r?.wipeout ? 0 : s.speed;
  const v = clamp01(speed / 25);
  const { wind, tyre, left, right } = out;
  const wood = s.surface === 'wood';
  const wheel = s.wheelSpeed ?? (s.surface === 'air' ? 0 : speed);
  tyre.gain = out.dig = out.skid = out.chatter = out.rattle = out.gravel = out.disc = out.hydraulic = 0;
  tyre.freq = 500;
  tyre.q = 0.7;
  if (s.surface !== 'air' && speed > 0) {
    const roll = Math.sqrt(clamp01(speed / 20));
    tyre.gain = feel.tyreGain * roll * (wood ? 1.3 : 1);
    tyre.freq = wood ? 220 + 500 * roll : 400 + 900 * roll;
    if (wood) tyre.q = 4;
    if (r) {
      const texture = TEXTURES[r.tread];
      const load = r.compression;
      const stroke = s.stroke ?? 0;
      const gain = feel.tyreGain * roll;
      const shake = 0.65 * r.rough + r.chatter;
      tyre.gain *= 1 + 0.7 * r.braking + 0.35 * load + 0.65 * r.bank + stroke;
      tyre.freq = tyre.freq * texture.pitch * (1 - 0.2 * load) + 480 * r.braking;
      tyre.q = texture.q;
      out.dig = gain * r.bank * (1.6 + load) * (1 - 0.7 * r.slip);
      out.skid = gain * r.slip * (2.5 + Math.abs(r.drift) + load);
      out.gravel = gain * texture.grit * (1 + r.braking + 1.4 * r.slip + r.bank);
      out.chatter = gain * 1.8 * shake;
      // Chain tension damps the slap. Unloading the suspension whips the
      // loose run back against the stay, but holding it still makes no noise.
      const slap = 1.4 * shake + 1.6 * stroke + 2 * (s.rebound ?? 0);
      out.rattle = gain * Math.min(2.6, slap) * (r.coasting ? 1 : 0.45);
      const spin = Math.sqrt(clamp01(Math.abs(wheel) / 20));
      const pressure = clamp01(load + 0.6 * r.bank + 0.35 * r.weight);
      out.disc = feel.tyreGain * spin * r.braking ** 2 * (0.07 + 0.36 * pressure);
      out.hydraulic = feel.tyreGain * 3 * stroke;
    } else if (s.brake) {
      tyre.gain = feel.tyreGain * 1.4 * clamp01(speed / 6);
      tyre.freq = 2400;
      tyre.q = 5;
    }
  }
  const air = r && s.surface === 'air';
  const sky = r ? s.sky ?? 0 : 0;
  // First the sudden hush off the lip, then a thinner, higher wind on a long send.
  // Use flight time, not a scheduled ramp that could outlive a short hop.
  const hang = air ? clamp01(((s.airTime ?? 0) - 0.14) / 0.36) : 0;
  out.ambience = air ? 0.1 + (enhanced ? 0.44 : 0.66) * hang : 1;
  // Pawls follow the wheel, not the chassis. They keep ticking in flight,
  // but can't overrun the cassette while driving, locked or rolling backwards.
  out.hub = r?.coasting && !r.wipeout && wheel > 0
    ? feel.tyreGain * 1.75 * Math.sqrt(clamp01(wheel / 24)) * (enhanced && air ? 0.4 + 0.55 * hang : out.ambience) : 0;
  const flow = r && speed > 0 ? s.flow ?? 0 : 0;
  // Keep the wind climbing beyond the normal 25 m/s mix ceiling, whether
  // the rider got there on the pedals or tucked down a chute.
  const gale = r ? clamp01((speed - 14) / 20) : 0;
  wind.gain = feel.windGain * v * v * out.ambience * (r ? 0.85 + 0.85 * sky : 1) * (1 + flow * 0.32 + gale * 0.38);
  wind.freq = 300 + ((air ? 3200 : 2200) + 900 * sky + flow * 850) * v + 750 * gale;
  out.music = feel.chimeGain * flow * (0.5 + 0.5 * v) * (0.6 + 0.4 * out.ambience);

  // Sweep past the actual trunks, not a timer. Only the closest few can
  // contribute; a stand on one side must not mask a close pass on the other.
  out.snap = left.gain = right.gain = 0;
  left.freq = right.freq = 600;
  const trees = s.trees;
  if (r && trees && s.x !== undefined && speed > 7) {
    const x = s.x;
    let lo = 0, hi = trees.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (trees[mid]!.x < x - 3) lo = mid + 1;
      else hi = mid;
    }
    const rush = feel.windGain * 2.4 * clamp01((speed - 7) / 17) * out.ambience;
    for (let i = lo; i < trees.length; i++) {
      const tree = trees[i]!;
      const dx = tree.x - x;
      if (dx > 3) break;
      const lateral = tree.d - r.offset;
      const side = (enhanced ? lateral : tree.d) < 0 ? left : right;
      if (enhanced && !air && Math.abs(lateral) < 1.8 && dx <= 0 && tree.x > (s.previousX ?? x)) {
        out.snap = side === left ? -0.9 : 0.9;
      }
      const near = clamp01((5 - Math.abs(lateral)) / 3);
      const gain = rush * near * near / (1 + 2.8 * dx * dx);
      if (gain > side.gain) {
        side.gain = gain;
        side.freq = 520 + v * (650 + 280 * Math.max(-2, Math.min(2, dx)));
      }
    }
  }
  return out;
}

/** Landing thud loudness: nothing below landMin, full at 12 m/s. */
export function thudGain(impact: number, feel: Feel = FEEL): number {
  return impact < feel.landMin ? 0 : feel.thudGain * Math.min(1, impact / 12);
}

const PENTATONIC = [0, 2, 4, 7, 9, 12];
const FLOW_NOTES = [1, 4, 5, 3, 2, 4, 3, 2];

/** Chime pitch for the combo after a clean landing: rises a pentatonic step per combo, capped at the multiplier cap. */
export function chimeFreq(combo: number): number {
  return 440 * 2 ** (PENTATONIC[Math.min(Math.max(combo, 1), PENTATONIC.length) - 1]! / 12);
}

type Bed = 'hub' | 'gravel' | 'crowd';
const SHOTS = ['chain', 'brush', 'breath', 'tumble'] as const;
type Shot = typeof SHOTS[number];
type Loop = { gain: AudioParam; rate: AudioParam };
type Voice = { gain: GainNode; filter: BiquadFilterNode };

/** One graph for the lifetime of the page. Unlock on a keypress, load recordings only for Rush. */
export class Sound {
  muted: boolean;
  #ctx: AudioContext | null = null;
  #master!: GainNode;
  #hearing!: BiquadFilterNode;
  #contact!: GainNode;
  #events!: GainNode;
  #mechanicalHits!: GainNode;
  #loops?: Record<Bed, Loop>;
  #idle = true;
  #clips: Partial<Record<Shot | 'gravel', AudioBuffer>> = {};
  readonly #state: SoundState = { speed: 0, surface: 'air', brake: false };
  readonly #mix = mix(this.#state);
  readonly #hits = new ContactSounds();
  #forest?: GainNode;
  #cliff?: GainNode;
  #water?: GainNode;
  #left!: Voice;
  #right!: Voice;
  #dig!: Voice;
  #disc!: { gain: AudioParam; frequency: AudioParam };
  #hydraulic!: GainNode;
  #nextChain = 0;
  #drivingFoot = 0;
  #nextSnap = 0;
  #flight = new FlightSounds();
  #race = new RaceSounds();
  #hubClip?: AudioBuffer;
  #pursuit?: Loop & { pan: AudioParam };
  #duckUntil = 0;
  #strike = 0;
  #rider = new RiderSounds();
  #audience?: Audience;
  #people?: GainNode;
  #nextBell = 0;
  #nextGrain = 0;
  #time = 0;
  #impact = 0;
  #noise!: AudioBuffer;
  #wind!: Voice;
  #music?: GainNode;
  #track?: Score;
  #nextScene = 0;
  #links = 0;
  #beat = 0;
  #nextBeat = 0;
  #tyre!: Voice;
  #skid?: Voice;
  #nextChatter = 0;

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
    if (m) {
      this.#quietPursuit();
      this.#quietPeople();
      this.#quietMusic();
    }
  }

  #build(ctx: AudioContext): void {
    this.#master = ctx.createGain();
    this.#master.gain.value = this.muted ? 0 : FEEL.volume;
    this.#hearing = ctx.createBiquadFilter();
    this.#hearing.type = 'lowpass';
    this.#hearing.frequency.value = ctx.sampleRate / 2;
    this.#hearing.Q.value = -3;
    this.#master.connect(this.#hearing).connect(ctx.destination);
    this.#contact = ctx.createGain();
    this.#contact.connect(this.#master);
    this.#resetHits(ctx);
    const n = ctx.sampleRate * 2;
    this.#noise = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = this.#noise.getChannelData(0);
    let last = 0;
    for (let i = 0; i < n; i++) {
      // Brown-ish noise: less hiss than white.
      last = (last + 0.06 * (Math.random() * 2 - 1)) / 1.03;
      d[i] = last * 6;
    }
    this.#wind = this.#voice(ctx);
    this.#tyre = this.#voice(ctx, this.#contact);
  }

  #resetHits(ctx: AudioContext): void {
    this.#quietPeople();
    this.#forest?.disconnect();
    this.#cliff?.disconnect();
    this.#forest = this.#cliff = undefined;
    this.#events?.disconnect();
    this.#events = ctx.createGain();
    this.#events.connect(this.#master);
    this.#mechanicalHits?.disconnect();
    this.#mechanicalHits = ctx.createGain();
    this.#mechanicalHits.connect(this.#contact);
  }

  /** Clear the last ride's delayed hits and ear filter, including on instant restart or playback. */
  watch(run: Run): void {
    this.#quietMusic();
    this.#links = run.flow.links;
    this.#quietPursuit();
    this.#nextSnap = this.#duckUntil = 0;
    this.#flight = new FlightSounds();
    this.#race = new RaceSounds();
    this.#track = scoreFor(run.activity?.kind === 'signature' ? run.activity.trail : run.course.trail?.id);
    this.#state.x = run.bike.x;
    this.#state.surface = run.bike.surface;
    this.#strike = run.rush?.handling.strikeSeq ?? 0;
    this.#drivingFoot = 0;
    this.#time = this.#nextBell = this.#nextChain = this.#nextChatter = this.#nextGrain = 0;
    this.#hits.update(null, 0);
    this.#impact = run.bike.impactSeq;
    this.#rider = new RiderSounds();
    this.#audience = run.rush ? new Audience(run.course) : undefined;
    const ctx = this.#ctx;
    if (!ctx) return;
    this.#resetHits(ctx);
    this.#wind.gain.gain.setValueAtTime(0, ctx.currentTime);
    this.#tyre.gain.gain.setValueAtTime(0, ctx.currentTime);
    this.#water?.gain.setValueAtTime(0, ctx.currentTime);
    if (this.#loops) {
      const { hub, gravel, crowd } = this.#loops;
      for (const gain of [hub.gain, gravel.gain, crowd.gain, this.#left.gain.gain, this.#right.gain.gain,
        this.#dig.gain.gain, this.#disc.gain, this.#hydraulic.gain, this.#skid?.gain.gain]) {
        gain?.setValueAtTime(0, ctx.currentTime);
      }
    }
    this.#hearing.frequency.cancelScheduledValues(ctx.currentTime);
    this.#hearing.frequency.setValueAtTime(ctx.sampleRate / 2, ctx.currentTime);
  }

  #voice(ctx: AudioContext, out: AudioNode = this.#master, offset = 0): Voice {
    const src = ctx.createBufferSource();
    src.buffer = this.#noise;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(filter).connect(gain).connect(out);
    src.start(0, offset);
    return { gain, filter };
  }

  /** The same two noise taps under both crossings: low current and brighter spray. */
  #river(ctx: AudioContext): GainNode {
    const water = ctx.createGain();
    water.gain.value = 0;
    water.connect(this.#master);
    const current = this.#voice(ctx, water, 0.58);
    current.filter.frequency.value = 320;
    current.filter.Q.value = 0.8;
    current.gain.gain.value = 0.23;
    const spray = this.#voice(ctx, water, 1.85);
    spray.filter.frequency.value = 1650;
    spray.filter.Q.value = 0.65;
    spray.gain.gain.value = 0.52;
    return water;
  }

  /** Short early reflection from firs vs a darker, distant slap off the rock face.
   * Only transients feed these taps; no feedback or wind in the delay lines. */
  #reflection(ctx: AudioContext, seconds: number, cutoff: number, side: number): GainNode {
    const delay = ctx.createDelay();
    delay.delayTime.value = seconds;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = cutoff;
    const pan = ctx.createStereoPanner();
    pan.pan.value = side;
    const wet = ctx.createGain();
    wet.gain.value = 0;
    this.#mechanicalHits.connect(delay).connect(filter).connect(pan).connect(wet).connect(this.#contact);
    return wet;
  }

  #loadRush(ctx: AudioContext): void {
    // Fetch independently: a failed recording should not silence the rest of the bike.
    const load = async (name: Shot | Bed, play: (buffer: AudioBuffer) => void) => {
      let buffer: AudioBuffer;
      try {
        const res = await fetch(`./audio/${name}.mp3`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        buffer = await ctx.decodeAudioData(await res.arrayBuffer());
      } catch (error) {
        console.warn(`Rush audio unavailable: ${name}`, error);
        return;
      }
      play(buffer);
    };
    const loop = (name: Bed): Loop => {
      const src = ctx.createBufferSource();
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.loop = true;
      src.connect(gain).connect(name === 'gravel' ? this.#contact : this.#master);
      void load(name, buffer => {
        if (name === 'gravel') this.#clips.gravel = buffer;
        if (enhanced && name === 'hub') this.#hubClip = buffer;
        src.buffer = buffer;
        src.start();
      });
      return { gain: gain.gain, rate: src.playbackRate };
    };
    this.#loops = { hub: loop('hub'), gravel: loop('gravel'), crowd: loop('crowd') };
    for (const name of SHOTS) {
      void load(name, buffer => { this.#clips[name] = buffer; });
    }
    const rotor = ctx.createOscillator();
    rotor.type = 'triangle';
    const gain = ctx.createGain();
    gain.gain.value = 0;
    rotor.connect(gain).connect(this.#contact);
    rotor.start();
    this.#disc = { gain: gain.gain, frequency: rotor.frequency };
    this.#dig = this.#voice(ctx, this.#contact, 1.6);
    this.#dig.filter.Q.value = 1.9;
    const hiss = this.#voice(ctx, this.#contact);
    hiss.filter.type = 'highpass';
    hiss.filter.frequency.value = 3200;
    this.#hydraulic = hiss.gain;
    const pass = (side: number) => {
      const pan = ctx.createStereoPanner();
      pan.pan.value = side;
      pan.connect(this.#master);
      const voice = this.#voice(ctx, pan, side < 0 ? 0.35 : 1.25);
      voice.filter.Q.value = 0.8;
      return voice;
    };
    this.#left = pass(-0.85);
    this.#right = pass(0.85);
  }

  #play(name: Shot | 'gravel', level: number, rate: number, delay = 0, pan = 0): void {
    const ctx = this.#ctx;
    const buffer = this.#clips[name];
    if (!ctx || !buffer || this.muted || level <= 0) return;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    const gain = ctx.createGain();
    const out = name === 'chain' || name === 'gravel' ? this.#mechanicalHits : name === 'breath' ? this.#people! : this.#events;
    src.connect(gain);
    if (pan) {
      const stereo = ctx.createStereoPanner();
      stereo.pan.value = pan;
      gain.connect(stereo).connect(out);
    } else gain.connect(out);
    const t = ctx.currentTime + delay;
    if (name === 'chain') {
      // The recording has three distinct strikes. Play one per deflection,
      // reserving the heavy last one for hard hits, not a whole burst per root.
      const offset = level > 0.39 ? 0.525 : Math.random() < 0.5 ? 0 : 0.265;
      const end = t + 0.19 / rate;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(level, t + 0.004);
      gain.gain.setValueAtTime(level, end - 0.032);
      gain.gain.linearRampToValueAtTime(0, end);
      src.start(t, offset);
      src.stop(end);
    } else if (name === 'gravel') {
      // Pick out short, different patches of the same recording as the sliding tyre digs in.
      const duration = 0.065 + Math.random() * 0.055;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(level, t + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
      src.start(t, Math.random() * (buffer.duration - duration * rate));
      src.stop(t + duration);
    } else {
      gain.gain.value = level;
      src.start(t);
    }
  }

  #quietPursuit(): void {
    if (this.#pursuit) this.#pursuit.gain.setTargetAtTime(0, this.#ctx!.currentTime, 0.01);
    this.#race.regain(0, Infinity);
  }

  #chase(ctx: AudioContext, run: Run, ghost?: Run | null): void {
    const b = run.bike;
    let lead = Infinity, level = 0, pan = 0, rate = 1;
    // Match the HUD's opponent, but render just the loudest closing wheel.
    for (let i = -1; i < run.rivals.length; i++) {
      const other = i < 0 ? ghost : run.rivals[i]!.run;
      if (!other || other.dead) continue;
      const gap = b.x - other.bike.x;
      if (!ghost || other === ghost) lead = Math.min(lead, gap);
      if (gap <= 0 || gap >= 12 || other.over || other.rush?.wipeout || b.time < 3) continue;
      const closing = other.bike.vx - b.vx;
      const strength = (1 - gap / 12) * clamp01(closing / 2);
      if (strength <= level) continue;
      level = strength;
      rate = 0.7 + clamp01(other.bike.speed / 24);
      const side = (other.rush?.offset ?? 0) - run.rush!.offset;
      pan = (side < 0 ? -1 : 1) * (0.32 + 0.5 * clamp01(Math.abs(side) / 2));
    }
    const t = ctx.currentTime;
    if (this.#race.regain(b.time, lead)) {
      this.#pluck(ctx, t, 660, 0.24, FEEL.chimeGain * 0.34, 495, this.#people!);
    }
    if (!this.#pursuit && level && this.#hubClip) {
      const source = ctx.createBufferSource();
      source.buffer = this.#hubClip;
      source.loop = true;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const stereo = ctx.createStereoPanner();
      source.connect(gain).connect(stereo).connect(this.#master);
      source.start();
      this.#pursuit = { gain: gain.gain, rate: source.playbackRate, pan: stereo.pan };
    }
    const wheel = this.#pursuit;
    if (!wheel) return;
    wheel.gain.setTargetAtTime(level * FEEL.tyreGain * 1.35, t, 0.05);
    if (level) {
      wheel.rate.setTargetAtTime(rate, t, 0.05);
      wheel.pan.setTargetAtTime(pan, t, 0.07);
    }
  }

  #quietPeople(): void {
    this.#people?.disconnect();
    this.#people = undefined;
  }

  /** An unvoiced breath has a soft attack and a moving vowel. On a deep
   * compression, excite that same throat filter with a short falling growl. */
  #breath(ctx: AudioContext, at: number, duration: number, level: number, hz: number, voiced = false): void {
    const source = voiced ? ctx.createOscillator() : ctx.createBufferSource();
    if ('frequency' in source) {
      source.type = 'sawtooth';
      source.frequency.setValueAtTime(145, at);
      source.frequency.exponentialRampToValueAtTime(78, at + duration);
    } else source.buffer = this.#noise;
    const throat = ctx.createBiquadFilter();
    throat.type = 'bandpass';
    throat.Q.value = voiced ? 2.1 : 0.9;
    throat.frequency.setValueAtTime(hz, at);
    throat.frequency.exponentialRampToValueAtTime(hz * 0.54, at + duration);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(level, at + duration * 0.19);
    gain.gain.linearRampToValueAtTime(level * 0.6, at + duration * 0.56);
    gain.gain.exponentialRampToValueAtTime(0.001, at + duration);
    source.connect(throat).connect(gain).connect(this.#people!);
    if ('buffer' in source) source.start(at, Math.random());
    else source.start(at);
    source.stop(at + duration);
  }

  #park(ctx: AudioContext, run: Run, speed: number, rolling: boolean): number {
    const { bike: b, line: course, condition } = run;
    const rush = run.rush!;
    const audience = this.#audience!;
    audience.update(run);
    const rider = this.#rider;
    const outside = rolling ? Math.abs(rush.offset) - ridingWidth(course.plan.turn(b.x), rush.offset, b.x, course.trail) : 0;
    rider.update(b.time, rush, speed, rolling, outside, this.#hits);
    if (this.muted || rush.wipeout) return 0;
    if (!this.#people) {
      this.#people = ctx.createGain();
      this.#people.connect(this.#events);
    }
    const t = ctx.currentTime;
    if (enhanced) {
      if (this.#flight.breath) this.#breath(ctx, t, 0.42, 0.32, 1620);
      if (this.#mix.snap && t >= this.#nextSnap) {
        this.#nextSnap = t + 0.65;
        const pan = ctx.createStereoPanner();
        pan.pan.value = this.#mix.snap;
        pan.connect(this.#people);
        this.#hit(FEEL.tyreGain * 1.2, 0.065, 'highpass', 2300, { from: 720, to: 240 }, 0, pan);
      }
    }
    if (rider.brush) {
      this.#play('brush', 0.6 * (1 - this.#state.sky!), 0.8 + speed / 40, 0, Math.sign(rush.offset) * 0.8);
      this.#play('breath', 0.24, 0.96 + Math.random() * 0.14, 0.04);
    }
    if (rider.relief) {
      this.#breath(ctx, t + 0.08, 0.85, 0.43, 1120);
    } else if (rider.grunt) {
      this.#breath(ctx, t + 0.025, 0.24, 0.28, 540, true);
      this.#breath(ctx, t + 0.1, 0.32, 0.22, 920);
    } else if (rider.breath) {
      const level = 0.055 + 0.2 * rider.effort + 0.095 * (1 - rush.stamina);
      const duration = 0.54 - 0.18 * rider.effort;
      this.#breath(ctx, t, duration, level * 0.73, 1680);
      this.#breath(ctx, t + duration, duration * 1.25, level, 940);
    }

    const { nearest, proximity, response, shutter } = audience;
    const bell = proximity > 0.13 && speed > 5 && b.time >= this.#nextBell;
    if (bell || shutter) {
      const pan = ctx.createStereoPanner();
      pan.pan.value = pressSide(course, nearest) * 0.72;
      pan.connect(this.#people);
      if (shutter) {
        this.#hit(0.44, 0.046, 'highpass', 3100, { from: 970, to: 370 }, 0, pan);
        this.#hit(0.32, 0.085, 'bandpass', 2100, { from: 560, to: 320 }, 0.069, pan);
      }
      if (bell) {
        // Unequal strikes on two inharmonic modes, trailing the rider.
        this.#nextBell = b.time + 1.1 + Math.random() * 0.7 - response * 0.5;
        const hz = 715 + 155 * Math.sin(nearest);
        const level = 0.075 * proximity * (0.55 + response);
        for (const delay of [0, 0.14, 0.34]) {
          const gain = level * (delay === 0.14 ? 0.66 : 1);
          this.#hit(gain, 0.32, 'bandpass', 3200, { from: hz, to: hz * 0.996 }, delay, pan);
          this.#hit(gain * 0.53, 0.21, 'bandpass', 2600, { from: hz * 1.52, to: hz * 1.51 }, delay, pan);
        }
      }
    }
    const distant = 0.13 * proximity;
    const close = Math.max(0, 2 * proximity - 1);
    const attendance = condition === 'night' || condition === 'rain' ? 0.76 : 1;
    // Spectators line the entire village approach, not just the photo points.
    const village = course.trail?.id === 'riot'
      ? 0.32 * clamp01((b.x - 2290) / 65) + 0.36 * clamp01((b.x - 2355) / 145)
      : 0;
    return attendance * Math.max(village, distant + close * (0.08 + 0.44 * response)) * clamp01(speed / 6);
  }

  // All notes are short-lived and share a bus per streak. Even a queued
  // upbeat from the previous run fades out instead of joining the next one.
  #quietMusic(): void {
    if (!this.#music) return;
    this.#music.gain.setTargetAtTime(0, this.#music.context.currentTime, 0.015);
    this.#music = undefined;
  }

  #pluck(ctx: AudioContext, at: number, hz: number, duration: number, gain: number, from = hz, out = this.#music!): void {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(from, at);
    if (from !== hz) o.frequency.exponentialRampToValueAtTime(hz, at + 0.085);
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(gain, at + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, at + duration);
    o.connect(g).connect(out);
    o.start(at);
    o.stop(at + duration);
  }

  #score(ctx: AudioContext, run: Run | null, cue: Cue | undefined, pressure: number): void {
    let links = run?.flow.links ?? 0;
    const accent = links > this.#links;
    if (run) {
      if (enhanced && links < this.#links) this.#duckUntil = run.bike.time + 0.65;
      this.#links = links;
    }
    const track = this.#track;
    if (!run || this.muted || run.rush?.wipeout || (!track && !this.#mix.music)) return this.#quietMusic();
    // Signature themes start at the gate, with headroom for the flow accents.
    const danger = enhanced ? Math.max(pressure, run.rush?.slip ?? 0, run.bike.time < this.#duckUntil ? 1 : 0) : 0;
    const level = (track ? FEEL.chimeGain * 0.54 + this.#mix.music * 0.38 : this.#mix.music) * (1 - 0.78 * danger);
    if (danger > 0.5) links = Math.min(links, 1);

    const t = ctx.currentTime;
    if (!this.#music) {
      this.#music = ctx.createGain();
      this.#music.gain.value = level;
      this.#music.connect(this.#master);
      this.#nextBeat = this.#nextScene = t;
      this.#beat = 0;
    } else this.#music.gain.setTargetAtTime(level, t, enhanced && level > this.#music.gain.value ? 0.16 : 0.045);
    if (track) {
      if (cue) playCrossing(cue, this.#music, this.#noise);
      if (t >= this.#nextScene) {
        playAmbience(track, this.#music, this.#noise, run.bike.x);
        this.#nextScene = t + 1.2 + 0.23 * Math.random();
      }
    }
    if (accent && danger <= 0.5) {
      // The bank sweeps up, the scrub ducks under the note, clean landings ring.
      const last = run.flow.last;
      const hz = (track ? track.accent : chimeFreq(links + 1)) * (last === 'BERM' ? 0.5 : 1);
      const bend = last === 'BERM' ? 0.75 : last === 'SCRUB' ? 1.5 : last === 'PUMP' ? 0.9 : 1;
      this.#pluck(ctx, t, hz, 0.42, 0.85, hz * bend);
    }

    // Lock eighth notes to the sound card. After a render hitch, resume on
    // one beat rather than playing every overdue note at once.
    if (this.#nextBeat > t + 0.06) return;
    const at = Math.max(t, this.#nextBeat);
    const span = 30 / (track?.bpm ?? (88 + 48 * clamp01(this.#state.speed / 25)));
    this.#nextBeat = at + span;
    const beat = this.#beat;
    if (track) {
      this.#beat = (beat + 1) % track.melody.length;
      return playBeat(track, this.#music, at, span, beat, links);
    }
    this.#beat = (beat + 1) % FLOW_NOTES.length;
    if (beat % (links === 1 ? 4 : 2) === 0) this.#pluck(ctx, at, 110, span * 2.5, 0.56);
    if (links < 3 || (links === 3 && beat % 2 === 0)) return;
    const note = chimeFreq(FLOW_NOTES[beat]!);
    this.#pluck(ctx, at, note / 2, span * 1.7, 0.28);
    if (links >= 5 && beat % 4 === 2) this.#pluck(ctx, at, note, span * 3, 0.17);
  }

  update(run: Run | null, speed: number, brake: boolean, trees?: CloseTrees,
    fx?: { heartbeat: boolean; pressure?: number }, ghost?: Run | null): void {
    const ctx = this.#ctx;
    if (!ctx || (!run && this.#idle)) return;
    this.#idle = !run;
    if (!run) this.#quietPeople();
    if (run && fx?.heartbeat && !this.muted) {
      // The second lub-dub recedes as normal time returns. Stay on the
      // events bus, so changing runs cuts even the delayed pulses.
      for (const delay of [0, .38]) {
        const level = delay ? .25 : .4;
        this.#hit(level, .17, 'lowpass', 145, { from: 96, to: 49 }, delay);
        this.#hit(level * .68, .12, 'lowpass', 210, { from: 114, to: 64 }, delay + .135);
      }
    }
    const b = run?.bike;
    const rush = run?.rush;
    const surface = b?.surface ?? 'air';
    const wheelSpeed = b && rush ? b.spinRear * b.tuning.wheelRadius : 0;
    if (rush) {
      const { strikeSeq, strike } = rush.handling;
      if (strikeSeq > this.#strike && !rush.wipeout && !this.muted) {
        // Pedal on stone, then the crank ringing. The strike itself can lift
        // the wheels, so don't route this through the ground-contact gate.
        const level = FEEL.tyreGain * (0.8 + strike);
        this.#hit(level, 0.065, 'bandpass', 2800, { from: 410, to: 160 });
        this.#hit(level * 0.45, 0.16, 'highpass', 3500, { from: 1640, to: 1520 }, 0.009);
      }
      this.#strike = strikeSeq;
    }
    const rolling = surface !== 'air' && speed > 0 && !rush?.wipeout;
    const hits = this.#hits;
    // Even a hop entirely between rendered frames interrupts a slide or edge save.
    if (b && rush && this.#impact !== b.impactSeq) {
      this.#impact = b.impactSeq;
      hits.update(null, 0);
      this.#rider.update(this.#time, rush, speed, false, 0, hits);
    }
    hits.update(rolling && rush ? rush : null, b ? b.time - this.#time : 0, b?.stroke);
    this.#time = b?.time ?? 0;
    if (rush && !this.#loops && !this.muted) this.#loadRush(ctx);
    const state = this.#state;
    const cue = this.#track && run && !this.muted ? crossing(this.#track.id, state, run.bike, run.finishX) : undefined;
    state.speed = speed;
    state.surface = surface;
    state.brake = brake;
    state.rush = rush;
    state.flow = run?.flow.level;
    state.wheelSpeed = wheelSpeed;
    state.stroke = hits.stroke;
    state.rebound = hits.rebound;
    state.airTime = b?.airTime;
    state.sky = rush && b ? openSky(b.ground, b.x, run?.course.trail) : 0;
    state.previousX = state.x;
    state.x = b?.x;
    state.trees = trees;
    const m = mix(state, FEEL, this.#mix);
    this.#score(ctx, run, cue, fx?.pressure ?? 0);
    const t = ctx.currentTime;
    if (enhanced) {
      this.#flight.update(rush && !rush.wipeout && surface === 'air' ? b!.airTime : 0);
      if (this.#flight.landed && rush && rolling && !this.muted) {
        this.#hit(FEEL.tyreGain * 1.25, 0.12, 'lowpass', 410, { from: 94, to: 46 }, 0, this.#mechanicalHits);
      }
      if (!rush || rush.wipeout || this.muted) this.#quietPursuit();
    }
    // Fast common gate cuts even the tail of a derailleur hit on takeoff.
    this.#contact.gain.setTargetAtTime(run && (!rush || rolling) ? 1 : 0, t, 0.005);
    const breeze = m.ambience < 1 || this.#flight.landed ? 0.018 : 0.08;
    this.#wind.gain.gain.setTargetAtTime(m.wind.gain, t, breeze);
    this.#wind.filter.frequency.setTargetAtTime(m.wind.freq, t, breeze);
    const attack = hits.stroke > 0 ? 0.008 : 0.04;
    this.#tyre.gain.gain.setTargetAtTime(m.tyre.gain, t, attack);
    this.#tyre.filter.frequency.setTargetAtTime(m.tyre.freq, t, attack);
    this.#tyre.filter.Q.setTargetAtTime(m.tyre.q, t, attack);
    if (m.skid > 0 && !this.#skid && !this.muted) {
      this.#skid = this.#voice(ctx, this.#contact, 0.8);
      this.#skid.filter.Q.value = 1.4;
    }
    this.#skid?.gain.gain.setTargetAtTime(m.skid, t, 0.018);
    if (this.#loops) {
      this.#left.gain.gain.setTargetAtTime(m.left.gain, t, 0.018);
      this.#left.filter.frequency.setTargetAtTime(m.left.freq, t, 0.018);
      this.#right.gain.gain.setTargetAtTime(m.right.gain, t, 0.018);
      this.#right.filter.frequency.setTargetAtTime(m.right.freq, t, 0.018);
      const { hub, gravel, crowd } = this.#loops;
      hub.gain.setTargetAtTime(m.hub, t, m.hub ? 0.025 : 0.008);
      if (m.hub) hub.rate.setTargetAtTime(Math.max(0.15, Math.min(2.6, wheelSpeed / 13)), t, 0.025);
      gravel.gain.setTargetAtTime(m.gravel, t, 0.025);
      gravel.rate.setTargetAtTime(0.62 + clamp01(speed / 25), t, 0.06);
      this.#dig.gain.gain.setTargetAtTime(m.dig, t, 0.02);
      if (m.dig) this.#dig.filter.frequency.setTargetAtTime(175 + 290 * clamp01(speed / 25), t, 0.02);
      this.#disc.gain.setTargetAtTime(m.disc, t, 0.03);
      if (m.disc) this.#disc.frequency.setTargetAtTime(820 + 740 * clamp01(Math.abs(wheelSpeed) / 24) + 35 * Math.sin(t * 41), t, 0.015);
      this.#hydraulic.gain.setTargetAtTime(m.hydraulic, t, hits.stroke > 0 ? 0.008 : 0.035);

      let cheer = 0;
      let water = 0;
      if (run && rush && b) {
        if (run.course.trail?.id === 'riot' && !this.muted && !rush.wipeout) {
          const x = b.x;
          // Full over the bridge and the gap; the more distant ravine carries farther.
          water = x < 810
            ? clamp01(Math.min((x - 575) / 45, (810 - x) / 154))
            : 0.72 * clamp01(Math.min((x - 1660) / 173, (2020 - x) / 159));
          if (water) this.#water ??= this.#river(ctx);
        }
        this.#forest ??= this.#reflection(ctx, 0.032, 3200, -0.35);
        this.#cliff ??= this.#reflection(ctx, 0.16, 1250, 0.68);
        this.#forest.gain.setTargetAtTime((1 - state.sky) * 0.28, t, 0.08);
        this.#cliff.gain.setTargetAtTime(state.sky * 0.4, t, 0.08);
        cheer = this.#park(ctx, run, speed, rolling);
        if (enhanced && !this.muted && !rush.wipeout) this.#chase(ctx, run, ghost);
        const foot = rolling && rush.sprint ? (rush.handling.crank < Math.PI ? 1 : -1) : 0;
        const stroke = foot && foot !== this.#drivingFoot;
        this.#drivingFoot = foot;
        if (rolling && !this.muted) {
          if (hits.bottom) {
            const g = FEEL.thudGain * (0.36 + 0.3 * hits.stroke);
            this.#hit(g, 0.095, 'lowpass', 750, { from: 155, to: 52 }, 0, this.#mechanicalHits);
            this.#hit(g * 0.65, 0.046, 'bandpass', 2100, { from: 640, to: 340 }, 0.012, this.#mechanicalHits);
          }
          const pan = rush.drift * 1.5;
          if (hits.bite) {
            const bite = FEEL.tyreGain * 3 * hits.bite * clamp01(speed / 12);
            this.#play('gravel', bite * 1.8 * TEXTURES[rush.tread].grit, 0.78, 0, pan);
            this.#hit(bite, 0.11, 'lowpass', 850, { from: 175, to: 72 }, 0.012, this.#mechanicalHits);
          }
          if (m.skid > 0) {
            this.#skid!.filter.frequency.setTargetAtTime(2400 - 1150 * rush.slip + 450 * clamp01(speed / 24), t, 0.025);
            if (m.gravel && rush.slip > 0.16 && t >= this.#nextGrain) {
              this.#nextGrain = t + (0.065 + 0.045 * Math.random()) / (0.6 + rush.slip);
              this.#play('gravel', m.skid * 1.3 * TEXTURES[rush.tread].grit, 0.8 + Math.random() * 0.8, 0, pan);
            }
          }
          // Bumps have a regular pitch; broken ground scatters the strikes.
          const knock = m.chatter > 0.01 && t >= this.#nextChatter;
          if (knock) {
            const texture = TEXTURES[rush.tread];
            const spacing = texture.spacing * (rush.tread === 'bumps' ? 1 : 0.7 + Math.random() * 0.6);
            this.#nextChatter = t + spacing / Math.max(4, Math.min(22, speed));
            const hz = texture.knockHz * (0.85 + Math.random() * 0.3);
            this.#hit(m.chatter, 0.06, hz < 1000 ? 'lowpass' : 'bandpass', hz, undefined, 0, this.#mechanicalHits);
            if (rush.tread === 'roots' && speed > 4) {
              this.#hit(m.chatter * 0.8, 0.055, 'bandpass', hz * 0.7, undefined, b.tuning.wheelbase / speed, this.#mechanicalHits);
            }
          }
          if ((knock || hits.stroke > 0.25 || hits.rebound > 0.25) && m.rattle > 0.075 && t >= this.#nextChain) {
            this.#nextChain = t + 0.065 + 0.38 / Math.max(5, speed);
            this.#play('chain', m.rattle, 1.05 + Math.random() * 0.5, 0.008, 0.22);
          } else if (stroke && t >= this.#nextChain) {
            // One light, tight note per downstroke. A real chain slap wins.
            this.#nextChain = t + 0.09;
            this.#play('chain', FEEL.tyreGain * 0.8 * rush.sprint, 1.75 + 0.4 * rush.sprint, 0, 0.22);
          }
        }
      }
      this.#water?.gain.setTargetAtTime(water * m.ambience, t, breeze);
      crowd.gain.setTargetAtTime(cheer * m.ambience, t, m.ambience < 1 ? 0.018 : 0.09);
    }
  }

  /** A burst of filtered noise, optionally with a falling sine under it. */
  #hit(gain: number, dur: number, filter: BiquadFilterType, freq: number, sine?: { from: number; to: number }, delay = 0, out: AudioNode = this.#events): void {
    const ctx = this.#ctx;
    if (!ctx || this.muted || gain <= 0) return;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.#noise;
    const f = ctx.createBiquadFilter();
    f.type = filter;
    f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(out);
    src.start(t, Math.random());
    src.stop(t + dur);
    if (sine) {
      const o = ctx.createOscillator();
      const og = ctx.createGain();
      o.frequency.setValueAtTime(sine.from, t);
      o.frequency.exponentialRampToValueAtTime(sine.to, t + dur);
      og.gain.setValueAtTime(gain, t);
      og.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(og).connect(out);
      o.start(t);
      o.stop(t + dur);
    }
  }

  thud(impact: number, surface: Surface, rush = false): void {
    const g = thudGain(impact) * (rush ? Math.min(1, impact / 8) : 1);
    if (rush) {
      // Rubber slap, then the chassis and loose transmission catching up. Keep
      // all three on the contact bus so bouncing off a knuckle cuts the tail.
      const out = this.#mechanicalHits;
      this.#hit(g * 1.4, 0.075, 'bandpass', 1750, undefined, 0, out);
      this.#hit(g, 0.18, 'lowpass', 560, { from: 125, to: 43 }, 0.006, out);
      this.#hit(g, 0.21, 'highpass', 2700, undefined, 0.025, out);
      if (impact > 4) {
        if (this.#ctx) this.#nextChain = this.#ctx.currentTime + 0.2;
        this.#play('chain', g * 1.35, 1.45 + Math.random() * 0.4, 0.018);
        this.#hit(g * 0.75, 0.15, 'lowpass', 330, { from: 78, to: 36 }, 0.045, out);
      }
      return;
    }
    if (surface === 'wood') this.#hit(g, 0.2, 'bandpass', 900, { from: 160, to: 70 });
    else this.#hit(g, 0.22, 'lowpass', 500, { from: 120, to: 45 });
  }

  crash(rush: boolean): void {
    this.#hit(FEEL.thudGain, 0.45, 'lowpass', 900, { from: 90, to: 30 });
    const ctx = this.#ctx;
    if (!ctx || !rush) return;
    this.#quietPeople();
    this.#quietMusic();
    this.#play('tumble', 0.95, 0.94);
    this.#hit(0.62, 0.35, 'bandpass', 1300, undefined, 0.12);
    this.#hit(0.52, 0.48, 'lowpass', 550, { from: 123, to: 42 }, 0.29);
    this.#hit(0.38, 0.52, 'lowpass', 460, { from: 78, to: 35 }, 0.64);
    const t = ctx.currentTime;
    const lowpass = this.#hearing.frequency;
    lowpass.cancelScheduledValues(t);
    lowpass.setValueAtTime(ctx.sampleRate / 2, t + 0.22);
    lowpass.exponentialRampToValueAtTime(390, t + 0.38);
    lowpass.setValueAtTime(390, t + RUSH.wipeout);
    lowpass.exponentialRampToValueAtTime(ctx.sampleRate / 2, t + RUSH.wipeout + 0.46);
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
      o.connect(g).connect(this.#events);
      o.start(t);
      o.stop(t + 0.45);
    }
  }
}
