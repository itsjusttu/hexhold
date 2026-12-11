// Background music, played by WebAudio from these notes: no files, nothing
// to license. A calm folk loop in D dorian (a low drone, a plucked lyre, a
// frame drum, a string pad and now and then a soft horn) and, over it, a
// battle layer of toms and a low ostinato that fades in when fights break
// out. Each bar is drawn from a seeded random walk, so the loop never
// repeats exactly and never has a seam. Short stings mark a win or a loss.
//
// This module is loaded only after the first tap, and only if music is on.

const bpm = 68;
const eighth = 60 / bpm / 2;
const barLen = eighth * 8;

// The progression, one chord a bar: i, VII, i, v, i, VII, IV, i in D dorian.
const chords: number[][] = [
  [50, 53, 57], // Dm
  [48, 52, 55], // C
  [50, 53, 57], // Dm
  [45, 48, 52], // Am
  [50, 53, 57], // Dm
  [48, 52, 55], // C
  [43, 47, 50], // G
  [50, 53, 57], // Dm
];

const hz = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);

// rng is a small seeded generator, so a bar sounds the same each time it
// comes round in the same cycle position.
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Music plays on one AudioContext, into dest. It works the same on a live
// context and on an OfflineAudioContext (used to measure and record it).
export class Music {
  readonly bus: GainNode;
  private readonly calm: GainNode;
  private readonly fight: GainNode;
  private noiseBuf: AudioBuffer;
  private drone: AudioScheduledSourceNode[] = [];
  private next = 0; // when the next eighth starts
  private step = 0; // eighths since the start
  private battleOn = false;

  constructor(
    private readonly ac: BaseAudioContext,
    dest: AudioNode,
    volume: number,
  ) {
    this.bus = ac.createGain();
    this.bus.gain.value = volume;
    this.bus.connect(dest);
    this.calm = ac.createGain();
    this.calm.connect(this.bus);
    this.fight = ac.createGain();
    this.fight.gain.value = 0;
    this.fight.connect(this.bus);
    this.noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }

  // start begins the drone and the beat at time at.
  start(at: number): void {
    this.next = at;
    const lp = this.ac.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 320;
    const amp = this.ac.createGain();
    amp.gain.setValueAtTime(0.0001, at);
    amp.gain.linearRampToValueAtTime(0.05, at + 4);
    const lfo = this.ac.createOscillator();
    lfo.frequency.value = 0.06;
    const depth = this.ac.createGain();
    depth.gain.value = 0.018;
    lfo.connect(depth).connect(amp.gain);
    lp.connect(amp).connect(this.calm);
    for (const [f, type] of [
      [hz(38), "triangle"],
      [hz(45), "sine"],
      [hz(50), "sine"],
    ] as [number, OscillatorType][]) {
      const o = this.ac.createOscillator();
      o.type = type;
      o.frequency.value = f;
      o.connect(lp);
      o.start(at);
      this.drone.push(o);
    }
    lfo.start(at);
    this.drone.push(lfo);
  }

  // stop fades everything out from time at.
  stop(at: number): void {
    this.bus.gain.cancelScheduledValues(at);
    this.bus.gain.setValueAtTime(this.bus.gain.value, at);
    this.bus.gain.linearRampToValueAtTime(0.0001, at + 0.8);
    for (const o of this.drone) o.stop(at + 1);
    this.drone = [];
  }

  // schedule lays down every eighth that starts before time until.
  schedule(until: number): void {
    while (this.next < until) {
      this.beat(this.next, this.step);
      this.next += eighth;
      this.step++;
    }
  }

  // resync moves the beat to start at time at, after a pause.
  resync(at: number): void {
    this.next = Math.max(this.next, at);
  }

  // battle fades the fight layer in (on) or out, from time at.
  battle(on: boolean, at: number): void {
    if (on === this.battleOn) return;
    this.battleOn = on;
    const g = this.fight.gain;
    g.cancelScheduledValues(at);
    g.setValueAtTime(g.value, at);
    g.linearRampToValueAtTime(on ? 1 : 0.0001, at + (on ? 1.5 : 4));
  }

  // sting plays a short phrase for a win or a loss over a hushed loop.
  sting(win: boolean, at: number): void {
    this.battle(false, at);
    const c = this.calm.gain;
    c.cancelScheduledValues(at);
    c.setValueAtTime(c.value, at);
    c.linearRampToValueAtTime(0.15, at + 0.3);
    c.setValueAtTime(0.15, at + 4.5);
    c.linearRampToValueAtTime(1, at + 7);
    // a sting stands a little above the loop it interrupts
    const out = this.ac.createGain();
    out.gain.value = 1.5;
    out.connect(this.bus);
    if (win) {
      [62, 66, 69, 74].forEach((m, k) => this.pluck(at + k * 0.09, m, 0.09, out));
      for (let k = 0; k < 6; k++) this.drum(at + k * 0.11 * (1 - k * 0.08), 0.07 + k * 0.012, out, 130, 70, 0.25);
      this.drum(at + 0.62, 0.2, out, 80, 38, 1.2);
      this.horn(at + 0.6, 62, 0.5, 0.07, out);
      this.horn(at + 1.05, 69, 1.6, 0.08, out);
      this.pad(at + 1.05, [50, 54, 57, 62], 2.6, 0.035, out);
    } else {
      this.horn(at, 57, 0.8, 0.065, out);
      this.horn(at + 0.75, 53, 0.8, 0.065, out);
      this.horn(at + 1.5, 50, 2, 0.07, out);
      this.drum(at, 0.16, out, 75, 36, 1.1);
      this.drum(at + 1.5, 0.18, out, 70, 32, 1.4);
      this.pad(at + 1.5, [38, 45, 50, 53], 3, 0.035, out);
    }
  }

  private beat(t: number, step: number): void {
    const e = step % 8;
    const bar = Math.floor(step / 8);
    const cycle = Math.floor(bar / 8);
    const chord = chords[bar % 8];
    const r = rng(bar * 7919 + e * 31 + (cycle % 4) * 104729);

    // calm: drum, pad, lyre, horn
    if (e === 0) this.drum(t, 0.1, this.calm);
    if (e === 4 && r() < 0.7) this.drum(t, 0.05, this.calm, 110, 60, 0.35);
    if (e === 0) this.pad(t, chord.map((m) => m + 12), barLen * 1.05, 0.016, this.calm);
    const pattern = [0, 1, 2, 3, 2, 1, 2, 4];
    if (e === 0 || r() > 0.35) {
      const tones = [...chord.map((m) => m + 12), chord[0] + 24, chord[1] + 24];
      const m = tones[pattern[e]];
      this.pluck(t + r() * 0.012, m, 0.035 + r() * 0.02, this.calm);
    }
    if (cycle % 2 === 1 && e === 0 && bar % 2 === 0) {
      const line = [62, 60, 57, 62, 64, 62, 59, 62];
      this.horn(t + eighth, line[bar % 8] - 12 + (r() < 0.3 ? 12 : 0), barLen * 1.4, 0.022, this.calm);
    }

    // battle: toms, a big drum on the bar, a low string ostinato
    if (!this.battleOn && this.fight.gain.value < 0.01) return;
    const toms = [1, 0, 1, 1, 1, 0, 1, 1];
    if (e === 0) this.drum(t, 0.2, this.fight, 70, 34, 1);
    if (toms[e]) this.drum(t, e % 2 ? 0.06 : 0.09, this.fight, e % 4 === 2 ? 150 : 120, 70, 0.28);
    this.saw(t, chord[0] - 12 + (e === 6 ? 7 : 0), eighth * 0.8, e % 4 === 0 ? 0.05 : 0.03, this.fight);
  }

  // ---- voices ----

  private env(t: number, peak: number, attack: number, len: number, dest: AudioNode): GainNode {
    const g = this.ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    g.connect(dest);
    return g;
  }

  private osc(t: number, f: number, type: OscillatorType, len: number, dest: AudioNode, detune = 0): void {
    const o = this.ac.createOscillator();
    o.type = type;
    o.frequency.value = f;
    o.detune.value = detune;
    o.connect(dest);
    o.start(t);
    o.stop(t + len + 0.05);
  }

  // pluck: a lyre string, bright at first and mellowing as it rings.
  private pluck(t: number, midi: number, gain: number, dest: AudioNode): void {
    const len = 1.8;
    const lp = this.ac.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(3200, t);
    lp.frequency.exponentialRampToValueAtTime(700, t + 0.4);
    lp.connect(this.env(t, gain, 0.004, len, dest));
    this.osc(t, hz(midi), "triangle", len, lp);
    const second = this.ac.createGain();
    second.gain.value = 0.35;
    second.connect(lp);
    this.osc(t, hz(midi) * 2, "sine", len, second);
  }

  // drum: a skin drum, a pitch that drops and a soft slap of noise.
  private drum(t: number, gain: number, dest: AudioNode, from = 95, to = 48, len = 0.55): void {
    const body = this.env(t, gain, 0.005, len, dest);
    const o = this.ac.createOscillator();
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + len * 0.6);
    o.connect(body);
    o.start(t);
    o.stop(t + len + 0.05);
    const src = this.ac.createBufferSource();
    src.buffer = this.noiseBuf;
    const lp = this.ac.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 900;
    src.connect(lp).connect(this.env(t, gain * 0.35, 0.002, 0.08, dest));
    src.start(t, Math.random() * 0.5);
    src.stop(t + 0.1);
  }

  // pad: bowed strings, two slightly detuned saws per note under a soft filter.
  private pad(t: number, notes: number[], len: number, gain: number, dest: AudioNode): void {
    const lp = this.ac.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 700;
    const g = this.ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + len * 0.4);
    g.gain.linearRampToValueAtTime(0.0001, t + len);
    lp.connect(g).connect(dest);
    for (const m of notes) for (const d of [-7, 7]) this.osc(t, hz(m), "sawtooth", len, lp, d);
  }

  // horn: a soft wooden horn, breathy at the start.
  private horn(t: number, midi: number, len: number, gain: number, dest: AudioNode): void {
    const lp = this.ac.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(400, t);
    lp.frequency.linearRampToValueAtTime(950, t + Math.min(0.5, len * 0.4));
    lp.frequency.linearRampToValueAtTime(500, t + len);
    const g = this.ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.15);
    g.gain.setValueAtTime(gain, t + len * 0.65);
    g.gain.linearRampToValueAtTime(0.0001, t + len);
    lp.connect(g).connect(dest);
    for (const d of [-5, 5]) this.osc(t, hz(midi), "sawtooth", len, lp, d);
  }

  // saw: one short, low bowed note for the battle ostinato.
  private saw(t: number, midi: number, len: number, gain: number, dest: AudioNode): void {
    const lp = this.ac.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 520;
    lp.connect(this.env(t, gain, 0.02, len, dest));
    this.osc(t, hz(midi), "sawtooth", len, lp);
  }
}

// ---- the live player ----

let live: Music | undefined;
let ctxOf: AudioContext | undefined;
let timer = 0;
let battleUntil = 0;

// The bus level: music sits about 30% (3 dB) under a sound effect such as an
// order knock (measured offline: music -32.0 dB RMS, the knock -28.8 dB).
const volume = 0.42;

function loop(): void {
  if (!live || !ctxOf) return;
  const now = ctxOf.currentTime;
  live.schedule(now + 0.4);
  if (battleUntil && now > battleUntil) {
    battleUntil = 0;
    live.battle(false, now);
  }
}

export function play(ac: AudioContext, dest: AudioNode): void {
  if (live) return;
  ctxOf = ac;
  live = new Music(ac, dest, 0.0001);
  const now = ac.currentTime + 0.1;
  live.start(now);
  live.bus.gain.setValueAtTime(0.0001, now);
  live.bus.gain.linearRampToValueAtTime(volume, now + 3);
  timer = window.setInterval(loop, 100);
  loop();
}

export function stop(): void {
  if (!live || !ctxOf) return;
  clearInterval(timer);
  live.stop(ctxOf.currentTime);
  live = undefined;
}

// battle brings the fight layer in for ten seconds after the last fight.
export function battle(): void {
  if (!live || !ctxOf) return;
  live.battle(true, ctxOf.currentTime);
  battleUntil = ctxOf.currentTime + 10;
}

export function sting(win: boolean): void {
  if (!live || !ctxOf) return;
  battleUntil = 0;
  live.sting(win, ctxOf.currentTime + 0.05);
}

// The music rests while the tab is hidden and fades back in when it shows.
document.addEventListener("visibilitychange", () => {
  if (!live || !ctxOf) return;
  const now = ctxOf.currentTime;
  const g = live.bus.gain;
  g.cancelScheduledValues(now);
  g.setValueAtTime(g.value, now);
  if (document.hidden) {
    g.linearRampToValueAtTime(0.0001, now + 0.4);
    clearInterval(timer);
  } else {
    live.resync(now + 0.1);
    g.linearRampToValueAtTime(volume, now + 2);
    clearInterval(timer);
    timer = window.setInterval(loop, 100);
  }
});
