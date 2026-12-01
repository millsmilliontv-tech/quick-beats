// Upload queue: persisted in IndexedDB, retried automatically when back online, idempotent steps.
import type { BeatRecord } from './model';
import * as db from './db';
import * as drive from './drive';
import { beatJson, disputeKit, fulfilledRequest, licenseSheetHtml, parseRequest, upsertIndex, wavFileName } from './beatfiles';

export interface Job {
  id: string;
  type: 'finish' | 'meta' | 'cert';
  beatId: string;
  certKey?: string; // files store key of the PDF
  certName?: string;
  attempts: number;
  nextAt: number;
  error?: string;
}

let running = false;
let timer: any = null;
let onChange: (() => void) | null = null;
let onFinished: ((beatId: string) => void) | null = null;

export function initSync(opts: { onChange: () => void; onFinished: (beatId: string) => void }) {
  onChange = opts.onChange;
  onFinished = opts.onFinished;
  window.addEventListener('online', () => kick());
  kick();
}

export async function enqueue(job: Omit<Job, 'id' | 'attempts' | 'nextAt'>) {
  const id = `${job.type}:${job.beatId}:${job.certKey || ''}`;
  await db.put('queue', id, { ...job, id, attempts: 0, nextAt: 0 });
  await setStatus(job.beatId, 'queued');
  kick();
}

export function kick(delay = 0) {
  clearTimeout(timer);
  timer = setTimeout(run, delay);
}

async function setStatus(beatId: string, st: BeatRecord['driveStatus'], err?: string) {
  const b = await db.get<BeatRecord>('beats', beatId);
  if (!b) return;
  b.driveStatus = st;
  b.driveError = err;
  await db.put('beats', beatId, b);
  onChange?.();
}

export async function pendingJobs(): Promise<Job[]> {
  return db.all<Job>('queue');
}

async function run() {
  if (running) return;
  running = true;
  try {
    for (;;) {
      const jobs = (await db.all<Job>('queue')).sort((a, b) => a.nextAt - b.nextAt);
      const now = Date.now();
      const job = jobs.find((j) => j.nextAt <= now);
      if (!job) {
        const soon = jobs[0];
        if (soon) kick(Math.max(1000, soon.nextAt - now));
        break;
      }
      if (!navigator.onLine) break; // the 'online' event restarts us
      if (!drive.getClientId() || !drive.hasValidToken()) {
        for (const j of jobs) await setStatus(j.beatId, 'needs-auth');
        break;
      }
      try {
        await setStatus(job.beatId, 'uploading');
        await runJob(job);
        await db.del('queue', job.id);
        const rest = (await db.all<Job>('queue')).filter((j) => j.beatId === job.beatId);
        if (!rest.length) await setStatus(job.beatId, 'in-drive');
        if (job.type === 'finish') onFinished?.(job.beatId);
      } catch (e: any) {
        if (e instanceof drive.NeedsAuth) {
          await setStatus(job.beatId, 'needs-auth', e.message);
          break;
        }
        job.attempts++;
        const backoff = Math.min(10 * 60_000, 5000 * Math.pow(3, job.attempts - 1));
        job.nextAt = Date.now() + backoff;
        job.error = String(e?.message || e);
        await db.put('queue', job.id, job);
        await setStatus(job.beatId, 'error', job.error);
      }
    }
  } finally {
    running = false;
  }
}

async function writeMeta(b: BeatRecord, tree: drive.DriveTree, folderId: string) {
  await drive.upsertFile(folderId, 'beat.json', 'application/json', JSON.stringify(beatJson(b), null, 2));
  await drive.upsertFile(folderId, 'license-sheet.html', 'text/html', licenseSheetHtml(b));
  const owner = (await db.get<string>('kv', 'ownerName')) || 'Olusegun Morrison (Millsmillion TV)';
  await drive.upsertFile(folderId, 'dispute-kit.txt', 'text/plain', disputeKit(b, owner));
  const idx = await drive.readJsonByName(tree.rootId, 'beats-index.json');
  await drive.upsertFile(tree.rootId, 'beats-index.json', 'application/json', JSON.stringify(upsertIndex(idx, b), null, 2));
}

async function runJob(job: Job) {
  const b = await db.get<BeatRecord>('beats', job.beatId);
  if (!b) return;
  let tree = await drive.ensureTree();
  let folderId = b.driveFolderId;
  try {
    if (!folderId) folderId = await drive.ensureFolder(b.folderName, tree.beatsId);
  } catch (e: any) {
    if (e.status === 404) {
      tree = await drive.ensureTree(true); // folders were deleted/moved: rebuild
      folderId = await drive.ensureFolder(b.folderName, tree.beatsId);
    } else throw e;
  }
  b.driveFolderId = folderId;
  b.drivePath = `Sage Music/Beats/${b.folderName}`;
  await db.put('beats', b.id, b);

  if (job.type === 'finish') {
    const wav = await db.get<{ data: ArrayBuffer }>('files', `wav:${b.id}`);
    if (wav) await drive.upsertFile(folderId, wavFileName(b), 'audio/wav', wav.data);
    await writeMeta(b, tree, folderId);
    if (b.requestId) await markRequest(b, tree);
    // Confirm the WAV is really in Drive before anything gets deleted locally.
    const kids = await drive.listChildren(folderId);
    if (!kids.some((k) => k.name === wavFileName(b))) throw new Error('WAV not confirmed in Drive');
    await db.del('files', `wav:${b.id}`);
  } else if (job.type === 'cert' && job.certKey) {
    const pdf = await db.get<{ name: string; data: ArrayBuffer }>('files', job.certKey);
    if (pdf) await drive.upsertFile(folderId, job.certName || pdf.name, 'application/pdf', pdf.data);
    await writeMeta(b, tree, folderId);
  } else {
    await writeMeta(b, tree, folderId);
  }
}

async function markRequest(b: BeatRecord, tree: drive.DriveTree) {
  let raw: any = {};
  if (b.requestFileId) {
    try {
      raw = JSON.parse(await drive.readText(b.requestFileId));
    } catch {
      /* fall through */
    }
  }
  const updated = fulfilledRequest(raw, b);
  let inPlace = false;
  if (b.requestFileId) {
    try {
      await drive.updateFile(b.requestFileId, 'application/json', JSON.stringify(updated, null, 2));
      inPlace = true;
    } catch (e: any) {
      if (e instanceof drive.NeedsAuth) throw e;
      // drive.file can't edit files Sage created: write a sidecar the app owns instead.
    }
  }
  if (!inPlace) {
    await drive.upsertFile(tree.requestsId, `${b.requestId}.status.json`, 'application/json', JSON.stringify({ id: b.requestId, ...updated }, null, 2));
  }
}

/** Sage's open requests from Requests/ (skips *.status.json and fulfilled ones). */
export async function fetchRequests() {
  const tree = await drive.ensureTree();
  const files = await drive.listChildren(tree.requestsId);
  const statusIds = new Set(files.filter((f) => f.name.endsWith('.status.json')).map((f) => f.name.replace(/\.status\.json$/, '')));
  const out = [];
  for (const f of files) {
    if (!f.name.endsWith('.json') || f.name.endsWith('.status.json')) continue;
    try {
      const r = parseRequest(JSON.parse(await drive.readText(f.id)), f.name);
      if (!r) continue;
      if (r.status === 'fulfilled' || statusIds.has(r.id)) continue;
      out.push({ ...r, fileId: f.id, fileName: f.name });
    } catch {
      /* skip malformed */
    }
  }
  return out;
}
