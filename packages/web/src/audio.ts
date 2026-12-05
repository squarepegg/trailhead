/** 1 at `near` or closer, 0 at `far` or farther, easing in between: how loud a place is from where the camera is. */
export function proximity(distance: number, near: number, far: number): number {
  const t = Math.min(1, Math.max(0, (far - distance) / (far - near)));
  return t * t;
}

/** What the soundscape needs to know each frame. */
export interface Scene {
  /** Camera distance to the nearest lift cable or station, and to the pub. */
  lift: number;
  pub: number;
  /** 0 at night, 1 by day. */
  day: number;
  /** The rider the camera is on, when it is on the ground: speed in world units a second. */
  ride: { speed: number } | null;
}

const KEY = 'trailhead-sound';

/**
 * Ambient sound, all synthesised so there is nothing to license or download: wind, birds by day and crickets at night,
 * the hum of the cable and a clunk at the stations near a lift, pub murmur near the pub, and tyres on dirt for the ride cam.
 * Browsers only start audio after a click or key press, so it stays silent until the first one; the choice is remembered.
 */
export class Ambience {
  #ctx: AudioContext | null = null;
  #master!: GainNode;
  #wind!: { gain: GainNode; filter: BiquadFilterNode };
  #hum!: GainNode;
  #murmur!: { gain: GainNode; filter: BiquadFilterNode };
  #tyres!: { gain: GainNode; filter: BiquadFilterNode };
  #noise!: AudioBuffer;
  #time = 0;
  #nextBird = 2;
  #nextClunk = 5;
  /** Sound is on unless the visitor turned it off before. */
  on = localStorage.getItem(KEY) !== 'off';

  /** Start (or resume) audio; call from a user gesture. */
  start(): void {
    if (!this.#ctx) this.#build();
    void this.#ctx!.resume();
  }

  toggle(): boolean {
    this.on = !this.on;
    localStorage.setItem(KEY, this.on ? 'on' : 'off');
    if (this.on) this.start();
    return this.on;
  }

  #build(): void {
    const ctx = (this.#ctx = new AudioContext());
    this.#master = ctx.createGain();
    this.#master.gain.value = 0;
    this.#master.connect(ctx.destination);
    // Two seconds of white noise, looped by every noise layer.
    this.#noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = this.#noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    const layer = (type: BiquadFilterType, freq: number, q = 0.7) => {
      const source = ctx.createBufferSource();
      source.buffer = this.#noise;
      source.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = freq;
      filter.Q.value = q;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      source.connect(filter).connect(gain).connect(this.#master);
      source.start();
      return { gain, filter };
    };
    this.#wind = layer('lowpass', 500);
    this.#murmur = layer('bandpass', 450, 1.2);
    this.#tyres = layer('bandpass', 1400, 0.6);

    this.#hum = ctx.createGain();
    this.#hum.gain.value = 0;
    this.#hum.connect(this.#master);
    for (const [freq, level] of [[48, 0.5], [96.5, 0.25], [143, 0.12]] as const) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = freq;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 260;
      const g = ctx.createGain();
      g.gain.value = level;
      osc.connect(lp).connect(g).connect(this.#hum);
      osc.start();
    }
  }

  /** A short tone with a pitch sweep: a bird call, a cricket pulse, or the thud of a cabin at the station. */
  #blip(type: OscillatorType, from: number, to: number, length: number, level: number): void {
    const ctx = this.#ctx!;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(to, t + length);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level, t + length * 0.2);
    g.gain.exponentialRampToValueAtTime(0.0001, t + length);
    osc.connect(g).connect(this.#master);
    osc.start(t);
    osc.stop(t + length + 0.05);
  }

  update(dt: number, scene: Scene): void {
    const ctx = this.#ctx;
    if (!ctx || ctx.state !== 'running') return;
    this.#time += dt;
    const ease = (node: AudioParam, value: number) => node.setTargetAtTime(value, ctx.currentTime, 0.3);
    ease(this.#master.gain, this.on ? 0.55 : 0);
    if (!this.on) return;

    // Wind swells and drops over tens of seconds, and whistles higher when it blows.
    const gust = 0.5 + 0.5 * Math.sin(this.#time * 0.23) * Math.sin(this.#time * 0.071 + 1);
    ease(this.#wind.gain.gain, 0.12 + 0.2 * gust);
    ease(this.#wind.filter.frequency, 350 + 600 * gust);

    const lift = proximity(scene.lift, 6, 60);
    ease(this.#hum.gain, 0.16 * lift);
    ease(this.#murmur.gain.gain, 0.25 * proximity(scene.pub, 8, 45));
    ease(this.#murmur.filter.frequency, 400 + 120 * Math.sin(this.#time * 3.1));
    const speed = scene.ride ? Math.min(1, scene.ride.speed / 7) : 0;
    ease(this.#tyres.gain.gain, 0.22 * speed * speed);
    ease(this.#tyres.filter.frequency, 900 + 1500 * speed);

    if (this.#time > this.#nextBird) {
      if (scene.day > 0.5) {
        const f = 2200 + Math.random() * 2200;
        this.#blip('sine', f, f * (0.6 + Math.random() * 0.9), 0.07 + Math.random() * 0.12, 0.05);
        this.#nextBird = this.#time + 0.12 + (Math.random() < 0.25 ? 3 + Math.random() * 6 : Math.random() * 0.25);
      } else {
        this.#blip('sine', 4300, 4200, 0.05, 0.015);
        this.#nextBird = this.#time + 0.18;
      }
    }
    if (this.#time > this.#nextClunk) {
      this.#nextClunk = this.#time + 4 + Math.random() * 6;
      if (lift > 0.05) this.#blip('triangle', 140, 45, 0.35, 0.5 * lift);
    }
  }
}
