// Certificate PDF -> text (pdf.js, lazy-loaded) -> match against sample filenames.
import { compactName, normalizeName, stripExt } from './parse';

export interface MatchResult {
  exact: string[]; // original names found verbatim (after normalization)
  fuzzy: { name: string; candidate: string; score: number }[]; // need a confirm tap
  missing: string[];
}

function tokens(s: string): string[] {
  return normalizeName(s).split(' ').filter((t) => t.length > 0);
}

/** Similarity of two token lists: weighted overlap, robust to a dropped/extra token or a typo. */
export function tokenSimilarity(a: string[], b: string[]): number {
  if (!a.length || !b.length) return 0;
  const used = new Set<number>();
  let hit = 0;
  for (const t of a) {
    let best = -1;
    let bestScore = 0;
    b.forEach((u, i) => {
      if (used.has(i)) return;
      const s = t === u ? 1 : t.length > 3 && u.length > 3 && (t.startsWith(u) || u.startsWith(t)) ? 0.8 : editSim(t, u);
      if (s > bestScore) { bestScore = s; best = i; }
    });
    if (best >= 0 && bestScore >= 0.75) { used.add(best); hit += bestScore; }
  }
  return (2 * hit) / (a.length + b.length);
}

function editSim(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 0;
  const m = a.length, n = b.length;
  const d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
  for (let j = 1; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++)
    for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return 1 - d[m][n] / Math.max(m, n);
}

/** Candidate filename-like strings in the certificate text. */
export function candidatesFromText(text: string): string[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const out = new Set<string>();
  for (const l of lines) {
    out.add(l);
    for (const m of l.matchAll(/[\w#()\-. ]+?\.(wav|aif|aiff|mp3|flac)/gi)) out.add(m[0].trim());
  }
  // also adjacent-line joins (pdf text often wraps long names)
  for (let i = 0; i < lines.length - 1; i++) out.add(lines[i] + lines[i + 1]);
  return [...out];
}

export function matchCertificate(text: string, sampleNames: string[]): MatchResult {
  const hayNorm = ' ' + normalizeName(text.replace(/\.(wav|aif|aiff|mp3|flac)\b/gi, ' ')) + ' ';
  const hayCompact = compactName(text.replace(/\.(wav|aif|aiff|mp3|flac)\b/gi, ''));
  const res: MatchResult = { exact: [], fuzzy: [], missing: [] };
  const cands = candidatesFromText(text).map((c) => ({ raw: c, toks: tokens(c) }));
  for (const name of sampleNames) {
    const n = normalizeName(name);
    const c = compactName(name);
    if (hayNorm.includes(' ' + n + ' ') || (c.length >= 8 && hayCompact.includes(c))) {
      res.exact.push(name);
      continue;
    }
    const nt = tokens(name);
    let best = { candidate: '', score: 0 };
    for (const cand of cands) {
      if (cand.toks.length > nt.length * 3) continue;
      const s = tokenSimilarity(nt, cand.toks);
      if (s > best.score) best = { candidate: cand.raw, score: s };
    }
    if (best.score >= 0.7) res.fuzzy.push({ name, candidate: stripExt(best.candidate), score: Math.round(best.score * 100) / 100 });
    else res.missing.push(name);
  }
  return res;
}

/** Extract text from a PDF with pdf.js (loaded only when needed). Lines are rebuilt from y positions. */
export async function pdfText(data: ArrayBuffer): Promise<string> {
  const pdfjs: any = await import('pdfjs-dist');
  const workerUrl = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(data.slice(0)), isEvalSupported: false }).promise;
  const lines: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();
    let lastY: number | null = null;
    let line = '';
    for (const it of tc.items as any[]) {
      const y = it.transform?.[5];
      if (lastY !== null && Math.abs(y - lastY) > 2) {
        lines.push(line);
        line = '';
      }
      line += it.str;
      if (it.hasEOL) {
        lines.push(line);
        line = '';
        lastY = null;
        continue;
      }
      lastY = y;
    }
    if (line) lines.push(line);
  }
  return lines.join('\n');
}

export const SPLICE_YOUR_SOUNDS = 'https://splice.com/sounds/your-sounds/samples';
export const SPLICE_LIMITS = { perPdf: 50, per24h: 100, safeBatch: 25 };

export function batches<T>(xs: T[], n = SPLICE_LIMITS.safeBatch): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n));
  return out;
}
