# Decisions log

Choices made while building Quick Beats autonomously, with the reason for each.

## Platform
1. **Vite + TypeScript + Preact (+ @preact/signals).**
   - Preact is about 4 KB and gives components without React's weight.
   - Signals keep state updates cheap.
   - Main bundle: about 45 KB gzipped.
   - The Signalsmith WASM (44 KB gz) and pdf.js (130 KB gz + worker) are lazy-loaded only when needed.
2. **Relative base path (`base: './'`).** One build works at `https://millsmilliontv-tech.github.io/quick-beats/` and at localhost root (tests). The manifest uses relative `start_url`, `scope` and `share_target.action`. The service worker is registered as `./sw.js`, so its scope is `/quick-beats/`.
3. **Hand-written service worker, not a plugin.** It does two jobs:
   - **Share target:** receives the POST, writes the files to an IndexedDB inbox, then sends a 303 redirect.
   - **Offline:** precaches the app.

   A small Vite plugin injects the list of built files and a version hash. Matching uses `ignoreVary`, because Vite and GitHub Pages send `Vary` headers that otherwise break offline matching for `crossorigin` module scripts. Found by test.
4. **Storage: IndexedDB with ArrayBuffers**, not Blobs, which are less reliable in iOS IndexedDB. The share inbox is a separate database so the SW and the app never fight over schema versions. Persistent storage is requested.

## Audio
5. **Every transform is pre-rendered once and cached.** This covers time-stretch, key shift, half/double speed and tape. Playback is then plain `AudioBufferSourceNode`.
   - Signalsmith Stretch runs inside an `OfflineAudioContext`.
   - A probe confirmed it is time-aligned: 120 to 100 BPM onsets landed within 2 ms of target in 0.26 s.
6. **Seamless loops:** the loop is stretched as 3 copies and the middle copy is kept. This removes edge artifacts at the loop point.
7. **Fallback:** an in-JS WSOLA stretcher is used if the Signalsmith worklet can't run offline (older Safari). Settings shows which engine ran.
8. **Half speed is per track**, cycling Off → Clean → Tape, with a 2× toggle next to it.
   - **Clean** = 2× stretch, pitch kept.
   - **Tape** = tempo-match, then varispeed 0.5 (half speed, octave down).

   Per track is more useful than per project: e.g. half-time keys over normal drums.
9. **Track modes:**
   - **Loop** ("whole loop"): a step plays or re-triggers the full loop. Mono per track, with an 8 ms choke.
   - **Chop:** steps reference pads, in pad order.
   - **Shot:** polyphonic one-shot.
10. **Chop flip semantics:** steps point at pad positions, not slices. Chopping auto-places each pad at its slice's original step. Dragging pads into a new order therefore instantly plays a rearranged flip.
    - Per-pad: direction (fwd/rev/ping-pong) and pitch (±12 semitones, MPC-style varispeed).
    - Per-step: reverse flips the pad's direction.
11. **Pattern length 1/2/4/8 bars**, 16 steps per bar, shown one bar at a time. Adding a loop auto-sizes the empty patterns to the loop's length, so a 4-bar loop isn't cut to its first bar. **Fill is fixed at 1 bar.**
12. **Same `scheduleStep()` for live and offline render**, so what you hear is what you get.
    - Lookahead scheduler: 25 ms tick, 120 ms horizon, skips steps that are already late instead of bursting.
    - Master chain: −6 dB-threshold limiter, then peak-normalize to −1 dBFS.
    - WAV: 16-bit TPDF-dithered.
13. **Key match** uses relative major/minor (Am fits C). Shifts are limited to ±3 semitones; anything further is left alone and flagged "key too far".
14. **Default tempo** = the first loop's BPM, until the user changes tempo. Request BPM ranges preset the midpoint.
15. **Low-cut** (150 Hz high-pass) is on by default except for drums/bass categories and names containing kick/808. **Duck under drums**: the track dips to −8 dB on each drum/perc hit and recovers over about 150 ms.
16. **Length:**
    - With fade-out: renders exactly the target seconds, with a fade of 1.5–4 s (2 bars where possible).
    - Without fade-out: whole bars plus a 1 s tail.
    - "Fit request" uses the request's `lengthSec`.
17. **iOS 26 silent-audio bug:**
    - On `visibilitychange` / `pageshow` / `focus`, the app tries `resume()`.
    - If the context isn't running within 400 ms, it closes and recreates it, and the player rebuilds its graph.
    - A silent buffer plays on the first tap to unlock audio.
    - The UI recommends Safari-tab use.

## Library
18. **The original filename is the permanent license ID**, never changed. A cleaned display name is derived from it.
    - Duplicates are detected by SHA-256 of the bytes.
    - A file with the same name whose audio was cleaned up is relinked, not duplicated.
19. **BPM:**
    - From the filename first: standalone 50–200 token, `128BPM`, or `128 BPM`.
    - Trailing index numbers on drum hits (`Kick_120`) are ignored.
    - Otherwise estimated from duration at 1/2/4/8/16 bars within 70–180, preferring the candidate nearest 100.
    - Alternatives (incl. ×2/÷2) are one tap away.
20. **Demo kit:** 5 synth sounds generated in code, named Splice-style with a `QB_DEMO_` prefix. This gives a first sound in 2 taps. Demo sounds are flagged and need no license.

## Google Drive
21. **Scopes: `drive.file` + `drive.readonly`** (as specified).
    - `drive.file` lets the app create and update its own files.
    - `drive.readonly` lets it read Sage's request files.
    - Both work for a Testing-mode app with the owner as test user.
22. **Request fulfilment under those scopes.** `drive.file` cannot edit files the app didn't create, so Quick Beats can't write into Sage's request file in place. It tries in place first; on 403 it writes `Requests/<id>.status.json`, which the app owns, with the same fields. The Sage README says to treat either as fulfilled. Settings has an opt-in **Full Drive** (`drive`) switch for true in-place edits.
23. **Token handling:** Google Identity Services token client, browser only, no backend, no client secret.
    - Tokens last about 1 h. The app re-requests one at the start of user taps (Finish, Attach, Refresh) so the popup keeps its user gesture.
    - Uploads queue in IndexedDB and retry with backoff (5 s, 15 s, 45 s … up to 10 min) and on the `online` event.
    - Each beat shows its status: waiting / uploading / in Drive / reconnect / failed-retrying.
24. **Idempotent upload steps:** files are upserted by name. The WAV is confirmed by listing the folder before the local copy is deleted. `beats-index.json` is read, modified and written, and a corrupt index is tolerated.
25. **The client ID lives in Settings (localStorage)**, so no rebuild is needed. The repo is public, but no secret is ever needed or committed.

## Licensing
26. **Splice limits shown:** 50 samples per PDF and 100 licenses per 24 h, from the current support article. Because an older FAQ says 25, copy buttons batch 25 names at a time.
27. **Certificate matching:**
    - pdf.js text, with lines rebuilt from glyph positions.
    - Normalized exact match: case, extension, spaces/underscores/dashes, and names wrapped across lines.
    - Fuzzy matches (token + edit similarity ≥ 0.7) need a confirm tap.
    - One PDF can cover several beats.
28. **Never upload raw samples.** Only the WAV, beat.json, license-sheet.html, dispute-kit.txt and certificate PDFs are written. The e2e test asserts that no sample filename appears in Drive.

## Cleanup
29. **Auto-delete source loops** once the WAV is confirmed in Drive (on by default, 15 s undo). Samples used by other unfinished projects and demo sounds are kept. A pending deletion survives an app restart. Sample records (names, BPM, key) are kept for re-download and relink.

## Testing
30. **Unit tests (Vitest, 76):**
    - parser: 38 Splice-style names, 11 of them real catalog names
    - BPM estimate and key shift
    - certificate matching
    - scheduler and arrangement math
    - beat.json / index / license sheet / dispute kit / request writers
    - WAV encoder
31. **Playwright smoke** on Pixel 7 and iPhone 15 profiles, with synthetic WAVs and a fake Drive + GIS at the network layer. It covers:
    - first sound in 3 taps
    - the full flow, including drag-to-reorder pads, the Drive files, request sidecar, cleanup, license match and relink
    - share-target POST through the service worker
    - offline reload

    Playwright's **Windows** WebKit build has no Web Audio, so locally the iPhone profile runs in Chromium. In CI (Linux) it runs in real **WebKit**.
