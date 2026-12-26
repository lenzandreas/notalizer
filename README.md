# Notalizer

Write, hear and extract lead sheets in the browser. There is no server and no account: scores are stored in the browser, and recordings, PDFs and scores are never uploaded.

## What it does

- **Lead sheet from a song.** Open an audio file (MP3, M4A, WAV, OGG, FLAC, MP4), or paste a YouTube link and let the page record its own tab while the video plays. You get the melody with chord symbols, key, metre and tempo as a draft to correct.
- **Sing or hum** a melody to a click and get it as notes, in a new score or at the selected bar.
- **Import** PDF, MusicXML (also compressed), MuseScore, Guitar Pro, MIDI, ABC, and scans or photos of printed music.
- **Edit** with mouse, keyboard, on-screen piano or touch: several instruments and voices, ties, slurs, tuplets, grace notes, articulations, dynamics, repeats, voltas, jumps, sections, lyrics in several verses, transposition, undo, copy and paste.
- **Chords**: symbols above the staff, guitar diagrams with alternative fingerings, capo and tunings, chord playback.
- **Listen and practise**: real instrument sounds, slower or faster without changing pitch, loops, count-in, metronome, mute, solo and volume per part.
- **Export** PDF, MusicXML, MIDI, MP3, WAV, PNG, SVG, ChordPro, MEI, or print.

MusicXML is the native format. Exported PDFs carry the MusicXML inside, so they open again without loss.

## Limits

- Transcription of recordings is a draft. A clear lead voice over a light accompaniment works best. Choirs, dense mixes and unaccompanied singing without a steady beat are much weaker. Lyrics are not transcribed.
- Recording a YouTube video takes as long as the video and needs Chrome or Edge on a computer. Videos whose owners forbid embedding cannot be used. Transcribe only what you are allowed to.
- PDFs made by notation software are read from their drawing and come out nearly complete. Scans are read by image recognition: check them against the original. Handwriting is not supported.
- The browser may clear its storage. Export scores you want to keep.

## Development

```
npm install
npm run dev        # http://localhost:5173
npm test
npm run build      # static files in dist/, to be served from any web server or folder
```

Recording and offline use need `https` or `localhost`. `.github/workflows/pages.yml` publishes `dist` on GitHub Pages after every change on `main`, once the tests have passed. The live site is <https://lenzandreas.github.io/notalizer/>.

| Folder | Content |
| --- | --- |
| `src/model` | Score model, editing operations, chords, rhythm quantisation |
| `src/io` | MusicXML, MIDI, MuseScore, Guitar Pro, ABC and the other formats |
| `src/omr` | Reading PDFs (drawing) and scans (pictures) |
| `src/transcribe` | From sound to notes and chords |
| `src/audio` | Playback, recording, sound export |
| `src/ui` | Interface |
| `tests/audio`, `tests/omr` | Accuracy measurements against songs and prints with known content |

Third-party works and their licences are listed in [`public/credits.txt`](public/credits.txt), written by `scripts/build-credits.mjs`.
