// App state (Preact signals) + actions. UI components read signals and call these actions.
import { signal, computed } from '@preact/signals';
import type { BeatRecord, PatternId, Project, Sample, Step, Track } from './lib/model';
import { DEFAULT_MOODS, MAX_TRACKS, clone, newProject, newTrack, stepsFor, uid } from './lib/model';
import * as db from './lib/db';
import { importFiles, dropAudio, deleteSample, isPdf } from './lib/library';
import { Player, stopPreview } from './lib/audio/player';
import { trackLoopBars, prepare } from './lib/audio/engine';
import { equalSlices, detectTransients, slicesFromOnsets } from './lib/audio/dsp';
import { renderProject } from './lib/audio/render';
import { beatFolderName, type SageRequest } from './lib/beatfiles';
import * as drive from './lib/drive';
import * as sync from './lib/sync';
import { matchCertificate, pdfText } from './lib/license';
import { normalizeName } from './lib/parse';
import { demoKit } from './lib/audio/synth';
import { audioSupported } from './lib/audio/context';

export type Tab = 'home' | 'sounds' | 'build' | 'beats' | 'settings';
export const tab = signal<Tab>('home');
export const samples = signal<Sample[]>([]);
export const sampleMap = computed(() => new Map(samples.value.map((s) => [s.id, s])));
export const projects = signal<Project[]>([]);
export const project = signal<Project | null>(null);
export const beats = signal<BeatRecord[]>([]);
export const requests = signal<SageRequest[]>([]);
export const playing = signal(false);
export const playMode = signal<'pattern' | 'song'>('pattern');
export const editPattern = signal<PatternId>('A');
export const playhead = signal(-1);
export const busy = signal<string | null>(null);
export const driveState = signal<'no-client' | 'disconnected' | 'connected' | 'needs-auth'>('disconnected');
export const moods = signal<string[]>(DEFAULT_MOODS);
export const autoDelete = signal(true);
export const onboarded = signal(true);
export const iosTipSeen = signal(true);
export const certReview = signal<CertReview | null>(null);
export const pendingCleanup = signal<{ beatId: string; sampleIds: string[]; at: number } | null>(null);

export interface Toast {
  id: number;
  text: string;
  action?: { label: string; run: () => void };
}
export const toasts = signal<Toast[]>([]);
let toastId = 0;
export function toast(text: string, action?: Toast['action'], ms = 4000) {
  const t = { id: ++toastId, text, action };
  toasts.value = [...toasts.value, t];
  setTimeout(() => (toasts.value = toasts.value.filter((x) => x.id !== t.id)), ms);
}

export const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

// ---------- player ----------
export const player = new Player(() => ({ project: project.value!, samples: sampleMap.value, mode: playMode.value, pattern: editPattern.value }));
player.onState = (p) => (playing.value = p);
let raf = 0;
function loopPlayhead() {
  playhead.value = player.playing ? player.position() : -1;
  raf = requestAnimationFrame(loopPlayhead);
}

export async function togglePlay() {
  if (!project.value) return;
  if (player.playing) {
    player.stop();
    return;
  }
  const missing = project.value.tracks.some((t) => t.sampleId && !sampleMap.value.get(t.sampleId)?.hasAudio);
  if (missing) toast('Some sounds are missing: re-download them (see Missing sounds).');
  busy.value = 'Preparing sounds…';
  try {
    await player.play();
  } catch (e: any) {
    console.error(e);
    toast('Could not start audio: ' + (e?.message || e));
  } finally {
    busy.value = null;
  }
}

// ---------- boot ----------
export async function boot() {
  const [s, p, b] = await Promise.all([db.all<Sample>('samples'), db.all<Project>('projects'), db.all<BeatRecord>('beats')]);
  samples.value = s.sort((a, c) => c.addedAt - a.addedAt);
  projects.value = p.sort((a, c) => c.updatedAt - a.updatedAt);
  beats.value = b.sort((a, c) => c.createdAt - a.createdAt);
  moods.value = (await db.get<string[]>('kv', 'moods')) || DEFAULT_MOODS;
  autoDelete.value = (await db.get<boolean>('kv', 'autoDelete')) ?? true;
  onboarded.value = !!(await db.get<boolean>('kv', 'onboarded'));
  iosTipSeen.value = !!(await db.get<boolean>('kv', 'iosTip'));
  const lastId = await db.get<string>('kv', 'currentProject');
  project.value = projects.value.find((x) => x.id === lastId) || null;
  if (!audioSupported()) toast('This browser has no Web Audio: use Chrome (Android) or Safari (iPhone).', undefined, 10000);
  refreshDriveState();
  sync.initSync({ onChange: refreshBeats, onFinished: afterFinished });
  await resumeCleanup();
  await takeSharedFiles();
  db.requestPersistence();
  cancelAnimationFrame(raf);
  loopPlayhead();
  if (driveState.value === 'connected') loadRequests();
}

export function refreshDriveState() {
  if (!drive.getClientId()) driveState.value = 'no-client';
  else if (drive.hasValidToken() && drive.wasConnected()) driveState.value = 'connected';
  else if (drive.wasConnected()) driveState.value = 'needs-auth';
  else driveState.value = 'disconnected';
}

export async function connectDrive() {
  busy.value = 'Connecting Google Drive…';
  try {
    await drive.connect();
    driveState.value = 'connected';
    toast('Drive connected');
    sync.kick();
    loadRequests();
  } catch (e: any) {
    toast(e?.message || 'Could not connect');
    refreshDriveState();
  } finally {
    busy.value = null;
  }
}

/** Call at the start of a tap handler: refreshes an expired Google token while we still have the user gesture. */
export async function ensureToken() {
  if (!drive.getClientId() || !drive.wasConnected() || drive.hasValidToken()) return;
  try {
    await drive.requestToken(true);
    driveState.value = 'connected';
    sync.kick();
  } catch {
    driveState.value = 'needs-auth';
  }
}

export async function loadRequests(fromTap = false) {
  if (fromTap) await ensureToken();
  try {
    requests.value = await sync.fetchRequests();
  } catch (e) {
    if (e instanceof drive.NeedsAuth) driveState.value = 'needs-auth';
  }
}

export async function refreshSamples() {
  samples.value = (await db.all<Sample>('samples')).sort((a, c) => c.addedAt - a.addedAt);
}
export async function refreshBeats() {
  beats.value = (await db.all<BeatRecord>('beats')).sort((a, c) => c.createdAt - a.createdAt);
}

// ---------- import ----------
let taking: Promise<void> | null = null;
export function takeSharedFiles(): Promise<void> {
  // Serialize: the SW's message and the ?share=1 page load can both trigger this.
  const run = async () => {
    const url = new URL(location.href);
    if (url.searchParams.has('share')) history.replaceState(null, '', url.pathname);
    const { files, keys } = await db.readShareInbox().catch(() => ({ files: [] as File[], keys: [] as IDBValidKey[] }));
    if (!files.length) return;
    await handleFiles(files);
    await db.ackShareInbox(keys); // only now: duplicates from a double run are skipped by hash
  };
  taking = (taking || Promise.resolve()).then(run, run);
  return taking;
}

export async function handleFiles(files: File[]) {
  if (!files.length) return;
  busy.value = `Importing ${files.length} file${files.length > 1 ? 's' : ''}…`;
  try {
    const r = await importFiles(files);
    await refreshSamples();
    const parts = [];
    if (r.added.length) parts.push(`${r.added.length} added`);
    if (r.relinked.length) parts.push(`${r.relinked.length} relinked`);
    if (r.duplicates.length) parts.push(`${r.duplicates.length} already in library`);
    if (r.failed.length) parts.push(`${r.failed.length} couldn't be read`);
    if (parts.length) toast(parts.join(' · '));
    if (r.added.length && !r.pdfs.length) tab.value = 'sounds';
    for (const pdf of r.pdfs) await handleCertificate(pdf);
  } finally {
    busy.value = null;
  }
}

export async function loadDemoKit() {
  busy.value = 'Making demo sounds…';
  try {
    const files = demoKit().map((d) => new File([d.wav], d.name, { type: 'audio/wav' }));
    await importFiles(files, { demo: true });
    await refreshSamples();
  } finally {
    busy.value = null;
  }
}

/** First-run shortcut: demo kit -> new project with drums+bass+keys -> play. */
export async function playDemoBeat() {
  if (!samples.value.some((s) => s.demo)) await loadDemoKit();
  const demo = samples.value.filter((s) => s.demo);
  const p = newProject('Demo beat');
  project.value = p;
  for (const name of ['drum_loop', 'bass_loop', 'keys_loop']) {
    const s = demo.find((x) => x.originalName.includes(name));
    if (s) addTrack(s, false);
  }
  await saveProject();
  tab.value = 'build';
  await togglePlay();
}

export async function updateSample(id: string, patch: Partial<Sample>) {
  const s = await db.get<Sample>('samples', id);
  if (!s) return;
  Object.assign(s, patch);
  await db.put('samples', id, s);
  await refreshSamples();
  player.update();
}

export async function removeSample(id: string) {
  const used = projects.value.some((p) => p.tracks.some((t) => t.sampleId === id));
  if (used) await dropAudio(id);
  else await deleteSample(id);
  await refreshSamples();
}

/** Sounds not used by any project and not favorites. */
export function unusedSamples(): Sample[] {
  const used = new Set(projects.value.flatMap((p) => p.tracks.map((t) => t.sampleId)));
  if (project.value) project.value.tracks.forEach((t) => used.add(t.sampleId));
  return samples.value.filter((s) => s.hasAudio && !used.has(s.id) && !s.favorite);
}
export async function clearUnused() {
  const list = unusedSamples();
  for (const s of list) await deleteSample(s.id);
  await refreshSamples();
  toast(`Cleared ${list.length} unused sound${list.length === 1 ? '' : 's'}`);
}

// ---------- project editing with undo/redo + autosave ----------
const undoStack: string[] = [];
const redoStack: string[] = [];
export const canUndo = signal(false);
export const canRedo = signal(false);
let saveTimer: any = null;

/** Apply a mutation to the current project (recorded for undo, autosaved, applied live). */
export function edit(fn: (p: Project) => void, record = true) {
  const p = project.value;
  if (!p) return;
  if (record) {
    undoStack.push(JSON.stringify(p));
    if (undoStack.length > 100) undoStack.shift();
    redoStack.length = 0;
  }
  const next = clone(p);
  fn(next);
  next.updatedAt = Date.now();
  project.value = next;
  canUndo.value = undoStack.length > 0;
  canRedo.value = redoStack.length > 0;
  player.update();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveProject, 400);
}
export function undo() {
  const prev = undoStack.pop();
  if (!prev || !project.value) return;
  redoStack.push(JSON.stringify(project.value));
  project.value = JSON.parse(prev);
  canUndo.value = undoStack.length > 0;
  canRedo.value = true;
  player.update();
  saveProject();
}
export function redo() {
  const next = redoStack.pop();
  if (!next || !project.value) return;
  undoStack.push(JSON.stringify(project.value));
  project.value = JSON.parse(next);
  canUndo.value = true;
  canRedo.value = redoStack.length > 0;
  player.update();
  saveProject();
}

export async function saveProject() {
  const p = project.value;
  if (!p) return;
  await db.put('projects', p.id, p);
  await db.put('kv', 'currentProject', p.id);
  const others = projects.value.filter((x) => x.id !== p.id);
  projects.value = [p, ...others];
}

export function openProject(p: Project) {
  if (player.playing) player.stop();
  project.value = p;
  undoStack.length = redoStack.length = 0;
  canUndo.value = canRedo.value = false;
  db.put('kv', 'currentProject', p.id);
  tab.value = 'build';
}

export function startProject(req?: SageRequest) {
  if (player.playing) player.stop();
  const p = newProject(req ? req.videoTitle : `Beat ${new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`);
  if (req) {
    p.requestId = req.id;
    p.requestFileId = req.fileId ?? null;
    p.lengthMode = 'request';
    p.lengthSec = req.lengthSec;
    p.moods = req.mood.filter((m) => m);
    if (req.bpmMin && req.bpmMax) p.bpm = Math.round((req.bpmMin + req.bpmMax) / 2);
    if (req.bpmMin || req.bpmMax) p.bpmLocked = true;
  }
  project.value = p;
  undoStack.length = redoStack.length = 0;
  canUndo.value = canRedo.value = false;
  saveProject();
  tab.value = 'sounds';
  toast(req ? `Building for “${req.videoTitle}”: add sounds` : 'New beat: add some sounds');
}

function defaultShotSteps(s: Sample, n: number): number[] {
  const name = s.originalName.toLowerCase();
  const out: number[] = [];
  for (let bar = 0; bar < n / 16; bar++) {
    const b = bar * 16;
    if (/kick|808|bd\b/.test(name)) out.push(b, b + 10);
    else if (/snare|clap|snap|rim/.test(name)) out.push(b + 4, b + 12);
    else if (/hat|hh|shaker|tamb/.test(name)) for (let i = 0; i < 16; i += 2) out.push(b + i);
    else out.push(b);
  }
  return out;
}

export function addTrack(s: Sample, announce = true) {
  if (!project.value) startProject();
  const p0 = project.value!;
  if (p0.tracks.length >= MAX_TRACKS) {
    toast(`Max ${MAX_TRACKS} tracks: remove one first`);
    return;
  }
  edit((p) => {
    const t = newTrack(s);
    p.sampleNames[s.id] = s.originalName;
    // Project tempo defaults to the first loop's BPM; key target to the first keyed loop.
    if (!p.bpmLocked && s.kind === 'loop' && s.bpm && !p.tracks.some((x) => x.mode !== 'shot')) p.bpm = Math.round(s.bpm);
    if (!p.key && s.key && s.kind === 'loop') p.key = s.key;
    p.tracks.push(t);
    if (t.mode === 'loop') {
      const lb = trackLoopBars(p, t, s);
      const want = Math.min(8, Math.max(1, Math.pow(2, Math.ceil(Math.log2(Math.max(1, lb))))));
      for (const id of ['A', 'B', 'C', 'D'] as PatternId[]) if (p.patterns[id].bars < want && !hasAnySteps(p, id)) p.patterns[id].bars = want;
      for (const id of ['A', 'B', 'C', 'D'] as PatternId[]) {
        const st = stepsFor(p.patterns[id], t.id);
        const every = Math.max(1, Math.round(lb * 16));
        for (let i = 0; i < st.length; i += every) st[i].on = true;
      }
      const f = stepsFor(p.patterns.F, t.id);
      f[0].on = true;
    } else {
      for (const id of ['A', 'B', 'C', 'D'] as PatternId[]) {
        const st = stepsFor(p.patterns[id], t.id);
        for (const i of defaultShotSteps(s, st.length)) st[i].on = true;
      }
    }
  });
  if (announce) toast(`Added ${s.displayName}`);
}

function hasAnySteps(p: Project, id: PatternId) {
  return Object.values(p.patterns[id].steps).some((st) => st.some((x) => x.on));
}

export function removeTrack(trackId: string) {
  edit((p) => {
    p.tracks = p.tracks.filter((t) => t.id !== trackId);
    for (const id of Object.keys(p.patterns) as PatternId[]) delete p.patterns[id].steps[trackId];
  });
}

export function updateTrack(trackId: string, patch: Partial<Track>) {
  edit((p) => {
    const t = p.tracks.find((x) => x.id === trackId);
    if (t) Object.assign(t, patch);
  });
}

export function toggleStep(trackId: string, i: number) {
  edit((p) => {
    const st = stepsFor(p.patterns[editPattern.value], trackId);
    st[i].on = !st[i].on;
  });
}
export function updateStep(trackId: string, i: number, patch: Partial<Step>) {
  edit((p) => {
    const st = stepsFor(p.patterns[editPattern.value], trackId);
    Object.assign(st[i], patch, { on: true });
  });
}

/** Chop a loop: equal 4/8/16 or by transients; pads in original order; steps auto-placed at slice starts. */
export async function chopTrack(trackId: string, how: 'equal' | 'transient', count: 4 | 8 | 16) {
  const p = project.value!;
  const t = p.tracks.find((x) => x.id === trackId)!;
  const s = sampleMap.value.get(t.sampleId!)!;
  let slices = equalSlices(count);
  if (how === 'transient') {
    busy.value = 'Finding hits…';
    try {
      const prep = await prepare(p, { ...t, mode: 'chop' }, s);
      slices = slicesFromOnsets(detectTransients(prep, 16));
    } finally {
      busy.value = null;
    }
  }
  edit((np) => {
    const tt = np.tracks.find((x) => x.id === trackId)!;
    tt.mode = 'chop';
    tt.chopMode = how;
    tt.chopCount = count;
    tt.slices = slices;
    tt.pads = slices.map((_, i) => ({ slice: i, dir: 'fwd', pitch: 0 }));
    const lb = trackLoopBars(np, tt, s);
    for (const id of ['A', 'B', 'C', 'D'] as PatternId[]) {
      const pat = np.patterns[id];
      const st = stepsFor(pat, tt.id);
      st.forEach((x) => { x.on = false; x.pad = undefined; });
      const loopSteps = Math.max(1, Math.round(lb * 16));
      for (let rep = 0; rep * loopSteps < st.length; rep++) {
        slices.forEach((sl, k) => {
          const i = rep * loopSteps + Math.round(sl.start * loopSteps);
          if (i < st.length) Object.assign(st[i], { on: true, pad: k, vel: 0.9, ratchet: 1, rev: false });
        });
      }
    }
  });
}

export function movePad(trackId: string, from: number, to: number) {
  if (from === to) return;
  edit((p) => {
    const t = p.tracks.find((x) => x.id === trackId)!;
    const [pad] = t.pads.splice(from, 1);
    t.pads.splice(to, 0, pad);
  });
}

export function duplicatePattern(from: PatternId, to: PatternId) {
  edit((p) => {
    p.patterns[to] = clone(p.patterns[from]);
    if (to === 'F') {
      p.patterns.F.bars = 1;
      for (const k of Object.keys(p.patterns.F.steps)) p.patterns.F.steps[k] = p.patterns.F.steps[k].slice(0, 16);
    }
  });
  editPattern.value = to;
  toast(`Copied ${from} → ${to === 'F' ? 'Fill' : to}`);
}

// ---------- finish ----------
export async function finishBeat(): Promise<BeatRecord | null> {
  const p = project.value;
  if (!p || !p.tracks.length) {
    toast('Add at least one sound first');
    return null;
  }
  if (p.tracks.some((t) => t.sampleId && !sampleMap.value.get(t.sampleId)?.hasAudio)) {
    toast('Re-download the missing sounds first');
    return null;
  }
  if (player.playing) player.stop();
  stopPreview();
  ensureToken(); // opens Google's popup now, inside the tap, if the hour-long token expired
  busy.value = 'Rendering WAV…';
  try {
    const r = await renderProject(p, sampleMap.value);
    const now = Date.now();
    const existing = p.beatId ? await db.get<BeatRecord>('beats', p.beatId) : undefined;
    const used = p.tracks.map((t) => sampleMap.value.get(t.sampleId!)).filter(Boolean) as Sample[];
    const uniq = [...new Map(used.map((s) => [s.originalName, s])).values()];
    const b: BeatRecord = {
      id: existing?.id || uid(),
      projectId: p.id,
      name: p.name,
      folderName: existing?.folderName || beatFolderName(p.name, now),
      createdAt: existing?.createdAt || now,
      bpm: p.bpm,
      key: p.matchKey ? p.key : p.key,
      lengthSec: r.seconds,
      moods: p.moods,
      requestId: p.requestId || null,
      requestFileId: p.requestFileId || null,
      samples: uniq.map((s) => ({ originalName: s.originalName, displayName: s.displayName, category: s.category, demo: s.demo })),
      covered: existing?.covered || {},
      certificates: existing?.certificates || [],
      driveStatus: 'queued',
    };
    // Covered names carry over from certificates already attached to other beats.
    for (const ob of beats.value) for (const [n, c] of Object.entries(ob.covered)) if (b.samples.some((s) => s.originalName === n)) b.covered[n] ||= c;
    await db.put('files', `wav:${b.id}`, { name: 'mix.wav', data: r.wav });
    await db.put('beats', b.id, b);
    edit((np) => (np.beatId = b.id), false);
    await saveProject();
    await refreshBeats();
    await sync.enqueue({ type: 'finish', beatId: b.id });
    if (p.requestId) requests.value = requests.value.filter((x) => x.id !== p.requestId);
    toast(driveState.value === 'connected' ? 'Rendered: uploading to Drive…' : 'Rendered: will upload when Drive is connected');
    tab.value = 'beats';
    return b;
  } catch (e: any) {
    console.error(e);
    toast('Render failed: ' + (e?.message || e));
    return null;
  } finally {
    busy.value = null;
  }
}

export function lastWavUrl(beatId: string): Promise<string | null> {
  return db.get<{ data: ArrayBuffer }>('files', `wav:${beatId}`).then((f) => (f ? URL.createObjectURL(new Blob([f.data], { type: 'audio/wav' })) : null));
}

// ---------- cleanup after a beat is safely in Drive ----------
const UNDO_MS = Number(localStorage.getItem('qb.undoMs')) || 15000; // tests shorten the undo window
async function afterFinished(beatId: string) {
  await refreshBeats();
  if (!autoDelete.value) return;
  const b = beats.value.find((x) => x.id === beatId);
  const p = projects.value.find((x) => x.id === b?.projectId);
  if (!b || !p) return;
  const usedElsewhere = new Set(projects.value.filter((x) => x.id !== p.id && !x.beatId).flatMap((x) => x.tracks.map((t) => t.sampleId)));
  const ids = p.tracks.map((t) => t.sampleId!).filter((id) => id && !usedElsewhere.has(id) && sampleMap.value.get(id)?.hasAudio && !sampleMap.value.get(id)?.demo);
  if (!ids.length) return;
  const pc = { beatId, sampleIds: [...new Set(ids)], at: Date.now() + UNDO_MS };
  pendingCleanup.value = pc;
  await db.put('kv', 'pendingCleanup', pc);
  toast(`“${b.name}” is in Drive. Removing ${pc.sampleIds.length} source loop${pc.sampleIds.length > 1 ? 's' : ''} from this phone…`, { label: 'Undo', run: cancelCleanup }, UNDO_MS);
  setTimeout(runCleanup, UNDO_MS + 50);
}
export async function cancelCleanup() {
  pendingCleanup.value = null;
  await db.del('kv', 'pendingCleanup');
  toast('Kept the source loops');
}
async function runCleanup() {
  const pc = pendingCleanup.value || (await db.get('kv', 'pendingCleanup'));
  if (!pc || pc.at > Date.now()) return;
  if (project.value && player.playing) player.stop();
  for (const id of pc.sampleIds) await dropAudio(id);
  const b = await db.get<BeatRecord>('beats', pc.beatId);
  if (b) {
    b.cleanupDoneAt = Date.now();
    await db.put('beats', b.id, b);
  }
  pendingCleanup.value = null;
  await db.del('kv', 'pendingCleanup');
  await refreshSamples();
  await refreshBeats();
}
async function resumeCleanup() {
  const pc = await db.get('kv', 'pendingCleanup');
  if (!pc) return;
  pendingCleanup.value = pc;
  setTimeout(runCleanup, Math.max(0, pc.at - Date.now()) + 50);
}

/** Missing (cleaned-up) sounds of a project, by original filename, for re-download from Splice. */
export function missingFor(p: Project): Sample[] {
  return p.tracks
    .map((t) => (t.sampleId ? sampleMap.value.get(t.sampleId) : undefined))
    .filter((s): s is Sample => !!s && !s.hasAudio)
    .filter((s, i, a) => a.findIndex((x) => x.id === s.id) === i);
}

// ---------- licenses ----------
export interface CertReview {
  certKey: string;
  fileName: string;
  matches: { beatId: string; beatName: string; exact: string[]; fuzzy: { name: string; candidate: string; score: number }[]; missing: string[] }[];
  accepted: Record<string, boolean>; // fuzzy names accepted by tap
}

export async function handleCertificate(file: File) {
  busy.value = 'Reading certificate…';
  try {
    const data = await file.arrayBuffer();
    const text = await pdfText(data);
    const certKey = `cert:${uid()}`;
    await db.put('files', certKey, { name: file.name, data });
    const matches = beats.value
      .map((b) => {
        const need = b.samples.filter((s) => !s.demo).map((s) => s.originalName);
        const m = matchCertificate(text, need);
        return { beatId: b.id, beatName: b.name, ...m };
      })
      .filter((m) => m.exact.length || m.fuzzy.length);
    if (!matches.length) {
      toast('No samples from your beats were found in that PDF');
      await db.del('files', certKey);
      return;
    }
    certReview.value = { certKey, fileName: safePdfName(file.name), matches, accepted: {} };
    tab.value = 'beats';
  } catch (e: any) {
    console.error(e);
    toast("Couldn't read that PDF: " + (e?.message || e));
  } finally {
    busy.value = null;
  }
}

function safePdfName(n: string) {
  const base = n.replace(/[^\w.\- ]+/g, '_');
  return /\.pdf$/i.test(base) ? base : base + '.pdf';
}

export async function applyCertificate() {
  const r = certReview.value;
  if (!r) return;
  ensureToken();
  for (const m of r.matches) {
    const b = await db.get<BeatRecord>('beats', m.beatId);
    if (!b) continue;
    const names = [...m.exact, ...m.fuzzy.filter((f) => r.accepted[m.beatId + '|' + f.name]).map((f) => f.name)];
    if (!names.length) continue;
    for (const n of names) b.covered[n] = r.fileName;
    if (!b.certificates.includes(r.fileName)) b.certificates.push(r.fileName);
    await db.put('beats', b.id, b);
    await sync.enqueue({ type: 'cert', beatId: b.id, certKey: r.certKey, certName: r.fileName });
  }
  certReview.value = null;
  await refreshBeats();
  toast('Certificate attached');
}

export function copyText(t: string) {
  return navigator.clipboard?.writeText(t).then(
    () => toast('Copied'),
    () => toast('Copy failed: long-press to select instead'),
  );
}

export async function setSetting(key: 'autoDelete' | 'moods' | 'ownerName', v: any) {
  await db.put('kv', key, v);
  if (key === 'autoDelete') autoDelete.value = v;
  if (key === 'moods') moods.value = v;
}
export async function finishOnboarding() {
  onboarded.value = true;
  await db.put('kv', 'onboarded', true);
}
export async function dismissIosTip() {
  iosTipSeen.value = true;
  await db.put('kv', 'iosTip', true);
}

export function sampleByName(name: string): Sample | undefined {
  const n = normalizeName(name);
  return samples.value.find((s) => normalizeName(s.originalName) === n);
}

export { isPdf };
