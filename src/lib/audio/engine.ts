// Shared engine: prepare (stretch/pitch, cached once) + mixer graph + step scheduling.
// The exact same scheduleStep() drives live playback and the offline WAV render.
import type { Project, Sample, Track, Step } from '../model';
import { stepsFor } from '../model';
import { keyShift, parseKeyString, barsAt } from '../parse';
import { type Pcm, pcmLength, reversePcm, concatPcm, slicePcm, declick, varispeed } from './dsp';
import { stretchLoop, shiftShot } from './stretch';
import { decodeAudio, pcmToBuffer } from './context';
import * as db from '../db';
import { ratchetTimes, stepDur, type Segment } from '../timing';

// ---------- decoding + preparation caches ----------
const decoded = new Map<string, Promise<Pcm>>();
const prepared = new Map<string, Promise<Pcm>>();
const preparedSync = new Map<string, Pcm>();

export function loadSamplePcm(sampleId: string): Promise<Pcm> {
  let p = decoded.get(sampleId);
  if (!p) {
    p = (async () => {
      const data = await db.get<ArrayBuffer>('audio', sampleId);
      if (!data) throw new Error('missing-audio');
      return decodeAudio(data);
    })();
    decoded.set(sampleId, p);
    p.catch(() => decoded.delete(sampleId));
  }
  return p;
}

export function forgetSample(sampleId: string) {
  decoded.delete(sampleId);
  for (const k of [...prepared.keys()]) if (k.startsWith(sampleId + '|')) { prepared.delete(k); preparedSync.delete(k); }
}

export function semitonesFor(project: Project, sample: Sample): number {
  if (!project.matchKey || !project.key || !sample.key) return 0;
  return keyShift(parseKeyString(sample.key), parseKeyString(project.key), 3) ?? 0;
}

/** Time factor (output length / input length) for a loop track. */
export function loopTimeFactor(project: Project, track: Track, sample: Sample): number {
  const tempo = sample.bpm ? sample.bpm / project.bpm : 1;
  const half = track.half !== 'off' ? 2 : 1;
  const dbl = track.double ? 0.5 : 1;
  return tempo * half * dbl;
}

export function prepKey(project: Project, track: Track, sample: Sample): string {
  const semis = semitonesFor(project, sample);
  if (track.mode === 'shot' || sample.kind === 'oneshot') return `${sample.id}|shot|${semis}|${track.half === 'tape' ? 't' : ''}`;
  return `${sample.id}|loop|${loopTimeFactor(project, track, sample).toFixed(5)}|${semis}|${track.half}`;
}

/** Bars this track's loop spans after stretching. */
export function trackLoopBars(project: Project, track: Track, sample: Sample): number {
  if (!sample.bpm) return Math.max(1, barsAt(sample.duration, project.bpm));
  const bars = barsAt(sample.duration, sample.bpm);
  const half = track.half !== 'off' ? 2 : 1;
  const dbl = track.double ? 0.5 : 1;
  return Math.max(0.25, bars * half * dbl);
}

export function prepare(project: Project, track: Track, sample: Sample): Promise<Pcm> {
  const key = prepKey(project, track, sample);
  let p = prepared.get(key);
  if (!p) {
    p = (async () => {
      const src = await loadSamplePcm(sample.id);
      const semis = semitonesFor(project, sample);
      let out: Pcm;
      if (track.mode === 'shot' || sample.kind === 'oneshot') {
        out = await shiftShot(src, semis);
        if (track.half === 'tape') out = varispeed(out, 0.5);
      } else if (track.half === 'tape') {
        // Tape: tempo-match first (pitch kept), then varispeed 0.5 (half speed, octave down).
        const tf = loopTimeFactor(project, track, sample) / 2;
        out = varispeed(await stretchLoop(src, tf, semis), 0.5);
      } else {
        out = await stretchLoop(src, loopTimeFactor(project, track, sample), semis);
      }
      preparedSync.set(key, out);
      return out;
    })();
    prepared.set(key, p);
    p.catch(() => prepared.delete(key));
  }
  return p;
}

export function preparedNow(project: Project, track: Track, sample: Sample): Pcm | undefined {
  return preparedSync.get(prepKey(project, track, sample));
}

/** Prepare every track (in parallel queue). Resolves when all ready; failures are skipped. */
export async function prepareAll(project: Project, samples: Map<string, Sample>) {
  await Promise.all(
    project.tracks.map((t) => {
      const s = t.sampleId ? samples.get(t.sampleId) : undefined;
      return s && s.hasAudio ? prepare(project, t, s).catch((e) => console.warn('prepare failed', s.originalName, e)) : null;
    }),
  );
}

// ---------- chop variants (cheap, sync, cached) ----------
const variantCache = new WeakMap<Pcm, Map<string, Pcm>>();
export function chopPcm(src: Pcm, start: number, end: number, dir: 'fwd' | 'rev' | 'pingpong', reverse: boolean): Pcm {
  let m = variantCache.get(src);
  if (!m) variantCache.set(src, (m = new Map()));
  const k = `${start.toFixed(5)}:${end.toFixed(5)}:${dir}:${reverse ? 1 : 0}`;
  let v = m.get(k);
  if (!v) {
    const n = pcmLength(src);
    let s = declick(slicePcm(src, start * n, end * n), 2);
    let d = dir;
    if (reverse) d = d === 'fwd' ? 'rev' : d === 'rev' ? 'fwd' : 'pingpong';
    if (d === 'rev') s = reversePcm(s);
    if (d === 'pingpong') s = concatPcm(s, reversePcm(s));
    v = s;
    m.set(k, v);
  }
  return v;
}
const revCache = new WeakMap<Pcm, Pcm>();
function reversed(p: Pcm): Pcm {
  let r = revCache.get(p);
  if (!r) revCache.set(p, (r = reversePcm(p)));
  return r;
}

// ---------- mixer graph ----------
const bufCache = new WeakMap<BaseAudioContext, WeakMap<Pcm, AudioBuffer>>();
function bufferFor(ctx: BaseAudioContext, p: Pcm): AudioBuffer {
  let m = bufCache.get(ctx);
  if (!m) bufCache.set(ctx, (m = new WeakMap()));
  let b = m.get(p);
  if (!b) m.set(p, (b = pcmToBuffer(ctx, p)));
  return b;
}

interface TrackNodes {
  input: GainNode;
  duck: GainNode;
  lowcut: BiquadFilterNode;
  pan: StereoPannerNode | null;
  vol: GainNode;
  lastVoice: { src: AudioBufferSourceNode; gain: GainNode } | null;
}

export class Graph {
  master: GainNode;
  limiter: DynamicsCompressorNode;
  tracks = new Map<string, TrackNodes>();
  constructor(public ctx: BaseAudioContext, dest: AudioNode) {
    this.master = ctx.createGain();
    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -6;
    this.limiter.knee.value = 3;
    this.limiter.ratio.value = 12;
    this.limiter.attack.value = 0.003;
    this.limiter.release.value = 0.15;
    this.master.gain.value = 0.8;
    this.master.connect(this.limiter);
    this.limiter.connect(dest);
  }
  nodes(t: Track): TrackNodes {
    let n = this.tracks.get(t.id);
    if (!n) {
      const c = this.ctx;
      const input = c.createGain();
      const duck = c.createGain();
      const lowcut = c.createBiquadFilter();
      lowcut.type = 'highpass';
      lowcut.Q.value = 0.7;
      const pan = typeof c.createStereoPanner === 'function' ? c.createStereoPanner() : null;
      const vol = c.createGain();
      input.connect(lowcut);
      lowcut.connect(duck);
      if (pan) {
        duck.connect(pan);
        pan.connect(vol);
      } else duck.connect(vol);
      vol.connect(this.master);
      n = { input, duck, lowcut, pan, vol, lastVoice: null };
      this.tracks.set(t.id, n);
    }
    return n;
  }
  /** Apply mixer settings (volume, pan, mute/solo, low-cut). */
  sync(project: Project) {
    const anySolo = project.tracks.some((t) => t.solo);
    const now = this.ctx.currentTime;
    for (const t of project.tracks) {
      const n = this.nodes(t);
      const audible = !t.mute && (!anySolo || t.solo);
      n.vol.gain.setTargetAtTime(audible ? t.vol : 0, now, 0.015);
      if (n.pan) n.pan.pan.setTargetAtTime(t.pan, now, 0.015);
      n.lowcut.frequency.setTargetAtTime(t.lowCut ? 150 : 10, now, 0.015);
    }
  }
  disconnect() {
    try {
      this.limiter.disconnect();
    } catch {
      /* ignore */
    }
  }
}

export interface StepContext {
  graph: Graph;
  project: Project;
  samples: Map<string, Sample>;
}

function audible(project: Project, t: Track) {
  const anySolo = project.tracks.some((x) => x.solo);
  return !t.mute && (!anySolo || t.solo);
}

/** Schedule one 16th step (local index within the pattern) at audio time `time`. */
export function scheduleStep(sc: StepContext, patternId: keyof Project['patterns'], local: number, time: number) {
  const { graph, project, samples } = sc;
  const pat = project.patterns[patternId];
  const ctx = graph.ctx;
  const sd = stepDur(project.bpm);
  let drumHit = false;
  for (const t of project.tracks) {
    if (!t.sampleId) continue;
    const s = samples.get(t.sampleId);
    if (!s) continue;
    const steps = stepsFor(pat, t.id);
    const st: Step | undefined = steps[local % steps.length];
    if (!st || !st.on) continue;
    if (!audible(project, t)) continue;
    const prep = preparedNow(project, t, s);
    if (!prep) continue;
    const nodes = graph.nodes(t);
    for (const when of ratchetTimes(time, project.bpm, st.ratchet || 1)) {
      let pcm: Pcm = prep;
      let rate = 1;
      let maxDur = Infinity;
      if (t.mode === 'chop' && t.pads.length && t.slices.length) {
        const pad = t.pads[(st.pad ?? 0) % t.pads.length];
        const sl = t.slices[pad.slice % t.slices.length];
        pcm = chopPcm(prep, sl.start, sl.end, pad.dir, st.rev);
        rate = Math.pow(2, pad.pitch / 12);
      } else if (st.rev) {
        pcm = reversed(prep);
      }
      if ((st.ratchet || 1) > 1) maxDur = (sd / st.ratchet) * 0.98;
      const src = ctx.createBufferSource();
      src.buffer = bufferFor(ctx, pcm);
      src.playbackRate.value = rate;
      const g = ctx.createGain();
      const vel = Math.max(0.05, Math.min(1, st.vel ?? 0.9));
      g.gain.value = vel * vel * 0.9 + 0.1 * vel;
      src.connect(g);
      g.connect(nodes.input);
      // Loops and chops are mono per track: a new trigger chokes the previous voice (8ms fade).
      if (t.mode !== 'shot' && nodes.lastVoice) {
        const lv = nodes.lastVoice;
        try {
          lv.gain.gain.setValueAtTime(lv.gain.gain.value, when);
          lv.gain.gain.linearRampToValueAtTime(0, when + 0.008);
          lv.src.stop(when + 0.01);
        } catch {
          /* already stopped */
        }
      }
      src.start(when);
      if (maxDur !== Infinity) {
        g.gain.setValueAtTime(g.gain.value, when + maxDur - 0.004);
        g.gain.linearRampToValueAtTime(0, when + maxDur);
        src.stop(when + maxDur + 0.005);
      }
      nodes.lastVoice = { src, gain: g };
    }
    if (s.category === 'drums' || s.category === 'perc') drumHit = true;
  }
  if (drumHit) {
    for (const t of project.tracks) {
      if (!t.duck) continue;
      const g = graph.nodes(t).duck.gain;
      g.setTargetAtTime(0.4, time, 0.008);
      g.setTargetAtTime(1, time + 0.09, 0.12);
    }
  }
}

/** Local step index + pattern for an absolute step in song order. */
export function songStep(segments: Segment[], abs: number): { pattern: Segment['pattern']; local: number } | null {
  const bar = Math.floor(abs / 16);
  for (const s of segments) {
    if (bar >= s.startBar && bar < s.startBar + s.bars) return { pattern: s.pattern, local: (bar - s.startBar) * 16 + (abs % 16) };
  }
  return null;
}
