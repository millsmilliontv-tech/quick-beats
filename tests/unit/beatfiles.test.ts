import { describe, it, expect } from 'vitest';
import { beatJson, upsertIndex, licenseSheetHtml, disputeKit, licenseStatus, beatFolderName, parseRequest, fulfilledRequest, wavFileName } from '../../src/lib/beatfiles';
import type { BeatRecord } from '../../src/lib/model';
import { encodeWav, decodeWav } from '../../src/lib/audio/dsp';

function beat(over: Partial<BeatRecord> = {}): BeatRecord {
  return {
    id: 'b1',
    projectId: 'p1',
    name: 'Night Drive <Ep 12>',
    folderName: beatFolderName('Night Drive <Ep 12>', Date.UTC(2026, 10, 30, 12)),
    createdAt: Date.UTC(2026, 10, 30, 12),
    bpm: 92,
    key: 'Am',
    lengthSec: 60,
    moods: ['dark', 'street'],
    requestId: 'req-12',
    samples: [
      { originalName: 'OS_DR_95_drum_loop_dusty.wav', displayName: 'Drum Loop Dusty', category: 'drums' },
      { originalName: 'SO_NYC_90_piano_melody_lexington_Dmin.wav', displayName: 'Piano Melody Lexington', category: 'keys' },
      { originalName: 'QB_DEMO_kick_one_shot_round.wav', displayName: 'Kick', category: 'drums', demo: true },
    ],
    covered: {},
    certificates: [],
    driveStatus: 'queued',
    ...over,
  };
}

describe('beat.json', () => {
  it('has the fields Sage needs and lists samples by original filename', () => {
    const j = beatJson(beat());
    expect(j).toMatchObject({ schema: 'quick-beats/beat@1', id: 'b1', bpm: 92, key: 'Am', lengthSec: 60, moods: ['dark', 'street'], requestId: 'req-12' });
    expect(j.folder).toBe('Beats/2026-11-30_night-drive-ep-12');
    expect(j.file).toBe('night-drive-ep-12.wav');
    expect(j.samples.map((s) => s.originalName)).toContain('OS_DR_95_drum_loop_dusty.wav');
    expect(j.license).toMatchObject({ status: 'missing', covered: 0, total: 2 });
    expect(j.date).toBe('2026-11-30T12:00:00.000Z');
  });
  it('license status moves missing -> partial -> complete; demo-only needs none', () => {
    expect(licenseStatus(beat())).toBe('missing');
    expect(licenseStatus(beat({ covered: { 'OS_DR_95_drum_loop_dusty.wav': 'c.pdf' } }))).toBe('partial');
    expect(licenseStatus(beat({ covered: { 'OS_DR_95_drum_loop_dusty.wav': 'c.pdf', 'SO_NYC_90_piano_melody_lexington_Dmin.wav': 'c.pdf' } }))).toBe('complete');
    expect(licenseStatus(beat({ samples: [{ originalName: 'x.wav', displayName: 'x', category: 'fx', demo: true }] }))).toBe('not-needed');
  });
});

describe('beats-index.json', () => {
  it('creates, upserts (no duplicates) and sorts newest first', () => {
    let idx = upsertIndex(null, beat());
    expect(idx.beats).toHaveLength(1);
    idx = upsertIndex(idx, beat({ moods: ['epic'] }));
    expect(idx.beats).toHaveLength(1);
    expect(idx.beats[0].moods).toEqual(['epic']);
    idx = upsertIndex(idx, beat({ id: 'b2', name: 'Later', createdAt: Date.UTC(2026, 11, 2), folderName: '2026-12-02_later' }));
    expect(idx.beats.map((b) => b.id)).toEqual(['b2', 'b1']);
    expect(idx.schema).toBe('quick-beats/index@1');
  });
  it('tolerates a corrupt existing index', () => {
    expect(upsertIndex({ beats: 'nope' }, beat()).beats).toHaveLength(1);
    expect(upsertIndex('garbage', beat()).beats).toHaveLength(1);
  });
});

describe('license sheet + dispute kit', () => {
  it('escapes HTML and shows status', () => {
    const h = licenseSheetHtml(beat({ covered: { 'OS_DR_95_drum_loop_dusty.wav': 'cert.pdf' }, certificates: ['cert.pdf'] }));
    expect(h).toContain('Night Drive &lt;Ep 12&gt;');
    expect(h).not.toContain('<Ep 12>');
    expect(h).toContain('Covered: cert.pdf');
    expect(h).toContain('Missing');
    expect(h).toContain('(1/2)');
  });
  it('dispute kit explains non-exclusive licensing and lists Splice samples only', () => {
    const t = disputeKit(beat({ certificates: ['cert.pdf'] }), 'Olusegun');
    expect(t).toMatch(/NON-EXCLUSIVE/);
    expect(t).toMatch(/Content ID/);
    expect(t).toContain('OS_DR_95_drum_loop_dusty.wav');
    expect(t).not.toContain('QB_DEMO_kick');
    expect(t).toContain('cert.pdf');
  });
});

describe('requests', () => {
  it('parses Sage request variants', () => {
    expect(parseRequest({ id: 'r1', videoTitle: 'Ep 1', lengthSec: 90, mood: ['dark'], bpmRange: { min: 80, max: 95 }, due: '2026-12-03' })).toMatchObject({
      id: 'r1', videoTitle: 'Ep 1', lengthSec: 90, mood: ['dark'], bpmMin: 80, bpmMax: 95,
    });
    expect(parseRequest({ video_title: 'Ep 2', length_seconds: '45', mood: 'Tense, Epic' }, 'req-2.json')).toMatchObject({ id: 'req-2', lengthSec: 45, mood: ['tense', 'epic'] });
    expect(parseRequest(null)).toBeNull();
  });
  it('marks a request fulfilled keeping its fields', () => {
    const r = fulfilledRequest({ id: 'req-12', notes: 'x' }, beat(), Date.UTC(2026, 11, 1));
    expect(r).toMatchObject({ id: 'req-12', notes: 'x', status: 'fulfilled', beatId: 'b1' });
    expect(r.beatPath).toBe(`Sage Music/Beats/2026-11-30_night-drive-ep-12/${wavFileName(beat())}`);
  });
});

describe('WAV writer', () => {
  it('writes 16-bit PCM 44.1k that round-trips', () => {
    const n = 4410;
    const ch = [new Float32Array(n), new Float32Array(n)];
    for (let i = 0; i < n; i++) ch[0][i] = ch[1][i] = Math.sin(i / 10) * 0.5;
    const buf = encodeWav({ sr: 44100, ch });
    expect(buf.byteLength).toBe(44 + n * 4);
    const v = new DataView(buf);
    expect(v.getUint16(34, true)).toBe(16);
    expect(v.getUint32(24, true)).toBe(44100);
    const back = decodeWav(buf)!;
    expect(back.ch).toHaveLength(2);
    expect(Math.abs(back.ch[0][100] - ch[0][100])).toBeLessThan(0.001);
  });
});
