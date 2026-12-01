// Filename parser for Splice-style sample names. Pure: no DOM, no audio.
// Splice pattern (see RESEARCH.md): <LABEL>_<PACK>_<BPM>_<description>_<Key>.wav

export type Category = 'drums' | 'bass' | 'keys' | 'melodic' | 'vocal' | 'fx' | 'perc';
export type Kind = 'loop' | 'oneshot';
export const CATEGORIES: Category[] = ['drums', 'perc', 'bass', 'keys', 'melodic', 'vocal', 'fx'];

export interface MusicalKey {
  root: string; // as written, normalized case: C, C#, Db ...
  minor: boolean;
  pc: number; // pitch class 0..11
}

export interface ParsedName {
  originalName: string;
  displayName: string;
  bpm: number | null;
  key: MusicalKey | null;
  kind: Kind | null; // null = not stated by name; decide from duration
  category: Category;
}

const AUDIO_EXT = /\.(wav|wave|mp3|aif|aiff|flac|ogg|m4a|aac)$/i;
const NOTE_PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

export function stripExt(name: string): string {
  return name.replace(AUDIO_EXT, '').replace(/\.[a-z0-9]{2,4}$/i, '');
}

function tokenize(base: string): string[] {
  return base.split(/[\s_\-.()[\]{},+]+/).filter(Boolean);
}

/** Parse a key token like C, C#, Db, Cmaj, Amin, Am, F#min, Bbm, Ebmajor, "C Maj" (pair). */
export function parseKeyToken(tok: string, next?: string): { key: MusicalKey; consumed: number } | null {
  const m = /^([A-Ga-g])(#|b|s|♯|♭)?(maj|major|min|minor|m|M|mi|mn)?$/.exec(tok);
  if (!m) return null;
  let [, letter, acc = '', q = ''] = m;
  // Lowercase single letters ("a", "e") are words, not keys, unless followed by a quality.
  if (letter === letter.toLowerCase() && !q) return null;
  if (acc === 's') {
    if (!q) return null; // "Cs" is too ambiguous on its own
    acc = '#';
  }
  if (acc === '♯') acc = '#';
  if (acc === '♭') acc = 'b';
  let consumed = 1;
  if (!q && next && /^(maj|major|min|minor)$/i.test(next)) {
    q = next;
    consumed = 2;
  }
  const minor = /^(min|minor|m|mi|mn)$/i.test(q) && q !== 'M';
  const root = letter.toUpperCase() + acc;
  let pc = NOTE_PC[letter.toUpperCase()];
  if (acc === '#') pc += 1;
  if (acc === 'b') pc -= 1;
  pc = (pc + 12) % 12;
  return { key: { root, minor, pc }, consumed };
}

export function formatKey(k: MusicalKey | null): string {
  return k ? `${k.root}${k.minor ? 'm' : ''}` : '';
}

/** Parse "F#m", "Bb", "Cmaj", "A minor" as typed by the user / stored. */
export function parseKeyString(s: string | null | undefined): MusicalKey | null {
  if (!s) return null;
  const t = tokenize(s.trim());
  if (!t.length) return null;
  const r = parseKeyToken(t[0].length === 1 ? t[0].toUpperCase() : t[0][0].toUpperCase() + t[0].slice(1), t[1]);
  return r ? r.key : null;
}

const KEYWORDS: [Category, RegExp][] = [
  ['vocal', /^(vocal|vocals|vox|voice|voices|chant|choir|adlib|adlibs|acapella|acappella|phrase|hook|spoken|rap|sung)$/i],
  ['fx', /^(fx|sfx|riser|risers|impact|impacts|sweep|sweeps|downlifter|uplifter|whoosh|noise|foley|transition|texture|textures|ambience|ambient|atmos|atmosphere|drone|reverse|reversed|vinyl|crackle|tape|stop|drop|glitch|siren)$/i],
  ['drums', /^(drum|drums|drumloop|break|breaks|breakbeat|kit|beat|beats)$/i],
  ['bass', /^(bass|bassline|808|808s|sub|subs|reese)$/i],
  ['perc', /^(perc|percs|percussion|shaker|shakers|conga|congas|bongo|bongos|tamb|tambourine|tambo|rim|rimshot|clave|cowbell|timbale|timbales|djembe|cajon|triangle|guiro|log|woodblock|agogo|udu|tabla)$/i],
  ['drums', /^(kick|kicks|snare|snares|clap|claps|hat|hats|hihat|hihats|hh|oh|ch|openhat|closedhat|cymbal|cymbals|ride|crash|tom|toms|fill|fills|snap|snaps|top|tops|groove|grooves)$/i],
  ['keys', /^(keys|key|piano|pianos|rhodes|organ|organs|epiano|ep|wurli|wurlitzer|clav|chord|chords|keyboard|upright)$/i],
  ['melodic', /^(melody|melodies|melodic|guitar|guitars|gtr|synth|synths|pad|pads|lead|leads|strings|string|pluck|plucks|bell|bells|flute|horn|horns|brass|sax|saxophone|trumpet|arp|arps|harp|kalimba|marimba|vibes|violin|cello|songstarter|sample|music|loop|loops|chops|chop|stab|stabs|keys)$/i],
];

const LOOP_WORDS = /^(loop|loops|lp|drumloop|groove|break|breakbeat|songstarter)$/i;
const DRUM_HIT_WORDS = /^(kick|kicks|snare|snares|clap|claps|hat|hats|hihat|hh|cymbal|crash|ride|tom|rim|rimshot|snap|perc|impact)$/i;

function isPackCode(tok: string, idx: number): boolean {
  // Leading label/pack codes: SO, NYC, OS, VV3, AHA, CMET, KSHMR, DBK, LIII, MB, TVS, 6IX ...
  return idx < 3 && /^[A-Z0-9]{2,6}$/.test(tok) && /[A-Z]/.test(tok) && !/^\d+$/.test(tok);
}

export function parseFilename(originalName: string): ParsedName {
  const base = stripExt(originalName.split(/[\\/]/).pop() || originalName);
  const toks = tokenize(base);
  const lower = toks.map((t) => t.toLowerCase());

  // Loop vs one-shot from words.
  let kind: Kind | null = null;
  const joined = lower.join(' ');
  if (/\bone ?shots?\b|\boneshots?\b/.test(joined) || lower.includes('hit') || lower.includes('hits') || lower.includes('shot')) kind = 'oneshot';
  if (lower.some((t) => LOOP_WORDS.test(t))) kind = 'loop';

  // BPM: explicit "128bpm" / "128 BPM" / "bpm128" first, then standalone 50-200 number tokens.
  let bpm: number | null = null;
  const used = new Set<number>();
  for (let i = 0; i < toks.length && bpm === null; i++) {
    const m = /^(\d{2,3}(?:\.\d+)?)bpm$/i.exec(toks[i]) || /^bpm(\d{2,3})$/i.exec(toks[i]);
    if (m) { bpm = parseFloat(m[1]); used.add(i); continue; }
    if (/^bpm$/i.test(toks[i])) {
      for (const j of [i - 1, i + 1]) {
        if (j >= 0 && j < toks.length && /^\d{2,3}$/.test(toks[j])) { bpm = parseInt(toks[j], 10); used.add(i).add(j); break; }
      }
    }
  }
  if (bpm === null && kind !== 'oneshot') {
    // Splice puts BPM right after the pack code; prefer the earliest standalone 50-200 number.
    // A pure number token as the LAST token on a drum-hit name is an index ("Kick_120"), skip it.
    const isHitName = lower.some((t) => DRUM_HIT_WORDS.test(t)) && !lower.some((t) => LOOP_WORDS.test(t));
    for (let i = 0; i < toks.length; i++) {
      if (!/^\d{2,3}$/.test(toks[i])) continue;
      const n = parseInt(toks[i], 10);
      if (n < 50 || n > 200) continue;
      if (isHitName && i === toks.length - 1) continue;
      // "sh_101" style model numbers: number directly after a 1-2 letter lowercase token
      if (i > 0 && /^[a-z]{1,3}$/.test(toks[i - 1]) && !/^(bpm)$/.test(lower[i - 1]) && i > 2) continue;
      bpm = n;
      used.add(i);
      break;
    }
  }
  if (bpm !== null && (bpm < 50 || bpm > 200)) bpm = null;

  // Key: scan from the end; Splice puts the key last.
  let key: MusicalKey | null = null;
  for (let i = toks.length - 1; i >= Math.max(0, toks.length - 4) && !key; i--) {
    if (used.has(i)) continue;
    const t = toks[i];
    const single = /^[A-G][#b]?$/.test(t);
    if (single) {
      // A bare letter only counts near the end and not as a variation label ("Loop_A", "Take_B").
      const prev = lower[i - 1] || '';
      if (i < toks.length - 2) continue;
      if (/^(take|var|variation|version|part|pt|alt|section|mix|v)$/.test(prev)) continue;
      if (/^(loop|loops)$/.test(prev) && /^[A-D]$/.test(t) && i !== toks.length - 1) continue;
    }
    if (i < 1 && !single) continue; // key isn't the first token
    const r = parseKeyToken(t, toks[i + 1]);
    if (r) {
      key = r.key;
      used.add(i);
      if (r.consumed === 2) used.add(i + 1);
    }
  }

  // Category: priority order of the keyword table, scanning description tokens.
  let category: Category | null = null;
  for (const [cat, re] of KEYWORDS) {
    if (lower.some((t, i) => !used.has(i) && re.test(t) && !(cat === 'melodic' && /^(loop|loops)$/.test(t)))) {
      category = cat;
      break;
    }
  }
  if (!category) category = 'melodic';
  // 808 drum loop -> drums; "808" alone -> bass handled by order (drums before bass).

  // Display name: drop pack codes, bpm, key, extension; title-case.
  const words: string[] = [];
  let packDone = false;
  toks.forEach((t, i) => {
    if (used.has(i)) return;
    if (/^bpm$/i.test(t)) return;
    if (!packDone && isPackCode(t, i)) return;
    packDone = true;
    words.push(t);
  });
  const displayName =
    (words.length ? words : toks)
      .map((w) => (/^[A-Z0-9#]+$/.test(w) && w.length <= 4 ? w : w.charAt(0).toUpperCase() + w.slice(1)))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim() || base;

  return { originalName, displayName, bpm, key, kind, category };
}

/** Decide loop vs one-shot when the name doesn't say. */
export function decideKind(parsed: ParsedName, durationSec: number): Kind {
  if (parsed.kind) return parsed.kind;
  if (parsed.bpm) return 'loop';
  return durationSec < 1.6 ? 'oneshot' : 'loop';
}

/** Estimate BPM from loop duration assuming 1/2/4/8 bars of 4/4, within 70-180. */
export function estimateBpm(durationSec: number): { bpm: number; bars: number; alternatives: { bpm: number; bars: number }[] } | null {
  if (!(durationSec > 0.2)) return null;
  const cands: { bpm: number; bars: number }[] = [];
  for (const bars of [1, 2, 4, 8, 16]) {
    const raw = (bars * 4 * 60) / durationSec;
    if (raw >= 70 && raw <= 180) cands.push({ bpm: roundBpm(raw), bars });
  }
  if (!cands.length) return null;
  // Prefer the candidate closest to 100 BPM (typical for background/hip-hop beds).
  const sorted = [...cands].sort((a, b) => Math.abs(a.bpm - 100) - Math.abs(b.bpm - 100));
  return { ...sorted[0], alternatives: sorted.slice(1) };
}

export function roundBpm(x: number): number {
  const r = Math.round(x);
  return Math.abs(r - x) < 0.06 ? r : Math.round(x * 10) / 10;
}

/** How many bars a loop of this duration spans at a BPM (rounded to 1/2/4/8/16 when close). */
export function barsAt(durationSec: number, bpm: number): number {
  const bars = (durationSec * bpm) / 240;
  for (const b of [0.5, 1, 2, 4, 8, 16]) if (Math.abs(bars - b) / b < 0.08) return b;
  return Math.max(0.25, Math.round(bars * 4) / 4);
}

/** Semitone shift to move `from` key to `to` key, considering relative major/minor; null if beyond ±limit. */
export function keyShift(from: MusicalKey | null, to: MusicalKey | null, limit = 3): number | null {
  if (!from || !to) return null;
  // Compare in the "relative major" domain so Am fits C.
  const rel = (k: MusicalKey) => (k.minor ? (k.pc + 3) % 12 : k.pc);
  let d = (rel(to) - rel(from) + 12) % 12;
  if (d > 6) d -= 12;
  return Math.abs(d) <= limit ? d : null;
}

/** Normalize a filename for matching: lowercase, no extension, spaces/underscores/dashes collapsed. */
export function normalizeName(s: string): string {
  return stripExt(s.trim().toLowerCase()).replace(/[\s_\-]+/g, ' ').trim();
}
export function compactName(s: string): string {
  return normalizeName(s).replace(/[^a-z0-9#]/g, '');
}
