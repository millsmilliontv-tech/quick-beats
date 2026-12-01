// Offline render of the full arrangement -> 44.1 kHz 16-bit stereo WAV.
import type { Project, Sample } from '../model';
import { planRender, stepTime } from '../timing';
import { Graph, prepareAll, scheduleStep, songStep } from './engine';
import { encodeWav, type Pcm, peakOf } from './dsp';
import { bufferToPcm } from './context';

export interface RenderResult {
  wav: ArrayBuffer;
  seconds: number;
  pcm: Pcm;
}

export async function renderProject(project: Project, samples: Map<string, Sample>, onProgress?: (f: number) => void): Promise<RenderResult> {
  await prepareAll(project, samples);
  onProgress?.(0.3);
  const plan = planRender(project);
  const sr = 44100;
  const OAC: typeof OfflineAudioContext = (window as any).OfflineAudioContext || (window as any).webkitOfflineAudioContext;
  const ctx = new OAC(2, Math.ceil(plan.renderSec * sr), sr);
  const fade = ctx.createGain();
  fade.connect(ctx.destination);
  const graph = new Graph(ctx, fade);
  graph.sync(project);
  // Graph.sync uses setTargetAtTime from t=0: pin values so the first notes aren't ramping.
  for (const t of project.tracks) {
    const n = graph.nodes(t);
    const anySolo = project.tracks.some((x) => x.solo);
    n.vol.gain.setValueAtTime(!t.mute && (!anySolo || t.solo) ? t.vol : 0, 0);
    n.lowcut.frequency.setValueAtTime(t.lowCut ? 150 : 10, 0);
    if (n.pan) n.pan.pan.setValueAtTime(t.pan, 0);
  }
  if (plan.fadeSec > 0) {
    fade.gain.setValueAtTime(1, Math.max(0, plan.renderSec - plan.fadeSec));
    fade.gain.linearRampToValueAtTime(0, plan.renderSec);
  }
  const totalSteps = plan.totalBars * 16;
  const sc = { graph, project, samples };
  for (let abs = 0; abs < totalSteps; abs++) {
    const t = stepTime(abs, project.bpm, project.swing, 0.0);
    if (t >= plan.renderSec) break;
    const m = songStep(plan.segments, abs);
    if (m) scheduleStep(sc, m.pattern, m.local, t);
  }
  onProgress?.(0.5);
  const out = await ctx.startRendering();
  onProgress?.(0.85);
  const pcm = bufferToPcm(out);
  // Peak-normalize to -1 dBFS (the limiter already tamed transients).
  const peak = peakOf(pcm);
  if (peak > 0.0001) {
    const g = Math.pow(10, -1 / 20) / peak;
    if (g < 4) for (const c of pcm.ch) for (let i = 0; i < c.length; i++) c[i] *= g;
  }
  const wav = encodeWav(pcm);
  onProgress?.(1);
  return { wav, seconds: plan.renderSec, pcm };
}
