// Live playback: lookahead scheduler + shared engine. Also library previews and pad auditions.
import type { PatternId, Project, Sample } from '../model';
import { LookaheadScheduler, planRender } from '../timing';
import { Graph, prepareAll, scheduleStep, songStep, chopPcm, prepare, loadSamplePcm } from './engine';
import { ensureRunning, getContext, onContextReplaced, pcmToBuffer, unlockAudio } from './context';

type Getter = () => { project: Project; samples: Map<string, Sample>; mode: 'pattern' | 'song'; pattern: PatternId };

export class Player {
  graph: Graph | null = null;
  sched: LookaheadScheduler | null = null;
  playing = false;
  onState?: (playing: boolean) => void;
  private lastBpm = 0;
  constructor(private get: Getter) {
    onContextReplaced(() => {
      // iOS revived/replaced context: rebuild graph and resume where we were.
      const was = this.playing;
      this.graph = null;
      if (was) {
        this.stop();
        this.play();
      }
    });
  }

  private ensureGraph() {
    const ctx = getContext();
    if (!this.graph || this.graph.ctx !== ctx) this.graph = new Graph(ctx, ctx.destination);
    return this.graph;
  }

  async play() {
    unlockAudio();
    const ctx = await ensureRunning();
    const { project, samples } = this.get();
    await prepareAll(project, samples);
    stopPreview();
    const graph = this.ensureGraph();
    graph.sync(project);
    this.lastBpm = project.bpm;
    this.sched = new LookaheadScheduler(
      () => ctx.currentTime,
      () => this.get().project.bpm,
      () => this.get().project.swing,
      (abs, time) => {
        const g = this.get();
        if (g.mode === 'song') {
          const plan = planRender(g.project);
          const m = songStep(plan.segments, abs % (plan.totalBars * 16));
          if (m) scheduleStep({ graph, project: g.project, samples: g.samples }, m.pattern, m.local, time);
        } else {
          const bars = g.pattern === 'F' ? 1 : g.project.patterns[g.pattern].bars;
          scheduleStep({ graph, project: g.project, samples: g.samples }, g.pattern, abs % (bars * 16), time);
        }
      },
    );
    this.sched.start();
    this.playing = true;
    this.onState?.(true);
  }

  stop() {
    this.sched?.stop();
    this.sched = null;
    this.playing = false;
    if (this.graph) {
      // Fade out and drop the graph so hanging voices stop.
      const g = this.graph;
      const t = g.ctx.currentTime;
      g.master.gain.setTargetAtTime(0, t, 0.02);
      setTimeout(() => g.disconnect(), 150);
      this.graph = null;
    }
    this.onState?.(false);
  }

  toggle() {
    if (this.playing) this.stop();
    else return this.play();
  }

  /** Called on every project edit while playing: mixer + tempo changes apply live. */
  update() {
    if (!this.playing || !this.graph || !this.sched) return;
    const { project, samples } = this.get();
    this.graph.sync(project);
    if (project.bpm !== this.lastBpm) {
      this.sched.retime(this.lastBpm);
      this.lastBpm = project.bpm;
    }
    prepareAll(project, samples); // new tracks become audible as soon as they're ready
  }

  /** Current absolute step for the playhead. */
  position(): number {
    if (!this.sched || !this.graph) return -1;
    return this.sched.positionAt(this.graph.ctx.currentTime);
  }
}

// ---------- previews ----------
let previewSrc: AudioBufferSourceNode | null = null;
export function stopPreview() {
  try {
    previewSrc?.stop();
  } catch {
    /* ignore */
  }
  previewSrc = null;
}

export async function previewSample(sample: Sample, onEnd?: () => void) {
  unlockAudio();
  const ctx = await ensureRunning();
  stopPreview();
  const pcm = await loadSamplePcm(sample.id);
  const src = ctx.createBufferSource();
  src.buffer = pcmToBuffer(ctx, pcm);
  const g = ctx.createGain();
  g.gain.value = 0.8;
  src.connect(g).connect(ctx.destination);
  src.onended = () => {
    if (previewSrc === src) previewSrc = null;
    onEnd?.();
  };
  src.start();
  previewSrc = src;
}

export async function auditionPad(project: Project, sample: Sample, trackId: string, padIndex: number) {
  unlockAudio();
  const ctx = await ensureRunning();
  const t = project.tracks.find((x) => x.id === trackId);
  if (!t) return;
  const prep = await prepare(project, t, sample);
  const pad = t.pads[padIndex];
  const sl = t.slices[pad.slice];
  const pcm = chopPcm(prep, sl.start, sl.end, pad.dir, false);
  stopPreview();
  const src = ctx.createBufferSource();
  src.buffer = pcmToBuffer(ctx, pcm);
  src.playbackRate.value = Math.pow(2, pad.pitch / 12);
  src.connect(ctx.destination);
  src.start();
  previewSrc = src;
}
