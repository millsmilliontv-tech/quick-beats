// Timing math + lookahead scheduler. Pure and unit-tested; the audio engine plugs in a clock and a callback.
import type { PatternId, Project } from './model';

export const stepDur = (bpm: number) => 60 / bpm / 4;
export const barDur = (bpm: number) => 240 / bpm;

/** Time of a 16th step, with swing delaying the off-beat 16ths by swing * one step. */
export function stepTime(index: number, bpm: number, swing: number, origin = 0): number {
  const d = stepDur(bpm);
  return origin + index * d + (index % 2 === 1 ? swing * d : 0);
}

/** Ratchet: n evenly spaced hits inside one step. */
export function ratchetTimes(t: number, bpm: number, n: number): number[] {
  const d = stepDur(bpm) / n;
  return Array.from({ length: n }, (_, k) => t + k * d);
}

export interface Segment {
  pattern: PatternId;
  startBar: number;
  bars: number;
}

/** Bars needed to cover `seconds` at bpm. */
export function barsFor(seconds: number, bpm: number): number {
  return Math.max(1, Math.ceil(seconds / barDur(bpm) - 1e-9));
}

/** Repeat the chain until totalBars is filled; the last segment may be cut short. */
export function expandChain(chain: PatternId[], patternBars: (p: PatternId) => number, totalBars: number): Segment[] {
  const c = chain.length ? chain : (['A'] as PatternId[]);
  const out: Segment[] = [];
  let bar = 0;
  let i = 0;
  while (bar < totalBars) {
    const p = c[i % c.length];
    const len = Math.min(p === 'F' ? 1 : patternBars(p), totalBars - bar);
    out.push({ pattern: p, startBar: bar, bars: len });
    bar += len;
    i++;
    if (i > 10000) break;
  }
  return out;
}

export interface RenderPlan {
  segments: Segment[];
  totalBars: number;
  musicSec: number; // length of the bars
  renderSec: number; // final file length
  fadeSec: number;
}

/** Plan the final render: exact target length with fade-out, or whole bars when fade is off. */
export function planRender(p: Project): RenderPlan {
  const target = Math.max(5, p.lengthSec);
  const bd = barDur(p.bpm);
  let totalBars: number;
  let renderSec: number;
  let fadeSec = 0;
  if (p.fadeOut) {
    totalBars = barsFor(target, p.bpm);
    renderSec = target;
    fadeSec = Math.min(4, Math.max(1.5, 2 * bd), target / 4);
  } else {
    totalBars = Math.max(1, Math.round(target / bd));
    renderSec = totalBars * bd + 1; // 1s tail for decays
  }
  const segments = expandChain(p.chain, (id) => p.patterns[id].bars, totalBars);
  return { segments, totalBars, musicSec: totalBars * bd, renderSec, fadeSec };
}

/** Map an absolute bar to the pattern playing there. */
export function patternAtBar(segments: Segment[], bar: number): { seg: Segment; barInSeg: number } | null {
  for (const s of segments) if (bar >= s.startBar && bar < s.startBar + s.bars) return { seg: s, barInSeg: bar - s.startBar };
  return null;
}

/**
 * Classic Web Audio lookahead scheduler: a timer wakes every `intervalMs` and schedules every step
 * whose time falls before now + lookahead. Never schedules a step twice, never schedules the past.
 */
export class LookaheadScheduler {
  nextStep = 0;
  origin = 0;
  running = false;
  private timer: any = null;
  constructor(
    private now: () => number,
    private getBpm: () => number,
    private getSwing: () => number,
    private onStep: (index: number, time: number) => void,
    public lookahead = 0.12,
    public intervalMs = 25,
  ) {}

  start(at?: number) {
    this.origin = at ?? this.now() + 0.06;
    this.nextStep = 0;
    this.running = true;
    this.tick();
    if (typeof setInterval !== 'undefined') this.timer = setInterval(() => this.tick(), this.intervalMs);
  }
  stop() {
    this.running = false;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
  /** Re-anchor so a tempo change keeps the current position. */
  retime(oldBpm: number) {
    const pos = this.nextStep;
    const tOld = this.origin + pos * stepDur(oldBpm);
    this.origin = tOld - pos * stepDur(this.getBpm());
  }
  tick(): number {
    if (!this.running) return 0;
    let n = 0;
    const horizon = this.now() + this.lookahead;
    for (;;) {
      const t = stepTime(this.nextStep, this.getBpm(), this.getSwing(), this.origin);
      if (t >= horizon) break;
      // If we fell behind (tab was throttled), skip late steps instead of firing a burst.
      if (t >= this.now() - 0.02) this.onStep(this.nextStep, t);
      this.nextStep++;
      if (++n > 512) break;
    }
    return n;
  }
  /** Current playing step (for the UI playhead). */
  positionAt(time: number): number {
    return Math.max(0, Math.floor((time - this.origin) / stepDur(this.getBpm())));
  }
}
