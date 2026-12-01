# Research: Splice facts that shape Quick Beats

Checked 2026-11-30 against official Splice sources. Anything not confirmed by an official page is marked **unverified**.

## 1. Getting sounds off the phone

**Steps in the mobile app.** Tap the three-dot menu on a sample, then **Add to Library**, then **Download**. Splice then offers two choices:
- **Save to Files** keeps the file on the phone.
- **Share** sends it to another app (AirDrop, text, cloud storage).

Source: [How do I download sounds on the Splice mobile app](https://support.splice.com/en/articles/8652880-how-do-i-download-sounds-on-the-splice-mobile-app)

**Where saved files land:**
- **iOS:** Files › On My Device › Splice › Samples. The Files app often opens on iCloud Drive, so you have to go back one level first.
- **Android:** Files › Internal Storage › Download › Splice. Splice says this "may vary by device."

**Unverified:** whether Share hands over the actual WAV file. Splice doesn't name the format, but it implies a real file is sent (AirDrop, text).

**What this means for the design:**
- **Android:** the main route is **Download → Share → Quick Beats**. A Web Share Target that accepts `audio/*`, the common audio extensions and `application/pdf` takes the file straight into app storage, so nothing piles up in `Download/Splice`.
- **Fallback:** a multi-file picker. Its tip shows the Android path above.
- **iPhone:** PWAs can't be share targets, so iPhone users use **Save to Files**, then the picker. A one-time tip shows the iOS path.

## 2. File naming

**Splice's creator guide** (creators.splice.com/file-naming) was behind a login. These rules come from its search summary:
- underscores, no spaces
- the pack/label code comes first
- BPM comes right after the code on rhythmic files
- tonal files end with a key or root note
- "loop" / "one shot" are optional

**Catalog names fetched from splice.com:**
- `SO_NYC_90_piano_melody_lexington_Dmin.wav`
- `OS_SS_80_songstarter_fall_vocal_Em.wav`
- `AHA_CMET_136_resampled_piano_sadness_chords_G#m.wav`
- `NW_PTCR_150_piano_loop_KnowWhy_Gm.wav`
- `OS_VV3_70_piano_chords_nectar_Fm.wav`
- `DBK_LIII_89_acoustic_piano_theme_high_loop_mafioso_Emin.wav`
- `SO_AS2_96_keys_piano_chords_sad_kolda_Bbmin.wav`
- `OS_6IX_98_piano_melody_afterdark_A#m.wav`
- `MB_TVS_127_bass_loop_sh_101_dark_sun_Amaj.wav`
- `MB_TVS_bass_one_shot_sh_101_you_know_me_Am.wav`

**KSHMR is an outlier** (from search snippets, unverified): `KSHMR_Short_Fill_128BPM_27.wav`, `KSHMR_Sub_Drop_03.wav`. It writes the tempo as `128BPM` and adds index numbers. Some older packs also ship as AIFF.

**What this means for the parser:**
- **BPM:** a standalone 50–200 number token, or `NNNbpm` / `NNN BPM`.
  - Skip numbers glued to letters, such as `VV3`, `6IX`, `101`, `sh_101`. They're out of range anyway, or they come after the description.
  - Skip trailing index numbers on one-shots (`Kick_09`).
- **Key:** usually the last token, e.g. `Dmin`, `Em`, `G#m`, `Bbmin`, `Cmaj`, `Amaj`, `A#m`.
- **Loop vs one-shot:** take an explicit token first. Otherwise a BPM means loop, and a short file with no BPM means one-shot.
- **Category:** keyword match on the description tokens.
- **License ID:** the original filename is kept untouched as the sample's permanent license ID.

## 3. Certified license PDF

**Where to make it.** On the **splice.com website or the desktop app** only: Library › Sounds, then the three-dot menu, then **Generate Certified License**. You enter your full legal name and your artist name. The desktop app can select several samples with checkboxes.
- Source: [How do I generate a certified license](https://support.splice.com/en/articles/8652641-how-do-i-generate-a-certified-license-for-my-samples) (dated Oct 19, 2026)
- No source mentions doing this in the mobile app, so the app assumes it can't. Quick Beats opens the website in the phone browser instead.

**Limits, from the current support article:**
- **50 samples per PDF.**
- **100 licenses per 24 hours.**
- You must own every selected sample.
- The older Licensing FAQ (2024) still says 25 per license. The app shows 50, with a note that Splice has used 25 before. Big beats are split into batches of 25 to be safe.

**Email copy:** yes. You download the PDF, and Splice also emails one.

**PDF contents:** no official field list. It includes the names you entered. Sample filenames, date and license ID are **unverified**. The matcher therefore searches the whole PDF text for each filename, tolerating:
- case differences
- a missing extension
- spaces vs underscores
- line breaks

Anything that matches only loosely (fuzzy) needs a confirm tap.

**"Your Sounds" URL:** https://splice.com/sounds/your-sounds/samples. Splice's blog links it as "Your Sounds", and it needs a login. Newer docs call the same place Library › Sounds.

## 4. Terms that matter

[Terms of Use](https://splice.com/terms) (updated Nov 2, 2026) and the [Licensing FAQ](https://support.splice.com/en/articles/8652642-splice-sounds-licensing-faq):

- **Royalty-free, non-exclusive, perpetual license** for sounds you download. This covers Creative Works such as film, TV, games and vlogs, monetized uploads included.
- **Prohibited (§2.3.1.4):**
  - sublicensing or distributing sounds in isolation as samples or loops
  - sharing or transferring sounds to third parties
  - putting them in new sample packs
  - **(h)** using sounds "as source or training material for generative or other types of artificial intelligence models"
- **Content ID:** Splice says it can't guarantee tracks won't be flagged. The certified license is "all you need to show proof" when disputing a claim. Splice publishes no Content ID guidance of its own (**unverified**). YouTube's Content ID rules require exclusive rights to the reference material, and Splice sounds are non-exclusive. The dispute kit cites this. For originality problems, Splice gives copyright@splice.com.

**Design rules that follow:**
1. Quick Beats **never uploads, shares or exports raw Splice samples**. Only finished mixes (WAV), `beat.json`, the license sheet, the dispute kit and certificate PDFs go to Drive. The upload code only accepts those kinds of file.
2. No AI or ML runs on the sounds. Parsing, BPM estimation and transient detection are plain signal processing on the user's own device.
3. Source loops are deleted from the phone after a beat is safely in Drive. The beat keeps the filenames, so it can be re-downloaded and relinked later.
