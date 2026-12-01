// README.md written to My Drive / Sage Music / for Sage (the AI chief of staff who edits the videos).
export const SAGE_README = `# Sage Music: beats made in Quick Beats

This folder is filled by **Quick Beats**, Olusegun's beat app. **House rule for every video: use only
sound effects plus beats from this folder.**

## Structure

    Sage Music/
      README.md            this file
      beats-index.json     list of every finished beat: start here
      Beats/
        2026-11-30_night-drive/
          night-drive.wav        the finished beat (44.1 kHz, 16-bit stereo WAV)  <- put this in the video
          beat.json              details: bpm, key, length, moods, request, samples, license status
          license-sheet.html     readable list of samples and certificate status
          dispute-kit.txt        prewritten YouTube Content ID dispute text
          *.pdf                  Splice certified license(s), once attached
      Requests/
        <your-request>.json      requests you write (see below)
        <your-request>.status.json   written by Quick Beats when a request is fulfilled

## Picking a beat

1. Read \`beats-index.json\`. Each entry has: \`name\`, \`date\`, \`folder\`, \`file\`, \`bpm\`, \`key\`,
   \`lengthSec\`, \`moods\` (dark, uplifting, tense, reflective, street, spiritual, epic, ...),
   \`requestId\`, \`licenseStatus\`.
2. Filter by **mood** first, then **length** (prefer \`lengthSec\` >= the video section; beats end with a
   fade-out, so a slightly longer beat can be trimmed from the end), then **BPM** to match the edit pace
   (70-90 = calm/reflective, 90-110 = walking/street, 120+ = urgent/energetic).
3. If a beat was made for a request, its \`requestId\` matches your request's \`id\`: use that one.
4. Prefer \`licenseStatus: "complete"\` (or \`"not-needed"\`). A \`"partial"\`/\`"missing"\` beat is fine to
   edit with, but tell Olusegun to attach the Splice certificate before the video is published.
5. Use the WAV at \`<folder>/<file>\`. Never use anything else as music.

## Asking for a beat (requests)

Drop a JSON file into \`Requests/\`, one file per request, e.g. \`Requests/req-2026-12-01-ep12.json\`:

    {
      "id": "req-2026-12-01-ep12",
      "videoTitle": "Episode 12: The Real Price of Land",
      "lengthSec": 90,
      "mood": ["reflective", "tense"],
      "bpmRange": { "min": 80, "max": 95 },
      "due": "2026-12-03",
      "notes": "Sparse intro for the first 15s, builds after."
    }

Required: \`id\`, \`videoTitle\`, \`lengthSec\`, \`mood\`. Optional: \`bpmRange\`, \`due\`, \`notes\`.

Quick Beats lists open requests on its home screen. When Olusegun finishes a beat for it, Quick Beats
marks it fulfilled by writing \`status: "fulfilled"\`, \`beatId\`, \`beatPath\` and \`fulfilledAt\` into
the request. If Drive doesn't let the app edit your file (it can only edit files it created), it writes
the same fields to \`Requests/<id>.status.json\` instead. **Treat a request as fulfilled if either says so.**

## Licensing (why the folder has PDFs)

Beats are built from Splice samples, which are royalty-free and non-exclusive. Each beat lists its samples
by original Splice filename (the license ID). Raw samples are never stored here, only finished mixes.
If a video gets a Content ID claim, open the beat's \`dispute-kit.txt\` and follow it, attaching the PDF.
`;
