// One live AudioContext, unlocked on first tap, revived after iOS backgrounding.
// iOS 26 home-screen web apps can come back with a silent context: resume, and if that doesn't
// bring it to "running" quickly, close it and build a new one (listeners rebuild their graphs).

type Listener = (ctx: AudioContext) => void;
let ctx: AudioContext | null = null;
const listeners = new Set<Listener>();
let unlocked = false;

export function onContextReplaced(fn: Listener) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export const audioSupported = () => typeof window !== 'undefined' && !!((window as any).AudioContext || (window as any).webkitAudioContext);

function create(): AudioContext {
  const AC: typeof AudioContext = (window as any).AudioContext || (window as any).webkitAudioContext;
  if (!AC) throw new Error('This browser has no Web Audio support');
  const c = new AC({ latencyHint: 'interactive', sampleRate: 44100 } as AudioContextOptions);
  return c;
}

export function getContext(): AudioContext {
  if (!ctx || ctx.state === 'closed') {
    ctx = create();
    listeners.forEach((l) => l(ctx!));
  }
  return ctx;
}

/** Play one silent sample inside a user gesture: required by iOS Safari to start audio. */
export function unlockAudio() {
  const c = getContext();
  if (c.state !== 'running') c.resume().catch(() => {});
  if (unlocked) return;
  try {
    const b = c.createBuffer(1, 1, c.sampleRate);
    const s = c.createBufferSource();
    s.buffer = b;
    s.connect(c.destination);
    s.start(0);
    unlocked = true;
  } catch {
    /* ignore */
  }
}

export async function ensureRunning(): Promise<AudioContext> {
  let c = getContext();
  if (c.state === 'running') return c;
  try {
    await Promise.race([c.resume(), new Promise((r) => setTimeout(r, 400))]);
  } catch {
    /* ignore */
  }
  if ((c.state as string) !== 'running') {
    // Known iOS 26 PWA bug: the old context stays "suspended"/"interrupted" forever. Replace it.
    try {
      await c.close();
    } catch {
      /* ignore */
    }
    ctx = null;
    unlocked = false;
    c = getContext();
    unlockAudio();
    try {
      await Promise.race([c.resume(), new Promise((r) => setTimeout(r, 400))]);
    } catch {
      /* ignore */
    }
  }
  return c;
}

let installed = false;
export function installAudioLifecycle() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  const revive = () => {
    if (document.visibilityState === 'visible' && ctx) ensureRunning();
  };
  document.addEventListener('visibilitychange', revive);
  window.addEventListener('pageshow', revive);
  window.addEventListener('focus', revive);
  // First tap anywhere unlocks audio (iOS).
  const first = () => {
    if (!audioSupported()) return;
    try {
      unlockAudio();
    } catch {
      return;
    }
    window.removeEventListener('pointerdown', first, true);
    window.removeEventListener('touchend', first, true);
  };
  window.addEventListener('pointerdown', first, true);
  window.addEventListener('touchend', first, true);
}

export function pcmToBuffer(c: BaseAudioContext, p: { sr: number; ch: Float32Array[] }): AudioBuffer {
  const len = Math.max(1, p.ch[0].length);
  const b = c.createBuffer(p.ch.length, len, p.sr);
  p.ch.forEach((d, i) => b.copyToChannel(d as Float32Array<ArrayBuffer>, i));
  return b;
}

export function bufferToPcm(b: AudioBuffer): { sr: number; ch: Float32Array[] } {
  const ch: Float32Array[] = [];
  for (let i = 0; i < b.numberOfChannels; i++) ch.push(b.getChannelData(i).slice());
  return { sr: b.sampleRate, ch };
}

/** Decode any audio file the browser supports, resampled to 44.1k. */
export async function decodeAudio(data: ArrayBuffer): Promise<{ sr: number; ch: Float32Array[] }> {
  const OAC: typeof OfflineAudioContext = (window as any).OfflineAudioContext || (window as any).webkitOfflineAudioContext;
  const c = new OAC(2, 1, 44100);
  const b = await c.decodeAudioData(data.slice(0));
  return bufferToPcm(b);
}
