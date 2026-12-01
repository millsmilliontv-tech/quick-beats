import { describe, it, expect } from 'vitest';
import { parseFilename, formatKey, estimateBpm, decideKind, keyShift, parseKeyString, barsAt, normalizeName } from '../../src/lib/parse';

type Exp = { bpm: number | null; key: string; kind?: 'loop' | 'oneshot' | null; cat: string };
// Realistic Splice-style names (first 11 are real catalog names, see RESEARCH.md).
const CASES: [string, Exp][] = [
  ['SO_NYC_90_piano_melody_lexington_Dmin.wav', { bpm: 90, key: 'Dm', cat: 'keys' }],
  ['OS_SS_80_songstarter_fall_vocal_Em.wav', { bpm: 80, key: 'Em', kind: 'loop', cat: 'vocal' }],
  ['AHA_CMET_136_resampled_piano_sadness_chords_G#m.wav', { bpm: 136, key: 'G#m', cat: 'keys' }],
  ['NW_PTCR_150_piano_loop_KnowWhy_Gm.wav', { bpm: 150, key: 'Gm', kind: 'loop', cat: 'keys' }],
  ['OS_VV3_70_piano_chords_nectar_Fm.wav', { bpm: 70, key: 'Fm', cat: 'keys' }],
  ['DBK_LIII_89_acoustic_piano_theme_high_loop_mafioso_Emin.wav', { bpm: 89, key: 'Em', kind: 'loop', cat: 'keys' }],
  ['SO_AS2_96_keys_piano_chords_sad_kolda_Bbmin.wav', { bpm: 96, key: 'Bbm', cat: 'keys' }],
  ['OS_6IX_98_piano_melody_afterdark_A#m.wav', { bpm: 98, key: 'A#m', cat: 'keys' }],
  ['MB_TVS_127_bass_loop_sh_101_dark_sun_Amaj.wav', { bpm: 127, key: 'A', kind: 'loop', cat: 'bass' }],
  ['MB_TVS_bass_one_shot_sh_101_you_know_me_Am.wav', { bpm: null, key: 'Am', kind: 'oneshot', cat: 'bass' }],
  ['MB_TVS_127_bass_loop_sh_101_smooth_groove_Cmaj.wav', { bpm: 127, key: 'C', kind: 'loop', cat: 'bass' }],
  ['KSHMR_Short_Fill_128BPM_27.wav', { bpm: 128, key: '', cat: 'drums' }],
  ['KSHMR_Sub_Drop_03.wav', { bpm: null, key: '', cat: 'fx' }],
  ['OS_DR_95_drum_loop_dusty.wav', { bpm: 95, key: '', kind: 'loop', cat: 'drums' }],
  ['TL_DH_snare_one_shot_tight.wav', { bpm: null, key: '', kind: 'oneshot', cat: 'drums' }],
  ['CC_TRAP_140_melody_loop_F#min_wet.wav', { bpm: 140, key: 'F#m', kind: 'loop', cat: 'melodic' }],
  ['RARE_90_bass_loop_Cmaj.wav', { bpm: 90, key: 'C', kind: 'loop', cat: 'bass' }],
  ['ESM_Lofi_Drums_Loop_85bpm.wav', { bpm: 85, key: '', kind: 'loop', cat: 'drums' }],
  ['Cymatics - Hope Piano Loop - 85 BPM C Maj.wav', { bpm: 85, key: 'C', kind: 'loop', cat: 'keys' }],
  ['vocal_chop_shout_Gm_128.wav', { bpm: 128, key: 'Gm', cat: 'vocal' }],
  ['SM101_Kick_09.wav', { bpm: null, key: '', cat: 'drums' }],
  ['OS_BT_Kick_120.wav', { bpm: null, key: '', cat: 'drums' }],
  ['GS_AFRO_110_perc_loop_shaker_groove.wav', { bpm: 110, key: '', kind: 'loop', cat: 'perc' }],
  ['GS_AFRO_110_conga_loop.wav', { bpm: 110, key: '', kind: 'loop', cat: 'perc' }],
  ['PL_RNB_74_rhodes_chords_Ebmaj.wav', { bpm: 74, key: 'Eb', cat: 'keys' }],
  ['SS_SOUL_92_guitar_loop_warm_Db.wav', { bpm: 92, key: 'Db', kind: 'loop', cat: 'melodic' }],
  ['UNDRGRND_808_one_shot_long_F.wav', { bpm: null, key: 'F', kind: 'oneshot', cat: 'bass' }],
  ['BL_TRAP_145_808_loop_slide_Cm.wav', { bpm: 145, key: 'Cm', kind: 'loop', cat: 'bass' }],
  ['OS_DRL_160_drum_break_amen_chop.wav', { bpm: 160, key: '', kind: 'loop', cat: 'drums' }],
  ['RV_FX_riser_long_8bars.wav', { bpm: null, key: '', cat: 'fx' }],
  ['SPLC_impact_hit_dark.wav', { bpm: null, key: '', kind: 'oneshot', cat: 'fx' }],
  ['OS_CHOIR_100_choir_pad_spiritual_Am.wav', { bpm: 100, key: 'Am', cat: 'vocal' }],
  ['GOSP_82_organ_loop_church_Bb.wav', { bpm: 82, key: 'Bb', kind: 'loop', cat: 'keys' }],
  ['TOP_175_hats_loop_fast.wav', { bpm: 175, key: '', kind: 'loop', cat: 'drums' }],
  ['strings_loop_epic_120_Dmaj.aif', { bpm: 120, key: 'D', kind: 'loop', cat: 'melodic' }],
  ['OS_ASL_tambourine_hit_04.wav', { bpm: null, key: '', kind: 'oneshot', cat: 'perc' }],
  ['xx_lofi_keys_loop_A_75.wav', { bpm: 75, key: '', kind: 'loop', cat: 'keys' }],
  ['OS_PR_88_flute_melody_C#minor.wav', { bpm: 88, key: 'C#m', cat: 'melodic' }],
];

describe('parseFilename (Splice-style names)', () => {
  it('has 30+ realistic cases', () => expect(CASES.length).toBeGreaterThanOrEqual(30));
  for (const [name, exp] of CASES) {
    it(name, () => {
      const p = parseFilename(name);
      expect(p.originalName).toBe(name);
      expect(p.bpm).toBe(exp.bpm);
      expect(formatKey(p.key)).toBe(exp.key);
      if (exp.kind !== undefined) expect(p.kind).toBe(exp.kind);
      expect(p.category).toBe(exp.cat);
      expect(p.displayName.length).toBeGreaterThan(0);
      expect(p.displayName).not.toMatch(/\.wav$/i);
    });
  }
  it('cleans display names', () => {
    expect(parseFilename('OS_DR_95_drum_loop_dusty.wav').displayName).toBe('Drum Loop Dusty');
    expect(parseFilename('SO_NYC_90_piano_melody_lexington_Dmin.wav').displayName).toBe('Piano Melody Lexington');
  });
});

describe('estimateBpm', () => {
  it('finds 90 BPM for a 4-bar loop of 10.667s', () => {
    expect(estimateBpm(10.6667)!.bpm).toBe(90);
  });
  it('offers alternatives', () => {
    const e = estimateBpm(2.0)!; // 1 bar=120, 2 bars? 240 out; 0.5? -> only 120
    expect(e.bpm).toBe(120);
    const e2 = estimateBpm(4.8)!; // 1 bar = 50 (out), 2 bars = 100, 4 bars = 200 (out)
    expect(e2.bpm).toBe(100);
  });
  it('stays in 70-180', () => {
    for (const d of [1.5, 3, 5, 7.3, 12, 20, 33]) {
      const e = estimateBpm(d);
      if (e) {
        expect(e.bpm).toBeGreaterThanOrEqual(70);
        expect(e.bpm).toBeLessThanOrEqual(180);
      }
    }
  });
  it('returns null for unusable durations', () => expect(estimateBpm(0)).toBeNull());
});

describe('kind, bars, keys', () => {
  it('decides kind from duration when the name is silent', () => {
    expect(decideKind(parseFilename('mystery_sound.wav'), 0.8)).toBe('oneshot');
    expect(decideKind(parseFilename('mystery_sound.wav'), 8)).toBe('loop');
  });
  it('rounds bars', () => {
    expect(barsAt(10.6667, 90)).toBe(4);
    expect(barsAt(2, 120)).toBe(1);
  });
  it('key shift uses relative major/minor and limits to ±3', () => {
    expect(keyShift(parseKeyString('Am'), parseKeyString('C'))).toBe(0);
    expect(keyShift(parseKeyString('C'), parseKeyString('D'))).toBe(2);
    expect(keyShift(parseKeyString('C'), parseKeyString('A'))).toBe(-3);
    expect(keyShift(parseKeyString('C'), parseKeyString('F#'))).toBeNull();
    expect(keyShift(parseKeyString('Dm'), parseKeyString('Em'))).toBe(2);
  });
  it('normalizes names for matching', () => {
    expect(normalizeName('OS_DR_95_Drum Loop-dusty.WAV')).toBe('os dr 95 drum loop dusty');
  });
});
