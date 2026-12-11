// Sound made with WebAudio, no files to load: wooden knocks for orders, a
// clink for recruits, hammer blows for building, a horn for the turn, steel
// for fights, and a soft bed of wind, sea and the odd bird under the map.
// Sound is on by default on a computer and off on a phone; the choice is kept.
// Music (music.ts) has its own switch and is loaded only once it is wanted.

type Sfx = "tap" | "order" | "undo" | "recruit" | "build" | "march" | "arrows" | "turn" | "fight" | "capture" | "win" | "lose";

const key = "hexhold:sound";
let ctx: AudioContext | undefined;
let out: GainNode | undefined;

const phone = () => matchMedia("(pointer: coarse)").matches;

export function soundOn(): boolean {
  const v = localStorage.getItem(key);
  return v ? v !== "off" : !phone();
}

export function setSound(on: boolean): void {
  localStorage.setItem(key, on ? "on" : "off");
  if (on) whenRunning(startAmbient);
  else stopAmbient();
  window.dispatchEvent(new Event("hexhold:sound"));
}

const musicKey = "hexhold:music";

export function musicOn(): boolean {
  const v = localStorage.getItem(musicKey);
  return v ? v !== "off" : !phone();
}

export function setMusic(on: boolean): void {
  localStorage.setItem(musicKey, on ? "on" : "off");
  if (on) startMusic();
  else void music?.then((m) => m.stop());
  window.dispatchEvent(new Event("hexhold:sound"));
}

// music is the music module, fetched the first time music is wanted.
let music: Promise<typeof import("./music.ts")> | undefined;
function withMusic(fn: (m: typeof import("./music.ts")) => void): void {
  if (!musicOn()) return;
  music ??= import("./music.ts");
  void music.then(fn).catch(() => {});
}

function startMusic(): void {
  whenRunning((a) => withMusic((m) => m.play(a.ac, a.out)));
}

// whenRunning runs fn once the audio context is running: at once, or after
// it wakes (it may still be suspended right after the tap that woke it).
function whenRunning(fn: (a: { ac: AudioContext; out: GainNode }) => void): void {
  const a = audio();
  if (!a) return;
  if (a.ac.state === "running") fn(a);
  else a.ac.resume().then(() => fn(a), () => {});
}

// mapSounds is off while a page plays the map only as a backdrop.
let mapSounds = true;
export function setMapSounds(on: boolean): void {
  mapSounds = on;
}

function audio(): { ac: AudioContext; out: GainNode } | null {
  try {
    if (!ctx) {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      ctx = new Ctx();
      out = ctx.createGain();
      out.gain.value = 0.9;
      out.connect(ctx.destination);
    }
    if (ctx.state !== "running") void ctx.resume();
    return { ac: ctx, out: out! };
  } catch {
    return null; // no audio: play on in silence
  }
}

let noiseBuf: AudioBuffer | undefined;
function noise(ac: AudioContext): AudioBuffer {
  if (!noiseBuf) {
    noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return noiseBuf;
}

// A pitched voice with a quick attack and a decay; the pitch may glide.
function tone(at: number, f: number, len: number, gain: number, wave: OscillatorType = "sine", to?: number): void {
  const a = audio();
  if (!a) return;
  const t = a.ac.currentTime + at;
  const osc = a.ac.createOscillator();
  const amp = a.ac.createGain();
  osc.type = wave;
  osc.frequency.setValueAtTime(f, t);
  if (to) osc.frequency.exponentialRampToValueAtTime(to, t + len);
  amp.gain.setValueAtTime(0.0001, t);
  amp.gain.exponentialRampToValueAtTime(gain, t + 0.006);
  amp.gain.exponentialRampToValueAtTime(0.0001, t + len);
  osc.connect(amp).connect(a.out);
  osc.start(t);
  osc.stop(t + len + 0.02);
}

// A burst of filtered noise: knocks, scrapes, whooshes.
function hiss(at: number, len: number, gain: number, freq: number, q = 1, to?: number): void {
  const a = audio();
  if (!a) return;
  const t = a.ac.currentTime + at;
  const src = a.ac.createBufferSource();
  src.buffer = noise(a.ac);
  const bp = a.ac.createBiquadFilter();
  bp.type = "bandpass";
  bp.Q.value = q;
  bp.frequency.setValueAtTime(freq, t);
  if (to) bp.frequency.exponentialRampToValueAtTime(to, t + len);
  const amp = a.ac.createGain();
  amp.gain.setValueAtTime(0.0001, t);
  amp.gain.exponentialRampToValueAtTime(gain, t + 0.004);
  amp.gain.exponentialRampToValueAtTime(0.0001, t + len);
  src.connect(bp).connect(amp).connect(a.out);
  src.start(t, Math.random());
  src.stop(t + len + 0.02);
}

// A low horn: two detuned saws through a soft filter.
function horn(at: number, f: number, len: number, gain: number): void {
  const a = audio();
  if (!a) return;
  const t = a.ac.currentTime + at;
  const lp = a.ac.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.setValueAtTime(500, t);
  lp.frequency.linearRampToValueAtTime(1100, t + len * 0.4);
  lp.frequency.linearRampToValueAtTime(600, t + len);
  const amp = a.ac.createGain();
  amp.gain.setValueAtTime(0.0001, t);
  amp.gain.linearRampToValueAtTime(gain, t + 0.08);
  amp.gain.setValueAtTime(gain, t + len * 0.7);
  amp.gain.linearRampToValueAtTime(0.0001, t + len);
  lp.connect(amp).connect(a.out);
  for (const d of [-4, 4]) {
    const osc = a.ac.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(f * 0.94, t);
    osc.frequency.linearRampToValueAtTime(f, t + 0.12);
    osc.detune.value = d;
    osc.connect(lp);
    osc.start(t);
    osc.stop(t + len + 0.05);
  }
}

const play: Record<Sfx, () => void> = {
  // a fingertip on a wooden table
  tap: () => {
    hiss(0, 0.035, 0.12, 2400, 2);
    tone(0, 420, 0.05, 0.06);
  },
  // a wooden token set down on the map
  order: () => {
    tone(0, 190, 0.11, 0.22, "sine", 95);
    hiss(0, 0.05, 0.16, 1300, 1.5);
    tone(0.07, 330, 0.05, 0.04);
  },
  undo: () => {
    hiss(0, 0.12, 0.08, 900, 1, 2600);
    tone(0, 260, 0.08, 0.1, "sine", 150);
  },
  // coins and a buckle: a new recruit
  recruit: () => {
    tone(0, 190, 0.1, 0.18, "sine", 100);
    tone(0.03, 1660, 0.18, 0.05, "triangle");
    tone(0.07, 2490, 0.16, 0.035, "triangle");
  },
  // two hammer blows on timber
  build: () => {
    for (const at of [0, 0.16]) {
      tone(at, 150, 0.12, 0.25, "sine", 70);
      hiss(at, 0.07, 0.2, 700, 2);
    }
  },
  march: () => {
    for (let k = 0; k < 4; k++) hiss(k * 0.13, 0.06, 0.06, 500, 1.2);
  },
  arrows: () => {
    for (let k = 0; k < 3; k++) hiss(k * 0.06, 0.28, 0.07, 1800, 3, 700);
  },
  turn: () => horn(0, 147, 0.9, 0.07),
  // steel on steel
  fight: () => {
    hiss(0, 0.12, 0.14, 3200, 4);
    tone(0, 2110, 0.25, 0.04, "triangle");
    tone(0, 3170, 0.2, 0.03, "triangle");
    tone(0.12, 120, 0.15, 0.15, "sine", 60);
  },
  capture: () => {
    horn(0, 196, 0.45, 0.06);
    horn(0.4, 294, 0.6, 0.06);
  },
  win: () => {
    horn(0, 196, 0.4, 0.07);
    horn(0.35, 247, 0.4, 0.07);
    horn(0.7, 294, 0.9, 0.08);
  },
  lose: () => {
    horn(0, 196, 0.6, 0.06);
    horn(0.5, 147, 1.1, 0.06);
  },
};

export function sfx(name: Sfx): void {
  // With music on, the end of a battle is the music's sting.
  if ((name === "win" || name === "lose") && musicOn() && music) {
    withMusic((m) => m.sting(name === "win"));
    return;
  }
  if (!soundOn()) return;
  play[name]();
}

// mapSfx is for sounds the map makes while a turn plays; quiet on a backdrop.
// A fight also brings in the music's battle layer.
export function mapSfx(name: Sfx): void {
  if (!mapSounds) return;
  if (name === "fight" && music) withMusic((m) => m.battle());
  sfx(name);
}

// ---- ambient ----

let bed: { stop: () => void } | undefined;
let birds = 0;

// startAmbient lays wind and a slow sea swell under the game, very low, with
// a bird now and then. It waits for the first tap: browsers start audio only
// after one.
export function startAmbient(): void {
  if (bed || !soundOn()) return;
  const a = audio();
  if (!a || a.ac.state !== "running") return;
  const { ac } = a;
  const master = ac.createGain();
  master.gain.setValueAtTime(0.0001, ac.currentTime);
  master.gain.linearRampToValueAtTime(1, ac.currentTime + 3);
  master.connect(a.out);
  const nodes: AudioScheduledSourceNode[] = [];
  const layer = (freq: number, gain: number, rate: number, depth: number) => {
    const src = ac.createBufferSource();
    src.buffer = noise(ac);
    src.loop = true;
    const lp = ac.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = freq;
    const amp = ac.createGain();
    amp.gain.value = gain;
    const lfo = ac.createOscillator();
    lfo.frequency.value = rate;
    const swing = ac.createGain();
    swing.gain.value = gain * depth;
    lfo.connect(swing).connect(amp.gain);
    src.connect(lp).connect(amp).connect(master);
    src.start();
    lfo.start();
    nodes.push(src, lfo);
  };
  layer(380, 0.022, 0.07, 0.8); // wind
  layer(220, 0.03, 0.11, 0.9); // sea
  const chirp = () => {
    if (!bed) return;
    if (document.visibilityState === "visible") {
      const n = 2 + Math.floor(Math.random() * 3);
      const f = 2600 + Math.random() * 1400;
      for (let k = 0; k < n; k++) tone(k * 0.11, f, 0.07, 0.012, "sine", f * 1.35);
    }
    birds = window.setTimeout(chirp, 7000 + Math.random() * 12000);
  };
  bed = {
    stop: () => {
      clearTimeout(birds);
      master.gain.linearRampToValueAtTime(0.0001, ac.currentTime + 0.5);
      setTimeout(() => nodes.forEach((n) => n.stop()), 600);
    },
  };
  birds = window.setTimeout(chirp, 4000);
}

export function stopAmbient(): void {
  bed?.stop();
  bed = undefined;
}

// Browsers start audio only from a tap or a key. Each one tries to unlock it
// (iOS Safari wants touchend or click, and a sound played inside it), then
// starts the ambient bed and the music.
let unlocked = false;
function unlock(): void {
  if (!soundOn() && !musicOn()) return;
  const a = audio();
  if (!a) return;
  if (!unlocked) {
    unlocked = true;
    const silent = a.ac.createBufferSource();
    silent.buffer = a.ac.createBuffer(1, 1, a.ac.sampleRate);
    silent.connect(a.ac.destination);
    silent.start();
  }
  whenRunning(() => {
    startAmbient();
    startMusic();
  });
}
for (const ev of ["pointerdown", "touchend", "click", "keydown"]) {
  window.addEventListener(ev, unlock, { capture: true, passive: true });
}
