// Small sound effects made with WebAudio: no files to load. Sound is on unless
// the player turns it off in Settings.

type Sfx = "tap" | "order" | "undo" | "turn" | "fight" | "win" | "lose";

const key = "hexhold:sound";
let ctx: AudioContext | undefined;

export const soundOn = (): boolean => localStorage.getItem(key) !== "off";
export const setSound = (on: boolean): void => localStorage.setItem(key, on ? "on" : "off");

// Each note is [frequency, start, length] in Hz and seconds.
const tunes: Record<Sfx, { wave: OscillatorType; gain: number; notes: [number, number, number][] }> = {
  tap: { wave: "triangle", gain: 0.12, notes: [[660, 0, 0.06]] },
  order: { wave: "triangle", gain: 0.14, notes: [[523, 0, 0.07], [784, 0.06, 0.09]] },
  undo: { wave: "triangle", gain: 0.12, notes: [[523, 0, 0.07], [392, 0.06, 0.09]] },
  turn: { wave: "square", gain: 0.06, notes: [[392, 0, 0.1], [523, 0.09, 0.1], [659, 0.18, 0.16]] },
  fight: { wave: "sawtooth", gain: 0.05, notes: [[180, 0, 0.08], [140, 0.07, 0.12]] },
  win: { wave: "square", gain: 0.06, notes: [[523, 0, 0.12], [659, 0.12, 0.12], [784, 0.24, 0.12], [1047, 0.36, 0.3]] },
  lose: { wave: "triangle", gain: 0.1, notes: [[392, 0, 0.18], [330, 0.18, 0.18], [262, 0.36, 0.4]] },
};

export function sfx(name: Sfx): void {
  if (!soundOn()) return;
  try {
    ctx ??= new AudioContext();
    const tune = tunes[name];
    const now = ctx.currentTime;
    for (const [f, start, len] of tune.notes) {
      const osc = ctx.createOscillator();
      const amp = ctx.createGain();
      osc.type = tune.wave;
      osc.frequency.value = f;
      amp.gain.setValueAtTime(tune.gain, now + start);
      amp.gain.exponentialRampToValueAtTime(0.0001, now + start + len);
      osc.connect(amp).connect(ctx.destination);
      osc.start(now + start);
      osc.stop(now + start + len + 0.02);
    }
  } catch {
    // No audio: play on in silence.
  }
}
