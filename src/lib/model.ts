// Data model shared by storage, engine, UI and Drive writers.
import type { Category, Kind } from './parse';

export interface Sample {
  id: string;
  originalName: string; // permanent license ID: never renamed
  displayName: string;
  bpm: number | null;
  bpmSource: 'name' | 'estimate' | 'user' | 'none';
  bpmAlternatives?: number[];
  key: string | null; // "F#m", "C"
  kind: Kind;
  category: Category;
  duration: number;
  sampleRate: number;
  channels: number;
  size: number;
  hash: string;
  addedAt: number;
  favorite: boolean;
  hasAudio: boolean; // false once source audio was cleaned up from the phone
  demo?: boolean; // generated in-app, not from Splice: needs no license
  mime?: string;
}

export type PatternId = 'A' | 'B' | 'C' | 'D' | 'F';
export const PATTERN_IDS: PatternId[] = ['A', 'B', 'C', 'D', 'F'];

export interface Step {
  on: boolean;
  vel: number; // 0.1..1
  ratchet: 1 | 2 | 3 | 4;
  rev: boolean;
  pad?: number; // chop mode: index into track.pads order
}

export interface Slice {
  start: number; // fraction 0..1 of the prepared loop
  end: number;
}
export interface PadSettings {
  slice: number; // index into slices
  dir: 'fwd' | 'rev' | 'pingpong';
  pitch: number; // -12..12 semitones
}

export type TrackMode = 'loop' | 'chop' | 'shot';
export interface Track {
  id: string;
  sampleId: string | null;
  name: string;
  mode: TrackMode;
  half: 'off' | 'clean' | 'tape';
  double: boolean;
  vol: number; // 0..1.2
  pan: number; // -1..1
  mute: boolean;
  solo: boolean;
  lowCut: boolean;
  duck: boolean;
  chopMode: 'equal' | 'transient';
  chopCount: 4 | 8 | 16;
  slices: Slice[];
  pads: PadSettings[]; // play order; steps reference pad indices
}

export interface Pattern {
  bars: number; // 1,2,4,8 (Fill is always 1)
  steps: Record<string, Step[]>; // trackId -> steps (16*bars)
}

export interface Project {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  bpm: number;
  bpmLocked: boolean; // false until the user sets it; first loop's tempo becomes default
  matchKey: boolean;
  key: string | null;
  swing: number; // 0..0.5 (fraction of a 16th the off-beats are delayed)
  tracks: Track[];
  patterns: Record<PatternId, Pattern>;
  chain: PatternId[];
  lengthMode: '30' | '60' | '90' | 'custom' | 'request';
  lengthSec: number;
  fadeOut: boolean;
  moods: string[];
  requestId?: string | null;
  requestFileId?: string | null;
  beatId?: string | null; // set once finished
  sampleNames: Record<string, string>; // sampleId -> original filename (kept after cleanup)
}

export type DriveStatus = 'local' | 'queued' | 'uploading' | 'in-drive' | 'needs-auth' | 'error';

export interface BeatRecord {
  id: string;
  projectId: string;
  name: string;
  folderName: string;
  createdAt: number;
  bpm: number;
  key: string | null;
  lengthSec: number;
  moods: string[];
  requestId: string | null;
  requestFileId?: string | null;
  samples: { originalName: string; displayName: string; category: string; demo?: boolean }[];
  covered: Record<string, string>; // originalName -> certificate file name
  certificates: string[];
  driveStatus: DriveStatus;
  driveError?: string;
  driveFolderId?: string;
  drivePath?: string;
  cleanupDoneAt?: number;
}

export const DEFAULT_MOODS = ['dark', 'uplifting', 'tense', 'reflective', 'street', 'spiritual', 'epic'];

export function uid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID().slice(0, 13).replace(/-/g, '');
  return Math.random().toString(36).slice(2, 12);
}

export function emptySteps(bars: number): Step[] {
  return Array.from({ length: 16 * bars }, () => ({ on: false, vel: 0.9, ratchet: 1 as const, rev: false }));
}

export function newProject(name = 'New beat'): Project {
  const now = Date.now();
  const pat = (bars: number): Pattern => ({ bars, steps: {} });
  return {
    id: uid(),
    name,
    createdAt: now,
    updatedAt: now,
    bpm: 90,
    bpmLocked: false,
    matchKey: false,
    key: null,
    swing: 0,
    tracks: [],
    patterns: { A: pat(1), B: pat(1), C: pat(1), D: pat(1), F: pat(1) },
    chain: ['A'],
    lengthMode: '60',
    lengthSec: 60,
    fadeOut: true,
    moods: [],
    requestId: null,
    beatId: null,
    sampleNames: {},
  };
}

export const MAX_TRACKS = 6;

export function newTrack(sample: Sample | null): Track {
  const lowCutOff = !sample || sample.category === 'bass' || sample.category === 'drums' || /kick|808/i.test(sample.originalName);
  return {
    id: uid(),
    sampleId: sample?.id ?? null,
    name: sample?.displayName ?? 'Empty',
    mode: sample?.kind === 'oneshot' ? 'shot' : 'loop',
    half: 'off',
    double: false,
    vol: 0.85,
    pan: 0,
    mute: false,
    solo: false,
    lowCut: !lowCutOff,
    duck: false,
    chopMode: 'equal',
    chopCount: 8,
    slices: [],
    pads: [],
  };
}

export function isDrumTrack(_t: Track, s: Sample | undefined): boolean {
  return !!s && (s.category === 'drums' || s.category === 'perc');
}

/** Steps for a track in a pattern, created on demand and resized to the pattern length. */
export function stepsFor(p: Pattern, trackId: string): Step[] {
  const n = 16 * p.bars;
  let s = p.steps[trackId];
  if (!s) s = p.steps[trackId] = emptySteps(p.bars);
  if (s.length < n) s.push(...emptySteps((n - s.length) / 16));
  if (s.length > n) s.length = n;
  return s;
}

export function clone<T>(x: T): T {
  return JSON.parse(JSON.stringify(x));
}

export function slug(s: string): string {
  return (
    s
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^\w\s-]/g, '')
      .trim()
      .replace(/[\s_]+/g, '-')
      .replace(/-+/g, '-')
      .slice(0, 48) || 'beat'
  );
}

export function dateStamp(t: number): string {
  const d = new Date(t);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
