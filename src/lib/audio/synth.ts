// Synthetic sounds (pure math, no Splice audio): in-app demo kit and test fixtures.
import { encodeWav, type Pcm } from './dsp';

const SR = 44100;

function kick(o: Float32Array, at: number, amp = 1) {
  const n = Math.floor(0.45 * SR);
  let ph = 0;
  for (let i = 0; i < n && at + i < o.length; i++) {
    const t = i / SR;
    const f = 48 + 110 * Math.exp(-t * 28);
    ph += (2 * Math.PI * f) / SR;
    o[at + i] += Math.sin(ph) * Math.exp(-t * 7) * amp;
  }
}
let seed = 1234;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
function snare(o: Float32Array, at: number, amp = 0.7) {
  const n = Math.floor(0.25 * SR);
  for (let i = 0; i < n && at + i < o.length; i++) {
    const t = i / SR;
    o[at + i] += (rnd() * Math.exp(-t * 18) * 0.8 + Math.sin(2 * Math.PI * 190 * t) * Math.exp(-t * 25) * 0.5) * amp;
  }
}
function hat(o: Float32Array, at: number, amp = 0.25) {
  const n = Math.floor(0.05 * SR);
  let prev = 0;
  for (let i = 0; i < n && at + i < o.length; i++) {
    const w = rnd();
    const hp = w - prev; // crude high-pass
    prev = w;
    o[at + i] += hp * Math.exp((-i / SR) * 70) * amp;
  }
}
function tone(o: Float32Array, at: number, dur: number, freq: number, amp: number, harm = 3, decay = 3) {
  const n = Math.floor(dur * SR);
  for (let i = 0; i < n && at + i < o.length; i++) {
    const t = i / SR;
    let v = 0;
    for (let h = 1; h <= harm; h++) v += Math.sin(2 * Math.PI * freq * h * t) / (h * h);
    const env = Math.min(1, t * 200) * Math.exp(-t * decay) * Math.min(1, (n - i) / 400);
    o[at + i] += v * env * amp;
  }
}
const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
const stereo = (m: Float32Array): Pcm => ({ sr: SR, ch: [m, m.slice()] });

export function drumLoop(bpm = 92, bars = 2): Pcm {
  seed = 99;
  const step = (60 / bpm / 4) * SR;
  const o = new Float32Array(Math.round(bars * 16 * step));
  for (let s = 0; s < bars * 16; s++) {
    const at = Math.round(s * step);
    const b = s % 16;
    if (b === 0 || b === 10) kick(o, at);
    if (b === 4 || b === 12) snare(o, at);
    if (b % 2 === 0) hat(o, at, b % 4 === 2 ? 0.3 : 0.18);
  }
  return stereo(o);
}

export function bassLoop(bpm = 92, bars = 2, rootMidi = 33): Pcm {
  const beat = (60 / bpm) * SR;
  const o = new Float32Array(Math.round(bars * 4 * beat));
  const notes = [0, 0, 3, 5, 0, 0, 7, 5];
  for (let i = 0; i < bars * 4; i++) tone(o, Math.round(i * beat), (60 / bpm) * 0.9, mtof(rootMidi + notes[i % notes.length]), 0.5, 2, 2);
  return stereo(o);
}

export function keysLoop(bpm = 92, bars = 2, rootMidi = 57): Pcm {
  const bar = (240 / bpm) * SR;
  const o = new Float32Array(Math.round(bars * bar));
  const chords = [[0, 3, 7, 10], [5, 8, 12, 15], [-2, 2, 5, 9], [3, 7, 10, 14]];
  for (let b = 0; b < bars * 2; b++) {
    const ch = chords[b % chords.length];
    for (const n of ch) tone(o, Math.round((b * bar) / 2), (120 / bpm) * 0.95, mtof(rootMidi + n), 0.12, 4, 1.2);
  }
  return stereo(o);
}

export function kickShot(): Pcm {
  const o = new Float32Array(Math.floor(0.5 * SR));
  kick(o, 0);
  return stereo(o);
}
export function snareShot(): Pcm {
  seed = 7;
  const o = new Float32Array(Math.floor(0.3 * SR));
  snare(o, 0, 0.9);
  return stereo(o);
}

export interface DemoFile {
  name: string;
  wav: ArrayBuffer;
}
/** Demo kit, named like Splice files so the parser shows how naming works. Not Splice content. */
export function demoKit(): DemoFile[] {
  return [
    { name: 'QB_DEMO_92_drum_loop_dusty.wav', wav: encodeWav(drumLoop(92, 2)) },
    { name: 'QB_DEMO_92_bass_loop_deep_Am.wav', wav: encodeWav(bassLoop(92, 2)) },
    { name: 'QB_DEMO_92_keys_loop_night_Am.wav', wav: encodeWav(keysLoop(92, 2)) },
    { name: 'QB_DEMO_kick_one_shot_round.wav', wav: encodeWav(kickShot()) },
    { name: 'QB_DEMO_snare_one_shot_crack.wav', wav: encodeWav(snareShot()) },
  ];
}
