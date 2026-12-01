// Import pipeline: keep the original filename, parse it, decode, dedupe, relink missing samples.
import type { Sample } from './model';
import { uid } from './model';
import { parseFilename, decideKind, estimateBpm, formatKey, normalizeName } from './parse';
import * as db from './db';
import { decodeAudio } from './audio/context';
import { forgetSample } from './audio/engine';

export interface ImportResult {
  added: Sample[];
  relinked: Sample[];
  duplicates: string[];
  failed: string[];
  pdfs: File[];
}

export function isPdf(f: File) {
  return f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
}

async function sha256(buf: ArrayBuffer): Promise<string> {
  try {
    const h = await crypto.subtle.digest('SHA-256', buf);
    return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
  } catch {
    return String(buf.byteLength);
  }
}

export async function importFiles(files: File[], opts: { demo?: boolean } = {}): Promise<ImportResult> {
  const res: ImportResult = { added: [], relinked: [], duplicates: [], failed: [], pdfs: [] };
  const existing = await db.all<Sample>('samples');
  for (const f of files) {
    if (isPdf(f)) {
      res.pdfs.push(f);
      continue;
    }
    try {
      const data = await f.arrayBuffer();
      const hash = await sha256(data);
      const norm = normalizeName(f.name);
      const sameName = existing.find((s) => normalizeName(s.originalName) === norm);
      if (sameName && !sameName.hasAudio) {
        // Re-downloaded from Splice: relink to the sample the project already references.
        await db.put('audio', sameName.id, data);
        sameName.hasAudio = true;
        sameName.size = data.byteLength;
        sameName.hash = hash;
        await db.put('samples', sameName.id, sameName);
        forgetSample(sameName.id);
        res.relinked.push(sameName);
        continue;
      }
      if (existing.some((s) => s.hash === hash && s.hasAudio) || (sameName && sameName.hasAudio)) {
        res.duplicates.push(f.name);
        continue;
      }
      const pcm = await decodeAudio(data);
      const duration = pcm.ch[0].length / pcm.sr;
      const p = parseFilename(f.name);
      const kind = decideKind(p, duration);
      let bpm = p.bpm;
      let bpmSource: Sample['bpmSource'] = bpm ? 'name' : 'none';
      let alts: number[] | undefined;
      if (!bpm && kind === 'loop') {
        const e = estimateBpm(duration);
        if (e) {
          bpm = e.bpm;
          bpmSource = 'estimate';
          alts = e.alternatives.map((a) => a.bpm);
        }
      }
      const s: Sample = {
        id: uid(),
        originalName: f.name,
        displayName: p.displayName,
        bpm: kind === 'loop' ? bpm : null,
        bpmSource: kind === 'loop' ? bpmSource : 'none',
        bpmAlternatives: alts,
        key: p.key ? formatKey(p.key) : null,
        kind,
        category: p.category,
        duration,
        sampleRate: pcm.sr,
        channels: pcm.ch.length,
        size: data.byteLength,
        hash,
        addedAt: Date.now(),
        favorite: false,
        hasAudio: true,
        demo: !!opts.demo,
        mime: f.type,
      };
      await db.put('audio', s.id, data);
      await db.put('samples', s.id, s);
      existing.push(s);
      res.added.push(s);
    } catch (e) {
      console.warn('import failed', f.name, e);
      res.failed.push(f.name);
    }
  }
  return res;
}

/** Delete a sample's audio from the phone but keep its record (name, bpm, key) for re-download + relink. */
export async function dropAudio(id: string) {
  const s = await db.get<Sample>('samples', id);
  await db.del('audio', id);
  forgetSample(id);
  if (s) {
    s.hasAudio = false;
    await db.put('samples', id, s);
  }
}

export async function deleteSample(id: string) {
  await db.del('audio', id);
  await db.del('samples', id);
  forgetSample(id);
}
