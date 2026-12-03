/**
 * All game audio is synthesised in the browser with Web Audio (no audio files, so no licences to log): engine, tyre
 * squeal, wind, rain, impacts, weapons, sirens, UI and a small generated musette-waltz loop, each on an effects or
 * music bus under a master volume. `docs/AUDIO_NEEDS.md` lists what a sound designer would deliver to replace it.
 */
export type SfxKind = 'gun' | 'ping' | 'hit' | 'copshot' | 'neigh' | 'shot' | 'rocket' | 'boom' | 'ko' | 'punch' | 'kick' | 'impact' | 'pickup' | 'busted' | 'crate' | 'dry' | 'ui' | 'go' | 'swap' | 'laser' | 'zap' | 'bikecall';

export interface AudioFrame {
  /** True while a race is running (engine and ambience play only then). */
  running: boolean;
  /** Forward speed in m/s (>= 0) and throttle 0..1. */
  speed: number;
  throttle: number;
  drifting: boolean;
  /** Sideways slip 0..1 (tyre squeal). */
  slip: number;
  raining: boolean;
  /** Loudness of the nearest police siren, 0..1. */
  siren: number;
  /** 'tuktuk' (electric whine) or 'toy' (buzzy motor). */
  kind: 'tuktuk' | 'toy' | 'car';
}

const AMIN: ReadonlyArray<{ root: number; third: number; fifth: number }> = [
  { root: 220, third: 261.63, fifth: 329.63 }, // Am
  { root: 146.83, third: 174.61, fifth: 220 }, // Dm
  { root: 164.81, third: 207.65, fifth: 246.94 }, // E
  { root: 220, third: 261.63, fifth: 329.63 }, // Am
];
const MELODY = [440, 523.25, 659.25, 523.25, 587.33, 698.46, 587.33, 440, 415.3, 493.88, 659.25, 493.88];

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfx: GainNode | null = null;
  private music: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineSub: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private tyreGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private rainGain: GainNode | null = null;
  private sirenOsc: OscillatorNode | null = null;
  private sirenGain: GainNode | null = null;
  private musicTimer = 0;
  private musicBeat = 0;
  private musicNext = 0;
  private musicOn = false;
  muted = false;
  private vol = { master: 0.8, sfx: 1, music: 0.6 };

  /** Must be called from a user gesture (a key press or tap counts). */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    const ctx = new Ctor();
    this.ctx = ctx;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 6;
    comp.connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.connect(comp);
    this.sfx = ctx.createGain();
    this.sfx.connect(this.master);
    this.music = ctx.createGain();
    this.music.connect(this.master);
    this.applyVolumes();
    // two seconds of white noise, reused by every noisy sound
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    let s = 0x1234567;
    for (let i = 0; i < d.length; i++) {
      s = (Math.imul(s, 1664525) + 1013904223) | 0;
      d[i] = ((s >>> 8) / 0x800000 - 1) * 0.9;
    }
    this.buildContinuous();
    if (this.musicOn) this.startMusic();
  }

  private noiseSource(): AudioBufferSourceNode {
    const src = this.ctx!.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    return src;
  }

  private buildContinuous(): void {
    const ctx = this.ctx!;
    const sfx = this.sfx!;
    // engine: sawtooth + sub square through a low-pass
    this.engineOsc = ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineSub = ctx.createOscillator();
    this.engineSub.type = 'square';
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 600;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineOsc.connect(this.engineFilter);
    this.engineSub.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain).connect(sfx);
    this.engineOsc.start();
    this.engineSub.start();
    // tyre squeal: band-passed noise
    const tyre = this.noiseSource();
    const tyreBand = ctx.createBiquadFilter();
    tyreBand.type = 'bandpass';
    tyreBand.frequency.value = 1900;
    tyreBand.Q.value = 4;
    this.tyreGain = ctx.createGain();
    this.tyreGain.gain.value = 0;
    tyre.connect(tyreBand).connect(this.tyreGain).connect(sfx);
    tyre.start();
    // wind
    const wind = this.noiseSource();
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'lowpass';
    this.windFilter.frequency.value = 500;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    wind.connect(this.windFilter).connect(this.windGain).connect(sfx);
    wind.start();
    // rain
    const rain = this.noiseSource();
    const rainBand = ctx.createBiquadFilter();
    rainBand.type = 'highpass';
    rainBand.frequency.value = 3800;
    this.rainGain = ctx.createGain();
    this.rainGain.gain.value = 0;
    rain.connect(rainBand).connect(this.rainGain).connect(sfx);
    rain.start();
    // police siren: a square wave swept by a slow LFO
    this.sirenOsc = ctx.createOscillator();
    this.sirenOsc.type = 'square';
    this.sirenOsc.frequency.value = 800;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 1.6;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 140;
    lfo.connect(lfoGain).connect(this.sirenOsc.frequency);
    lfo.start();
    this.sirenGain = ctx.createGain();
    this.sirenGain.gain.value = 0;
    const sirenLow = ctx.createBiquadFilter();
    sirenLow.type = 'lowpass';
    sirenLow.frequency.value = 2200;
    this.sirenOsc.connect(sirenLow).connect(this.sirenGain).connect(sfx);
    this.sirenOsc.start();
  }

  // -------------------------------------------------------------------------------------------- volumes

  setVolumes(v: { master: number; sfx: number; music: number }): void {
    this.vol = { ...v };
    this.applyVolumes();
  }

  private applyVolumes(): void {
    if (!this.master || !this.sfx || !this.music || !this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.muted ? 0 : this.vol.master * 0.7, t, 0.03);
    this.sfx.gain.setTargetAtTime(this.vol.sfx, t, 0.03);
    this.music.gain.setTargetAtTime(this.vol.music * 0.5, t, 0.03);
  }

  setMuted(m: boolean): void {
    this.muted = m;
    this.applyVolumes();
  }

  /** Pause or resume the whole audio graph (the game is paused or the tab is hidden). */
  suspend(on: boolean): void {
    if (!this.ctx) return;
    if (on && this.ctx.state === 'running') void this.ctx.suspend();
    else if (!on && this.ctx.state === 'suspended') void this.ctx.resume();
  }

  // --------------------------------------------------------------------------------------- continuous

  /** Call every frame: engine pitch and tone follow the car, squeal and wind follow slip and speed. */
  tick(f: AudioFrame): void {
    const ctx = this.ctx;
    if (!ctx || !this.engineOsc || !this.engineSub || !this.engineGain || !this.engineFilter || !this.tyreGain || !this.windGain || !this.windFilter || !this.rainGain || !this.sirenGain) return;
    const t = ctx.currentTime;
    const on = f.running && !this.muted ? 1 : 0;
    const sp = Math.min(1.4, f.speed / (f.kind === 'car' ? 46 : 34));
    const toy = f.kind === 'toy';
    // a car: a deep V8-ish growl at rest that climbs with speed (the engines of the cars differ only in how fast they are pushed)
    const car = f.kind === 'car';
    const base = car ? 52 : toy ? 78 : 46;
    const freq = base + sp * (car ? 240 : toy ? 190 : 210) + f.throttle * (car ? 22 : 12);
    this.engineOsc.frequency.setTargetAtTime(freq, t, 0.05);
    this.engineSub.frequency.setTargetAtTime(freq * 0.5, t, 0.05);
    this.engineFilter.frequency.setTargetAtTime(380 + sp * 900 + f.throttle * 500, t, 0.06);
    this.engineGain.gain.setTargetAtTime(on * (0.035 + 0.05 * f.throttle + 0.03 * sp), t, 0.06);
    const squeal = f.drifting ? 0.2 + 0.4 * f.slip : Math.max(0, f.slip - 0.35) * 0.35;
    this.tyreGain.gain.setTargetAtTime(on * squeal * Math.min(1, f.speed / 14), t, 0.04);
    this.windFilter.frequency.setTargetAtTime(300 + sp * 1200, t, 0.1);
    this.windGain.gain.setTargetAtTime(on * (0.01 + 0.07 * sp * sp), t, 0.1);
    this.rainGain.gain.setTargetAtTime(on * (f.raining ? 0.09 : 0), t, 0.3);
    this.sirenGain.gain.setTargetAtTime(on * f.siren * 0.06, t, 0.1);
  }

  // ------------------------------------------------------------------------------------------ one-shots

  private env(gain: GainNode, t0: number, peak: number, attack: number, decay: number): void {
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(peak, t0 + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);
  }

  private tone(type: OscillatorType, from: number, to: number, seconds: number, peak: number, delay = 0): void {
    const ctx = this.ctx;
    if (!ctx || !this.sfx) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, t0);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t0 + seconds);
    this.env(g, t0, peak, 0.005, seconds);
    osc.connect(g).connect(this.sfx);
    osc.start(t0);
    osc.stop(t0 + seconds + 0.05);
  }

  private burst(seconds: number, peak: number, filterHz: number, type: BiquadFilterType = 'lowpass', delay = 0): void {
    const ctx = this.ctx;
    if (!ctx || !this.sfx || !this.noise) return;
    const t0 = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = filterHz;
    const g = ctx.createGain();
    this.env(g, t0, peak, 0.004, seconds);
    src.connect(f).connect(g).connect(this.sfx);
    src.start(t0, Math.random() * 1.5);
    src.stop(t0 + seconds + 0.05);
  }

  play(kind: SfxKind, intensity = 1): void {
    this.unlock();
    if (!this.ctx || this.muted) return;
    const k = Math.min(1.5, Math.max(0.2, intensity));
    switch (kind) {
      case 'shot':
        this.tone('square', 1500, 260, 0.11, 0.1);
        break;
      case 'gun':
        // one round of an automatic gun: a sharp crack over a low thump, played about fourteen times a second
        this.burst(0.05, 0.13, 2600, 'bandpass');
        this.tone('sawtooth', 190, 60, 0.05, 0.07);
        break;
      case 'ping':
        this.tone('triangle', 2600, 1700, 0.05, 0.035);
        break;
      case 'hit':
        this.burst(0.09, 0.2, 1400, 'bandpass');
        this.tone('sine', 260, 90, 0.12, 0.16);
        break;
      case 'copshot':
        this.burst(0.07, 0.12 * k, 1500, 'bandpass');
        this.tone('square', 720, 280, 0.06, 0.05 * k);
        break;
      case 'laser':
        // a quick falling "pew"
        this.tone('sawtooth', 1900, 380, 0.13, 0.07 * k);
        this.tone('square', 2600, 900, 0.05, 0.03 * k);
        break;
      case 'zap':
        // the taser: a buzzing crackle
        this.burst(0.5, 0.17, 3800, 'highpass');
        this.tone('sawtooth', 130, 190, 0.5, 0.09);
        this.tone('square', 520, 380, 0.4, 0.04, 0.05);
        break;
      case 'bikecall':
        // a short two-tone motorcycle siren "wee-woo"
        this.tone('square', 760, 980, 0.2, 0.07);
        this.tone('square', 980, 640, 0.24, 0.07, 0.2);
        this.burst(0.35, 0.05, 700, 'lowpass');
        break;
      case 'neigh':
        // a horse's whinny: a falling, wavering whistle with some breath
        this.tone('sawtooth', 620, 980, 0.18, 0.07);
        this.tone('sawtooth', 980, 420, 0.5, 0.06, 0.16);
        this.burst(0.5, 0.04, 2400, 'bandpass', 0.1);
        break;
      case 'rocket':
        this.burst(0.5, 0.14, 1800, 'bandpass');
        this.tone('sawtooth', 300, 900, 0.4, 0.05);
        break;
      case 'boom':
        this.burst(0.7, 0.4, 700);
        this.tone('sine', 120, 30, 0.6, 0.35);
        break;
      case 'ko':
        this.tone('triangle', 520, 150, 0.22, 0.2);
        this.tone('sine', 880, 440, 0.12, 0.08, 0.05);
        break;
      case 'punch':
        this.burst(0.07, 0.2, 1400, 'bandpass');
        this.tone('sine', 170, 70, 0.09, 0.18);
        break;
      case 'kick':
        this.burst(0.1, 0.22, 900, 'bandpass');
        this.tone('sine', 140, 48, 0.14, 0.24);
        break;
      case 'impact':
        this.burst(0.2 * k, 0.25 * Math.min(1, k), 800);
        this.tone('sine', 110, 40, 0.18, 0.2 * Math.min(1, k));
        break;
      case 'pickup':
        this.tone('sine', 660, 990, 0.12, 0.12);
        this.tone('sine', 990, 1320, 0.12, 0.1, 0.09);
        break;
      case 'crate':
        this.tone('triangle', 500, 1000, 0.16, 0.14);
        this.tone('triangle', 750, 1500, 0.16, 0.1, 0.1);
        break;
      case 'busted':
        this.tone('sawtooth', 700, 300, 0.5, 0.12);
        this.tone('sawtooth', 560, 240, 0.5, 0.1, 0.15);
        break;
      case 'dry':
        this.tone('square', 180, 150, 0.06, 0.06);
        break;
      case 'ui':
        this.tone('sine', 700, 900, 0.06, 0.08);
        break;
      case 'swap':
        this.tone('square', 400, 600, 0.05, 0.06);
        break;
      case 'go':
        this.tone('sine', 880, 880, 0.45, 0.26);
        break;
    }
  }

  /** Short synthesised beep (countdown lights). */
  beep(freq: number, seconds = 0.18, volume = 0.22): void {
    this.unlock();
    if (!this.ctx || this.muted) return;
    this.tone('sine', freq, freq, seconds, volume);
  }

  /** "Meep-meep": two short beeps. */
  horn(): void {
    this.unlock();
    if (!this.ctx || this.muted) return;
    this.tone('square', 440, 440, 0.14, 0.14);
    this.tone('square', 560, 560, 0.14, 0.14, 0.17);
  }

  /** A police whistle: a bright trill that rises, shakes, and drops (a high sine with a quick wobble). */
  whistle(): void {
    this.unlock();
    if (!this.ctx || this.muted) return;
    this.tone('sine', 2300, 2650, 0.16, 0.12);
    this.tone('sine', 2650, 2450, 0.1, 0.12, 0.17);
    this.tone('sine', 2450, 2650, 0.1, 0.12, 0.28);
    this.tone('sine', 2650, 2150, 0.22, 0.1, 0.39);
  }

  // ------------------------------------------------------------------------------------------- spoken French

  private readonly shoutClips = new Map<string, Promise<AudioBuffer | null>>();
  private voicesNow = 0;

  /** One recorded line (a pedestrian, an officer, a rival): `audio/shouts/<category>.<family|strong>.<0..5>.mp3`, loaded once and kept. */
  private shoutClip(cat: string, tier: 'family' | 'strong', line: number): Promise<AudioBuffer | null> {
    const key = `${cat}.${tier}.${line}`;
    let p = this.shoutClips.get(key);
    if (!p) {
      p = (async (): Promise<AudioBuffer | null> => {
        try {
          this.unlock();
          const ctx = this.ctx;
          if (!ctx) return null;
          const res = await fetch(new URL(`audio/shouts/${key}.mp3`, document.baseURI).href);
          return res.ok ? await ctx.decodeAudioData(await res.arrayBuffer()) : null;
        } catch {
          return null;
        }
      })();
      this.shoutClips.set(key, p);
    }
    return p;
  }

  /** Starts fetching every line of one register in the background (about half a megabyte), so the first shout is not late. */
  preloadShouts(tier: 'family' | 'strong'): void {
    for (const cat of ['bystander', 'near', 'police', 'rival', 'busted', 'wrongWay']) for (let i = 0; i < 6; i++) void this.shoutClip(cat, tier, i);
  }

  /**
   * Plays a spoken line from a spot in the world: louder when near, panned to the side it comes from. At most three voices at a time, and
   * nothing from more than 70 m away. `listener` is the car (x, z and heading, forward = (sin h, cos h)).
   */
  playShout(cat: string, tier: 'family' | 'strong', line: number, x: number, z: number, listener: { x: number; z: number; h: number }): void {
    this.unlock();
    const ctx = this.ctx;
    if (!ctx || !this.sfx || this.muted || this.voicesNow >= 3) return;
    const dx = x - listener.x;
    const dz = z - listener.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 70) return;
    void this.shoutClip(cat, tier, line).then((buf) => {
      if (!buf || !this.ctx || !this.sfx || this.voicesNow >= 3) return;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const g = this.ctx.createGain();
      g.gain.value = Math.min(1.4, 0.2 + 1.5 / (1 + dist / 8));
      // the listener's right-hand side is (cos h, -sin h)
      const side = dist > 0.5 ? (dx * Math.cos(listener.h) - dz * Math.sin(listener.h)) / dist : 0;
      const pan = this.ctx.createStereoPanner();
      pan.pan.value = Math.max(-0.9, Math.min(0.9, side));
      src.connect(g).connect(pan).connect(this.sfx);
      this.voicesNow++;
      src.onended = () => {
        this.voicesNow--;
      };
      src.start();
    });
  }

  // ------------------------------------------------------------------------------------------- studio ident

  /** True once the browser lets this page make sound (after a key press or tap, or at once if the site was allowed before). */
  get running(): boolean {
    return !!this.ctx && this.ctx.state === 'running';
  }

  /** Unlocks the engine and waits until the browser has actually let it run (resolves false if it never does). */
  async resumed(): Promise<boolean> {
    this.unlock();
    if (this.ctx && this.ctx.state !== 'running') await this.ctx.resume().catch(() => undefined);
    return this.running;
  }

  /** Loads a short voice line into a buffer, ready to play at once. Resolves null when it cannot (offline, no audio support). */
  async loadVoice(url: string): Promise<AudioBuffer | null> {
    try {
      this.unlock();
      const ctx = this.ctx;
      if (!ctx) return null;
      const res = await fetch(url);
      if (!res.ok) return null;
      return await ctx.decodeAudioData(await res.arrayBuffer());
    } catch {
      return null;
    }
  }

  /**
   * The studio ident: a low boom under a rising whoosh and a bright shimmer, with the voice line coming in on the hit. Seconds until the
   * whole thing has finished.
   */
  playIdent(voice: AudioBuffer | null): number {
    this.unlock();
    const ctx = this.ctx;
    const out = this.sfx;
    if (!ctx || !out || this.muted) return 0;
    const t0 = ctx.currentTime + 0.05;
    const env = (g: GainNode, at: number, peak: number, attack: number, end: number): void => {
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(peak, at + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, at + end);
    };
    // the boom: a sine that drops from 96 Hz to 36 Hz
    const boom = ctx.createOscillator();
    const bg = ctx.createGain();
    boom.type = 'sine';
    boom.frequency.setValueAtTime(96, t0 + 0.5);
    boom.frequency.exponentialRampToValueAtTime(36, t0 + 1.7);
    env(bg, t0 + 0.5, 0.7, 0.02, 1.6);
    boom.connect(bg).connect(out);
    boom.start(t0 + 0.5);
    boom.stop(t0 + 2.3);
    // the whoosh: noise through a band that sweeps up
    if (this.noise) {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.Q.value = 1.4;
      f.frequency.setValueAtTime(250, t0);
      f.frequency.exponentialRampToValueAtTime(3600, t0 + 0.55);
      const wg = ctx.createGain();
      env(wg, t0, 0.32, 0.45, 0.62);
      src.connect(f).connect(wg).connect(out);
      src.start(t0);
      src.stop(t0 + 0.7);
    }
    // the shimmer: a fifth that rings out after the hit
    for (const [hz, gain] of [[880, 0.07], [1320, 0.05], [1760, 0.03]] as const) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = hz;
      env(g, t0 + 0.5, gain, 0.01, 2.2);
      o.connect(g).connect(out);
      o.start(t0 + 0.5);
      o.stop(t0 + 2.8);
    }
    let end = 2.3;
    if (voice) {
      const v = ctx.createBufferSource();
      v.buffer = voice;
      const vg = ctx.createGain();
      vg.gain.value = 1.15;
      v.connect(vg).connect(out);
      v.start(t0 + 0.45);
      end = Math.max(end, 0.45 + voice.duration);
    }
    return end;
  }

  // ------------------------------------------------------------------------------------------- music

  /** A generated musette waltz in A minor (oom-pah-pah with a little melody). Plays while a race runs. */
  startMusic(): void {
    this.musicOn = true;
    const ctx = this.ctx;
    if (!ctx || this.musicTimer) return;
    this.musicNext = ctx.currentTime + 0.1;
    this.musicBeat = 0;
    this.musicTimer = window.setInterval(() => this.scheduleMusic(), 120);
  }

  stopMusic(): void {
    this.musicOn = false;
    if (this.musicTimer) window.clearInterval(this.musicTimer);
    this.musicTimer = 0;
  }

  private note(freq: number, t0: number, len: number, peak: number, type: OscillatorType, filterHz = 2400): void {
    const ctx = this.ctx;
    if (!ctx || !this.music) return;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = filterHz;
    const g = ctx.createGain();
    this.env(g, t0, peak, 0.01, len);
    osc.connect(f).connect(g).connect(this.music);
    osc.start(t0);
    osc.stop(t0 + len + 0.1);
  }

  private scheduleMusic(): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicOn) return;
    const beatLen = 60 / 132;
    while (this.musicNext < ctx.currentTime + 0.4) {
      const beat = this.musicBeat % 3;
      const bar = Math.floor(this.musicBeat / 3);
      const chord = AMIN[bar % AMIN.length]!;
      const t = this.musicNext;
      if (beat === 0) this.note(chord.root / 2, t, beatLen * 0.9, 0.22, 'triangle', 500); // oom
      else for (const f of [chord.third, chord.fifth]) this.note(f, t, beatLen * 0.45, 0.07, 'sawtooth', 1800); // pah-pah
      if (beat === 0 || beat === 2) this.note(MELODY[(bar * 3 + beat) % MELODY.length]!, t, beatLen * 0.8, 0.07, 'square', 1500);
      this.musicNext += beatLen;
      this.musicBeat++;
    }
  }
}
