// Pure writers for the files that go into each beat's Drive folder + the root index.
import type { BeatRecord } from './model';
import { dateStamp, slug } from './model';

export const APP_VERSION = '1.0.0';

export type LicenseStatus = 'complete' | 'partial' | 'missing' | 'not-needed';

export function licenseStatus(b: BeatRecord): LicenseStatus {
  const need = b.samples.filter((s) => !s.demo);
  if (!need.length) return 'not-needed';
  const c = need.filter((s) => b.covered[s.originalName]).length;
  return c === need.length ? 'complete' : c ? 'partial' : 'missing';
}

export function beatFolderName(name: string, createdAt: number): string {
  return `${dateStamp(createdAt)}_${slug(name)}`;
}
export function wavFileName(b: Pick<BeatRecord, 'name'>): string {
  return `${slug(b.name)}.wav`;
}

export function beatJson(b: BeatRecord) {
  const need = b.samples.filter((s) => !s.demo);
  return {
    schema: 'quick-beats/beat@1',
    id: b.id,
    name: b.name,
    date: new Date(b.createdAt).toISOString(),
    folder: `Beats/${b.folderName}`,
    file: wavFileName(b),
    bpm: b.bpm,
    key: b.key,
    lengthSec: Math.round(b.lengthSec * 10) / 10,
    moods: b.moods,
    requestId: b.requestId,
    samples: b.samples.map((s) => ({
      originalName: s.originalName,
      displayName: s.displayName,
      category: s.category,
      source: s.demo ? 'quick-beats-demo' : 'splice',
      licensed: s.demo ? true : !!b.covered[s.originalName],
      certificate: s.demo ? null : b.covered[s.originalName] || null,
    })),
    license: {
      status: licenseStatus(b),
      covered: need.filter((s) => b.covered[s.originalName]).length,
      total: need.length,
      certificates: b.certificates,
    },
    createdWith: `Quick Beats ${APP_VERSION}`,
  };
}

export interface IndexEntry {
  id: string;
  name: string;
  date: string;
  folder: string;
  file: string;
  bpm: number;
  key: string | null;
  lengthSec: number;
  moods: string[];
  requestId: string | null;
  licenseStatus: LicenseStatus;
}
export interface BeatsIndex {
  schema: 'quick-beats/index@1';
  updatedAt: string;
  beats: IndexEntry[];
}

export function indexEntry(b: BeatRecord): IndexEntry {
  const j = beatJson(b);
  return { id: j.id, name: j.name, date: j.date, folder: j.folder, file: j.file, bpm: j.bpm, key: j.key, lengthSec: j.lengthSec, moods: j.moods, requestId: j.requestId, licenseStatus: j.license.status };
}

/** Insert or replace a beat in the index (tolerates a missing/corrupt existing index). */
export function upsertIndex(existing: unknown, b: BeatRecord, now = Date.now()): BeatsIndex {
  const beats: IndexEntry[] =
    existing && typeof existing === 'object' && Array.isArray((existing as any).beats) ? (existing as any).beats.filter((x: any) => x && x.id) : [];
  const e = indexEntry(b);
  const i = beats.findIndex((x) => x.id === e.id);
  if (i >= 0) beats[i] = e;
  else beats.push(e);
  beats.sort((a, b2) => (a.date < b2.date ? 1 : a.date > b2.date ? -1 : 0));
  return { schema: 'quick-beats/index@1', updatedAt: new Date(now).toISOString(), beats };
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function licenseSheetHtml(b: BeatRecord): string {
  const j = beatJson(b);
  const st = j.license.status;
  const label = { complete: 'All samples covered by a Splice certified license', partial: 'Some samples still need a certificate', missing: 'Certificate not attached yet', 'not-needed': 'No third-party samples' }[st];
  const rows = j.samples
    .map(
      (s) =>
        `<tr><td><code>${esc(s.originalName)}</code><div class="d">${esc(s.displayName)} · ${esc(s.category)}</div></td><td class="${s.licensed ? 'ok' : 'no'}">${
          s.source === 'quick-beats-demo' ? 'Synth (made in app)' : s.licensed ? 'Covered: ' + esc(s.certificate || '') : 'Missing'
        }</td></tr>`,
    )
    .join('\n');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>License sheet: ${esc(b.name)}</title>
<style>body{font:15px/1.5 system-ui,sans-serif;max-width:760px;margin:24px auto;padding:0 16px;color:#111}
h1{font-size:22px;margin:0 0 4px}.meta{color:#555}.badge{display:inline-block;padding:4px 10px;border-radius:99px;font-weight:600;margin:12px 0}
.complete,.not-needed{background:#dcfce7;color:#14532d}.partial{background:#fef9c3;color:#713f12}.missing{background:#fee2e2;color:#7f1d1d}
table{width:100%;border-collapse:collapse;margin-top:12px}td{border-top:1px solid #ddd;padding:8px 6px;vertical-align:top}
code{font-size:13px;word-break:break-all}.d{color:#666;font-size:13px}.ok{color:#166534}.no{color:#991b1b;font-weight:600}</style></head>
<body>
<h1>${esc(b.name)}</h1>
<div class="meta">${esc(j.date.slice(0, 10))} · ${j.bpm} BPM${j.key ? ' · ' + esc(j.key) : ''} · ${j.lengthSec}s · ${esc(j.file)}</div>
<div class="badge ${st}">${label} (${j.license.covered}/${j.license.total})</div>
<p>Samples are listed by their <b>original Splice filename</b>, which is the license ID. Certificates in this folder: ${
    j.license.certificates.length ? j.license.certificates.map((c) => `<code>${esc(c)}</code>`).join(', ') : '<i>none yet</i>'
  }.</p>
<table><tbody>
${rows}
</tbody></table>
<p class="d">Generated by Quick Beats. Raw samples are never stored in Drive, only this finished mix.</p>
</body></html>
`;
}

export function disputeKit(b: BeatRecord, ownerName = 'the channel owner'): string {
  const j = beatJson(b);
  const list = j.samples.filter((s) => s.source === 'splice').map((s) => `  - ${s.originalName}`).join('\n') || '  (no third-party samples)';
  const certs = j.license.certificates.length ? j.license.certificates.join(', ') : '[attach the Splice certificate PDF from this folder]';
  return `YOUTUBE CONTENT ID DISPUTE KIT
Beat: ${b.name}  (${j.file}, ${j.date.slice(0, 10)})

HOW TO USE
1. YouTube Studio > Content > the video > Restrictions > "Copyright claim" > See details > Dispute.
2. Reason: choose "I have a license or written permission from the proper rights holder to use this material."
3. Paste the text below. Attach or link the certificate PDF(s) in this folder: ${certs}

--- DISPUTE TEXT (paste) ---
The background music in this video is an original composition ("${b.name}") produced by ${ownerName}.
It was made with samples licensed from Splice (splice.com), a royalty-free sample library. Splice grants
every subscriber a NON-EXCLUSIVE, royalty-free license to use these sounds in new works, including
monetized online videos. Because these sounds are licensed non-exclusively to many creators, no party
holds exclusive rights to them, and non-exclusive material is not eligible to be used as a Content ID
reference under YouTube's Content ID rules. The claimant is therefore matching shared library material,
not their exclusive work.

A Splice Certified License covering the samples used is attached: ${certs}
Samples used (original Splice filenames / license IDs):
${list}

Please release this claim.
--- END ---

If the claim is upheld, reply with the certificate again and contact Splice support for help
(copyright@splice.com for originality issues).
`;
}

export interface SageRequest {
  id: string;
  videoTitle: string;
  lengthSec: number;
  mood: string[];
  bpmMin?: number;
  bpmMax?: number;
  due?: string;
  notes?: string;
  status?: string;
  beatPath?: string;
  fileId?: string;
  fileName?: string;
}

/** Accept the fields Sage writes, tolerating a few spellings. */
export function parseRequest(raw: any, fileName = ''): SageRequest | null {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id ?? raw.requestId ?? fileName.replace(/\.json$/i, '')).trim();
  if (!id) return null;
  const len = Number(raw.lengthSec ?? raw.length_seconds ?? raw.neededLengthSec ?? raw.length ?? raw.seconds ?? 60);
  const moodRaw = raw.mood ?? raw.moods ?? [];
  const mood = (Array.isArray(moodRaw) ? moodRaw : String(moodRaw).split(/[,/]/)).map((m: string) => String(m).trim().toLowerCase()).filter(Boolean);
  const range = raw.bpmRange ?? raw.bpm_range ?? null;
  return {
    id,
    videoTitle: String(raw.videoTitle ?? raw.video_title ?? raw.title ?? id),
    lengthSec: Number.isFinite(len) && len > 0 ? len : 60,
    mood,
    bpmMin: Number(range?.min ?? raw.bpmMin ?? (Array.isArray(range) ? range[0] : NaN)) || undefined,
    bpmMax: Number(range?.max ?? raw.bpmMax ?? (Array.isArray(range) ? range[1] : NaN)) || undefined,
    due: raw.due ?? raw.dueDate ?? raw.due_date ?? undefined,
    notes: raw.notes ?? undefined,
    status: raw.status ?? 'open',
  };
}

export function fulfilledRequest(raw: any, b: BeatRecord, now = Date.now()) {
  return {
    ...(raw && typeof raw === 'object' ? raw : {}),
    status: 'fulfilled',
    beatId: b.id,
    beatPath: `Sage Music/Beats/${b.folderName}/${wavFileName(b)}`,
    beatFolder: `Sage Music/Beats/${b.folderName}`,
    fulfilledAt: new Date(now).toISOString(),
  };
}
