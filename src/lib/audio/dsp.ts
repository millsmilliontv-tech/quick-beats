// Plain DSP on PCM arrays (no AudioContext): resample, reverse, slices, transients, WSOLA fallback, WAV.

export interface Pcm {
  sr: number;
  ch: Float32Array[]; // 1 or 2 channels, equal length
}

export const pcmLength = (p: Pcm) => p.ch[0]?.length ?? 0;
export const pcmDuration = (p: Pcm) => pcmLength(p) / p.sr;

export function toStereo(p: Pcm): Pcm {
  if (p.ch.length >= 2) return { sr: p.sr, ch: [p.ch[0], p.ch[1]] };
  return { sr: p.sr, ch: [p.ch[0], p.ch[0].slice()] };
}

export function slicePcm(p: Pcm, start: number, end: number): Pcm {
  const a = Math.max(0, Math.floor(start)), b = Math.min(pcmLength(p), Math.floor(end));
  return { sr: p.sr, ch: p.ch.map((c) => c.slice(a, Math.max(a, b))) };
}

export function reversePcm(p: Pcm): Pcm {
  return { sr: p.sr, ch: p.ch.map((c) => c.slice().reverse()) };
}

export function concatPcm(a: Pcm, b: Pcm): Pcm {
  return {
    sr: a.sr,
    ch: a.ch.map((c, i) => {
      const o = new Float32Array(c.length + b.ch[i].length);
      o.set(c);
      o.set(b.ch[i], c.length);
      return o;
    }),
  };
}

/** Linear-interpolation resample by `rate` (rate 0.5 = twice as long, an octave down: "tape"). */
export function varispeed(p: Pcm, rate: number): Pcm {
  const n = pcmLength(p);
  const outLen = Math.max(1, Math.floor(n / rate));
  return {
    sr: p.sr,
    ch: p.ch.map((c) => {
      const o = new Float32Array(outLen);
      for (let i = 0; i < outLen; i++) {
        const x = i * rate;
        const j = Math.floor(x);
        const f = x - j;
        const a = c[j] ?? 0, b = c[j + 1] ?? 0;
        o[i] = a + (b - a) * f;
      }
      return o;
    }),
  };
}

/** Short linear fades at both ends to kill clicks. */
export function declick(p: Pcm, ms = 3): Pcm {
  const n = pcmLength(p);
  const f = Math.min(Math.floor((p.sr * ms) / 1000), Math.floor(n / 2));
  for (const c of p.ch) {
    for (let i = 0; i < f; i++) {
      const g = i / f;
      c[i] *= g;
      c[n - 1 - i] *= g;
    }
  }
  return p;
}

/** Equal slices as fractions. */
export function equalSlices(count: number): { start: number; end: number }[] {
  return Array.from({ length: count }, (_, i) => ({ start: i / count, end: (i + 1) / count }));
}

/**
 * Onset detection: energy flux on 512-sample frames, adaptive threshold, minimum spacing.
 * Returns onset positions as fractions of the buffer (always includes 0).
 */
export function detectTransients(p: Pcm, max = 16, minGapSec = 0.09): number[] {
  const c = p.ch[0];
  const n = c.length;
  const hop = 512;
  const frames = Math.floor(n / hop);
  if (frames < 4) return [0];
  const env = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    let s = 0;
    for (let i = f * hop; i < (f + 1) * hop; i++) {
      const v = (c[i] + (p.ch[1]?.[i] ?? c[i])) * 0.5;
      s += v * v;
    }
    env[f] = Math.sqrt(s / hop);
  }
  const flux = new Float32Array(frames);
  for (let f = 1; f < frames; f++) flux[f] = Math.max(0, env[f] - env[f - 1]);
  const peaks: { f: number; v: number }[] = [];
  const W = 8;
  for (let f = 1; f < frames - 1; f++) {
    let mean = 0;
    let cnt = 0;
    for (let k = Math.max(0, f - W); k < Math.min(frames, f + W); k++) { mean += flux[k]; cnt++; }
    mean /= cnt;
    if (flux[f] > flux[f - 1] && flux[f] >= flux[f + 1] && flux[f] > mean * 1.5 && flux[f] > 0.01) peaks.push({ f, v: flux[f] });
  }
  peaks.sort((a, b) => b.v - a.v);
  const minGap = Math.ceil((minGapSec * p.sr) / hop);
  const chosen: number[] = [0];
  for (const pk of peaks) {
    if (chosen.length >= max) break;
    if (chosen.every((x) => Math.abs(x - pk.f) >= minGap)) chosen.push(pk.f);
  }
  return chosen.sort((a, b) => a - b).map((f) => (f * hop) / n);
}

export function slicesFromOnsets(onsets: number[]): { start: number; end: number }[] {
  return onsets.map((s, i) => ({ start: s, end: onsets[i + 1] ?? 1 }));
}

/**
 * WSOLA time-stretch fallback (pitch kept) for browsers where the Signalsmith worklet can't run offline.
 * timeFactor = output duration / input duration.
 */
export function wsola(p: Pcm, timeFactor: number): Pcm {
  const N = 2048, Ha = Math.round(N / 4);
  const Hs = Ha;
  const tol = 512;
  const inLen = pcmLength(p);
  const outLen = Math.max(1, Math.round(inLen * timeFactor));
  const win = new Float32Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
  const mono = p.ch.length > 1 ? p.ch[0].map((v, i) => (v + p.ch[1][i]) * 0.5) : p.ch[0];
  const out = p.ch.map(() => new Float32Array(outLen + N));
  const norm = new Float32Array(outLen + N);
  let prevIn = 0;
  for (let o = 0; o < outLen; o += Hs) {
    const target = Math.round(o / timeFactor);
    let best = Math.min(Math.max(0, target), Math.max(0, inLen - N));
    if (o > 0) {
      // choose offset around target maximizing similarity with the natural continuation of the previous frame
      const nat = prevIn + Hs;
      let bestScore = -Infinity;
      for (let d = -tol; d <= tol; d += 16) {
        const cand = target + d;
        if (cand < 0 || cand + N > inLen) continue;
        let s = 0;
        for (let i = 0; i < N / 2; i += 8) s += (mono[nat + i] ?? 0) * mono[cand + i];
        if (s > bestScore) { bestScore = s; best = cand; }
      }
    }
    for (let i = 0; i < N; i++) {
      const w = win[i];
      for (let c = 0; c < p.ch.length; c++) out[c][o + i] += (p.ch[c][best + i] ?? 0) * w;
      norm[o + i] += w;
    }
    prevIn = best;
  }
  for (let i = 0; i < outLen; i++) {
    const g = norm[i] > 1e-3 ? 1 / norm[i] : 0;
    for (const c of out) c[i] *= g;
  }
  return { sr: p.sr, ch: out.map((c) => c.slice(0, outLen)) };
}

/** Pitch shift keeping length (fallback): stretch by 2^(s/12) then resample back. */
export function pitchShiftFallback(p: Pcm, semitones: number): Pcm {
  if (!semitones) return p;
  const r = Math.pow(2, semitones / 12);
  const st = wsola(p, r);
  const back = varispeed(st, r);
  return { sr: p.sr, ch: back.ch.map((c) => fitLength(c, pcmLength(p))) };
}

export function fitLength(c: Float32Array, n: number): Float32Array {
  if (c.length === n) return c;
  const o = new Float32Array(n);
  o.set(c.subarray(0, n));
  return o;
}

/** 16-bit PCM WAV encoder. */
export function encodeWav(p: Pcm): ArrayBuffer {
  const chs = p.ch.length;
  const n = pcmLength(p);
  const bytes = 44 + n * chs * 2;
  const buf = new ArrayBuffer(bytes);
  const v = new DataView(buf);
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF');
  v.setUint32(4, bytes - 8, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, chs, true);
  v.setUint32(24, p.sr, true);
  v.setUint32(28, p.sr * chs * 2, true);
  v.setUint16(32, chs * 2, true);
  v.setUint16(34, 16, true);
  str(36, 'data');
  v.setUint32(40, n * chs * 2, true);
  let o = 44;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < chs; c++) {
      let s = p.ch[c][i];
      s = s > 1 ? 1 : s < -1 ? -1 : s;
      // TPDF dither keeps quiet fades clean in 16-bit
      const d = (Math.random() - Math.random()) / 65536;
      const x = Math.round((s + d) * 32767);
      v.setInt16(o, x < -32768 ? -32768 : x > 32767 ? 32767 : x, true);
      o += 2;
    }
  }
  return buf;
}

/** Minimal WAV reader (16/24/32-bit PCM, 32-bit float) used in tests and as a decode fallback. */
export function decodeWav(buf: ArrayBuffer): Pcm | null {
  const v = new DataView(buf);
  const tag = (o: number) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
  if (buf.byteLength < 44 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return null;
  let o = 12;
  let fmt = 1, chs = 1, sr = 44100, bits = 16;
  while (o + 8 <= buf.byteLength) {
    const id = tag(o);
    const size = v.getUint32(o + 4, true);
    if (id === 'fmt ') {
      fmt = v.getUint16(o + 8, true);
      chs = v.getUint16(o + 10, true);
      sr = v.getUint32(o + 12, true);
      bits = v.getUint16(o + 22, true);
      if (fmt === 0xfffe) fmt = v.getUint16(o + 32, true);
    } else if (id === 'data') {
      const bps = bits / 8;
      const n = Math.floor(Math.min(size, buf.byteLength - o - 8) / (bps * chs));
      const ch = Array.from({ length: chs }, () => new Float32Array(n));
      let p = o + 8;
      for (let i = 0; i < n; i++) {
        for (let c = 0; c < chs; c++) {
          let s = 0;
          if (fmt === 3 && bits === 32) s = v.getFloat32(p, true);
          else if (bits === 16) s = v.getInt16(p, true) / 32768;
          else if (bits === 24) s = ((v.getUint8(p) | (v.getUint8(p + 1) << 8) | (v.getInt8(p + 2) << 16)) / 8388608);
          else if (bits === 32) s = v.getInt32(p, true) / 2147483648;
          else if (bits === 8) s = (v.getUint8(p) - 128) / 128;
          ch[c][i] = s;
          p += bps;
        }
      }
      return { sr, ch };
    }
    o += 8 + size + (size & 1);
  }
  return null;
}

export function peakOf(p: Pcm): number {
  let m = 0;
  for (const c of p.ch) for (let i = 0; i < c.length; i++) { const a = Math.abs(c[i]); if (a > m) m = a; }
  return m;
}

/** Downsampled min/max peaks for waveform drawing. */
export function waveformPeaks(p: Pcm, buckets = 200): Float32Array {
  const c = p.ch[0];
  const out = new Float32Array(buckets);
  const per = Math.max(1, Math.floor(c.length / buckets));
  for (let b = 0; b < buckets; b++) {
    let m = 0;
    for (let i = b * per; i < Math.min(c.length, (b + 1) * per); i += 4) { const a = Math.abs(c[i]); if (a > m) m = a; }
    out[b] = m;
  }
  return out;
}
