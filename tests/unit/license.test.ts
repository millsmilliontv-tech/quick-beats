import { describe, it, expect } from 'vitest';
import { matchCertificate, tokenSimilarity, batches } from '../../src/lib/license';

const CERT = `SPLICE
Certified License
This certifies that Olusegun Morrison (Millsmillion TV) is licensed to use the following samples
under the Splice Sounds Terms of Use.
Date: 2026-11-30
Samples
SO_NYC_90_piano_melody_lexington_Dmin.wav
OS_SS_80_songstarter_fall_vocal_Em.wav
AHA_CMET_136_resampled_piano_sadness_chords_
G#m.wav
MB TVS 127 bass loop sh 101 dark sun Amaj
OS_DR_95_drum_loop_dustty.wav
`;

describe('matchCertificate', () => {
  it('matches exact names (case, extension, spacing, wrapped lines)', () => {
    const r = matchCertificate(CERT, [
      'SO_NYC_90_piano_melody_lexington_Dmin.wav',
      'os_ss_80_songstarter_fall_vocal_em.WAV',
      'AHA_CMET_136_resampled_piano_sadness_chords_G#m.wav',
      'MB_TVS_127_bass_loop_sh_101_dark_sun_Amaj.wav',
    ]);
    expect(r.exact).toHaveLength(4);
    expect(r.fuzzy).toHaveLength(0);
    expect(r.missing).toHaveLength(0);
  });
  it('offers a fuzzy match for a typo (needs a confirm tap)', () => {
    const r = matchCertificate(CERT, ['OS_DR_95_drum_loop_dusty.wav']);
    expect(r.exact).toHaveLength(0);
    expect(r.fuzzy).toHaveLength(1);
    expect(r.fuzzy[0].candidate.toLowerCase()).toContain('dustty');
    expect(r.fuzzy[0].score).toBeGreaterThanOrEqual(0.7);
  });
  it('reports samples not in the PDF as missing', () => {
    const r = matchCertificate(CERT, ['KSHMR_Sub_Drop_03.wav', 'CC_TRAP_140_melody_loop_F#min_wet.wav']);
    expect(r.missing).toEqual(['KSHMR_Sub_Drop_03.wav', 'CC_TRAP_140_melody_loop_F#min_wet.wav']);
  });
  it('does not confuse similar names in the same pack', () => {
    const r = matchCertificate('OS_DR_95_drum_loop_dusty.wav', ['OS_DR_95_drum_loop_dusty.wav', 'OS_DR_95_drum_loop_clean.wav']);
    expect(r.exact).toEqual(['OS_DR_95_drum_loop_dusty.wav']);
    expect(r.fuzzy.map((f) => f.name)).not.toContain('OS_DR_95_drum_loop_dusty.wav');
  });
  it('token similarity', () => {
    expect(tokenSimilarity(['a', 'b'], ['a', 'b'])).toBe(1);
    expect(tokenSimilarity(['drum', 'loop'], ['bass', 'line'])).toBe(0);
  });
  it('splits names into safe Splice batches', () => {
    expect(batches(Array.from({ length: 60 }, (_, i) => i)).map((b) => b.length)).toEqual([25, 25, 10]);
  });
});
