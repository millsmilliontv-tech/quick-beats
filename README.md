# Quick Beats

**Live app: https://millsmilliontv-tech.github.io/quick-beats/**

A mobile-first web app (PWA) that turns Splice loops into finished background music for Millsmillion TV videos, fast.
Finished beats land in **Google Drive › Sage Music**, where Sage picks music for the edits.
House rule: videos use only sound effects plus beats made here.

## Install

**Android (Chrome):**
1. Open the link above in Chrome.
2. Tap **⋮ › Add to Home screen** (or **Install app**).
3. Open it once from the home screen.

Quick Beats now appears in Android's **Share** menu. In the Splice app: sample **⋮ › Download › Share › Quick Beats**.
The loop goes straight into the app, keeping its original filename, and never sits in your Downloads folder.

**iPhone (Safari):** open the link in Safari.
- To add sounds: in Splice, tap **Download › Save to Files**. Then in Quick Beats tap **Import** and open **On My Device › Splice › Samples**. If Files opens on iCloud Drive, go back one level.
- iPhone has no web share target, so the picker is the way in.
- You can Add to Home Screen. Using it in a **Safari tab** is the most reliable for sound because of an iOS 26 home-screen audio bug. The app also works around that bug by reviving or recreating audio when you come back.

**Google Drive:** one-time, about 5 minutes. Follow **[SETUP_GOOGLE.md](SETUP_GOOGLE.md)**, then paste the Client ID into **Settings**. Until then, the home screen shows a "Connect Google Drive" card, and finished beats wait on the phone.

## Your first beat in 60 seconds
1. **(0:00) Grab.** In Splice, share 2–3 loops and a one-shot to Quick Beats (or tap **Import**).
   BPM, key, loop/one-shot and category are read from the filename. A "~" means the BPM was estimated: tap the sound to correct it.
2. **(0:10) New beat.** Tap **New beat**, or **Build for this request** on one of Sage's requests to preset length and mood. Then tap **+** on each sound.
   The first loop sets the tempo, and everything is stretched to it.
3. **(0:20) Build.** Tap **▶**.
   - Tap steps to add or remove hits.
   - Tap **✎**, then a step, to set velocity, ratchet ×2/×3/×4, or reverse. Long-press does the same.
   - On a melodic loop, tap **Chop** for 8 pads (or 4/16/Hits). **Drag pads into a new order** for an instant flip, and set ping-pong or pitch per pad.
   - **½×** cycles Clean (pitch kept) and Tape (pitch drops). **2×** doubles.
4. **(0:40) Arrange.** **Copy A to… B**, tweak B, and add **A B** (and **Fill**) to the Song chain. Pick **30/60/90s** or **Fit request**. The fade-out is automatic.
5. **(0:50) Finish.** Tap a mood or two, then **Finish → WAV to Drive**. It renders, uploads, and marks Sage's request fulfilled.
6. **(+1 min) License.** In **Beats**, open the beat:
   1. Tap **Copy names**, then **Open Splice**.
   2. Select the samples and choose **Generate Certified License**. This works on the website or desktop app, not the phone app.
   3. Share the PDF back to Quick Beats.

   It matches the PDF to the samples, files it in the beat's Drive folder, and marks them covered.

After a beat is safely in Drive, its source loops are removed from the phone (15 s undo; turn this off in Settings).
Reopen a beat later and it lists exactly which files to re-download from Splice, with copy buttons. They relink automatically when they come back in.

## Drive structure for Sage

```
My Drive/
  Sage Music/
    README.md              how to pick a beat (mood → length → BPM) and how to file requests
    beats-index.json       every beat: name, date, folder, file, bpm, key, lengthSec, moods, requestId, licenseStatus
    Beats/
      2026-11-30_episode-12-land/
        episode-12-land.wav        the finished beat, 44.1 kHz / 16-bit stereo
        beat.json                  bpm, key, length, moods, request id, samples (original Splice filenames), license status
        license-sheet.html         readable sample list + certificate status
        dispute-kit.txt            prewritten YouTube Content ID dispute text
        splice-license.pdf         certificate(s), once attached
    Requests/
      req-....json                 Sage writes: id, videoTitle, lengthSec, mood, bpmRange?, due?, notes?
      req-....status.json          Quick Beats writes when fulfilled (status, beatPath, fulfilledAt)
```

Raw Splice samples are **never** uploaded or shared. Only finished mixes and license documents go to Drive, as Splice's terms require (see [RESEARCH.md](RESEARCH.md)).

## What's tested

**Unit tests (`npm test`, 76 tests):**
- filename parser, with 38 Splice-style names (11 real catalog names)
- BPM estimate, key shift
- certificate PDF matching: exact, wrapped-line, fuzzy-needs-confirm, missing
- lookahead scheduler, swing, ratchets, arrangement and render-length math
- `beat.json`, `beats-index.json` upsert, license sheet, dispute kit, request parsing and fulfilment
- WAV encoder

**Browser smoke (`npm run test:e2e`)** in Pixel 7 and iPhone 15 emulation, with synthetic WAVs and Google Drive mocked at the network layer:
- first sound within 3 taps
- import, then duplicate detection
- chop, then **drag-reorder pads**, then ping-pong
- step programming, ratchet, undo/redo, ½×
- pattern copy and song chain, then play
- finish: WAV checked (RIFF, 16-bit, 44.1 kHz, not silent, faded); beat.json, license sheet, dispute kit, index and request status written
- no raw samples in Drive
- auto cleanup
- certificate PDF matched (with a fuzzy confirm), uploaded, status complete
- reopen, missing list, re-import, relinked
- share-target POST through the service worker
- offline reload

CI runs both test suites on every push. The iPhone profile runs in real WebKit there, and Pages deploys after the unit tests and build pass.

## Known limits
- **Share target is Android-only.** iPhone uses the picker. That's a web platform limit.
- **Google sign-in lasts about an hour** (browser-only apps get no refresh token). Finish, Attach and Refresh renew it with your tap; queued uploads show "reconnect Drive" otherwise.
- **Requests can't be edited in place.** With the default scopes, Quick Beats can't edit Sage's request files, so it writes `<id>.status.json` next to them. Turn on **Full Drive** in Settings for in-place edits.
- **Splice certificate contents aren't officially documented.** Matching searches the whole PDF text. Loose matches need a confirm tap.
- **The audio engine wasn't tested on a real iPhone** from this Windows machine. CI covers WebKit on Linux. On old Safari without offline AudioWorklet, stretching falls back to a simpler WSOLA engine (lower quality).
- **Key detection comes from filenames only**, not audio.

## Next ideas
- **Chord detection and reharmonize:** detect each loop's chords, suggest compatible loops, and transpose by function rather than just key.
- **Stem split:** separate drums/bass/music inside one loop (on-device model or a private endpoint) to flip parts independently.
- **Splice Variations workflow:** pull Splice "Variations" of a loop as alternates and A/B them in place, keeping license tracking per variation.

## Develop
```
npm install
npm run dev          # http://localhost:5173
npm test             # unit
npm run test:e2e     # browser smoke (builds + previews on :4173)
BASE_URL=https://millsmilliontv-tech.github.io/quick-beats/ npx playwright test   # against the live site
```
Docs: [RESEARCH.md](RESEARCH.md) · [DECISIONS.md](DECISIONS.md) · [SETUP_GOOGLE.md](SETUP_GOOGLE.md)
