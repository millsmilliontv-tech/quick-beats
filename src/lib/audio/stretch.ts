// Time-stretch / pitch-shift pre-rendering with Signalsmith Stretch (WASM AudioWorklet) inside an
// OfflineAudioContext. Each result is rendered ONCE and cached; playback is then plain buffer playback.
// Falls back to an in-JS WSOLA if the worklet can't run offline (old Safari).
import { type Pcm, pcmLength, toStereo, wsola, pitchShiftFallback, varispeed, fitLength } from './dsp';

let engineName: 'signalsmith' | 'wsola' | null = null;
export const stretchEngine = () => engineName;

let chain: Promise<unknown> = Promise.resolve();
/** Serialize renders: one OfflineAudioContext at a time keeps phones responsive. */
function queued<T>(fn: () => Promise<T>): Promise<T> {
  const p = chain.then(fn, fn);
  chain = p.catch(() => {});
  return p;
}

async function signalsmith(input: Pcm, timeFactor: number, semitones: number, outStart: number, outLen: number): Promise<Pcm> {
  const { default: SignalsmithStretch } = await import('signalsmith-stretch');
  const st = toStereo(input);
  const inLen = pcmLength(st);
  const total = Math.ceil(inLen * timeFactor) + Math.ceil(0.05 * st.sr);
  const OAC: typeof OfflineAudioContext = (window as any).OfflineAudioContext || (window as any).webkitOfflineAudioContext;
  const ctx = new OAC(2, total, st.sr);
  const node: any = await (SignalsmithStretch as any)(ctx);
  node.connect(ctx.destination);
  await node.addBuffers(st.ch.map((c) => c.slice()));
  await node.schedule({ output: 0, input: 0, rate: 1 / timeFactor, semitones, active: true });
  const out = await ctx.startRendering();
  const ch = [0, 1].map((i) => {
    const full = out.getChannelData(i);
    return fitLength(full.slice(outStart, outStart + outLen), outLen);
  });
  return { sr: st.sr, ch };
}

/**
 * Stretch a loop to `timeFactor` x its length (and shift by semitones), seamless at the loop point:
 * the loop is rendered as 3 copies and the middle one is kept.
 */
export function stretchLoop(loop: Pcm, timeFactor: number, semitones = 0): Promise<Pcm> {
  return queued(async () => {
    const n = pcmLength(loop);
    const outLen = Math.round(n * timeFactor);
    if (Math.abs(timeFactor - 1) < 1e-4 && !semitones) return loop;
    const three: Pcm = { sr: loop.sr, ch: loop.ch.map((c) => { const o = new Float32Array(n * 3); o.set(c); o.set(c, n); o.set(c, 2 * n); return o; }) };
    if (engineName !== 'wsola') {
      try {
        const r = await withTimeout(signalsmith(three, timeFactor, semitones, outLen, outLen), 20000);
        engineName = 'signalsmith';
        return r;
      } catch (e) {
        console.warn('Signalsmith offline render failed, using WSOLA fallback', e);
        engineName = 'wsola';
      }
    }
    let r = wsola(three, timeFactor);
    if (semitones) r = pitchShiftFallback(r, semitones);
    return { sr: loop.sr, ch: r.ch.map((c) => fitLength(c.slice(outLen, 2 * outLen), outLen)) };
  });
}

/** Pitch-shift a one-shot keeping its length. */
export function shiftShot(shot: Pcm, semitones: number): Promise<Pcm> {
  if (!semitones) return Promise.resolve(shot);
  return queued(async () => {
    const n = pcmLength(shot);
    const pad = Math.round(0.1 * shot.sr);
    const padded: Pcm = { sr: shot.sr, ch: shot.ch.map((c) => { const o = new Float32Array(n + pad * 3); o.set(c, pad); return o; }) };
    if (engineName !== 'wsola') {
      try {
        const r = await withTimeout(signalsmith(padded, 1, semitones, pad, n + pad), 20000);
        engineName = 'signalsmith';
        return r;
      } catch {
        engineName = 'wsola';
      }
    }
    return pitchShiftFallback(shot, semitones);
  });
}

/** Tape-style: varispeed (pitch follows speed). */
export function tape(p: Pcm, rate: number): Pcm {
  return varispeed(p, rate);
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error('stretch timeout')), ms);
    p.then((v) => { clearTimeout(t); res(v); }, (e) => { clearTimeout(t); rej(e); });
  });
}
