# Notalizer

Write, hear and extract lead sheets in the browser: <https://lenzandreas.github.io/notalizer/>. There is no server and no account. Scores are stored in the browser, the last one is open again after a reload, and recordings, PDFs and scores are never uploaded.

## What it does

- **Lead sheet from a song**: an audio or video file, or a YouTube link played in the page, becomes a draft with melody, chords, key, metre and tempo; on request also bass, lead instrument and second voice.
- **Sing or hum** a melody to a click and get it as notes.
- **Import** PDF, scans and photos of printed music, MusicXML, MuseScore, Guitar Pro, MIDI and ABC.
- **Edit** with mouse, keyboard, on-screen piano or touch: several instruments and voices, repeats and jumps, chords with diagrams, slashes, transposition. While you write, the notes that a click would replace turn pale; a finger that rests on the staff gets an enlarged view and slides to the right pitch.
- **Lyrics** in any number of verses: all the words stay in one text field, in the order in which the melody is played with its repeats and endings. The text has one syllable for each note and `_` for a note without a word. New words go one syllable to a note, exactly as you write them; add or delete one, there or on the score, and all that follows moves along. Headings and new lines are only decoration. Where a line does not suit the melody, the text is red but stays as it is; a button puts the signs in for you. A repeat with other words gets a further line under the notes, or is red if you want the same words each time. Some verses stand under the notes, the rest is printed after the music as you wrote it; there a chorus need not be written again. Where a line repeats within a verse, only the first verse stands under the notes. An empty line in the text tells a new verse from a repeated line.
- **Spoken notes** have an x for a head, take words like all others and are heard as a click.
- **Tablature** for guitar, bass and ukulele in any tuning, with fingering, hammer-ons, slides and bends.
- **Check drafts**: doubtful bars are marked, and the scan, PDF or recording can be compared with the score.
- **Practise** with real instrument sounds, slower or faster, in loops, with a metronome and single parts muted.
- **Fit more on a page**: staff, lyrics, line spacing and margins have their own sizes, and one button makes the score just small enough for one or two pages. Verses after the music stand next to each other where that saves a page.
- **Export** PDF, MusicXML, MuseScore, MIDI, MP3, WAV, PNG, SVG, ChordPro and MEI, or print.

MusicXML is the native format. Exported PDFs carry it inside, so they open again without loss.

## Limits

- What is read from recordings, scans and PDFs is a draft to correct. PDFs made by notation software are read best, then clean scans, then recordings. [`tests/README.md`](tests/README.md) has the measured accuracy.
- Lyrics are not transcribed, and handwriting is not read.
- Separating the singing voice makes songs much more accurate, but needs about 2 GB of memory and one to three times the length of the song. It is off by default on phones.
- A YouTube video is recorded while it plays, directly only in Chrome or Edge on a computer. Transcribe only what you are allowed to.
- The browser may clear its storage. Export scores you want to keep.

## Development

```
npm install
npm run dev        # http://localhost:5173
npm test
npm run lint
npm run build      # static files in dist/, for any web server or folder
npm run test:browser   # needs the build, and once: npx playwright install chromium
```

Recording and offline use need `https` or `localhost`. Every change on `main` is published once the tests have passed.

| Folder | Content |
| --- | --- |
| `src/model` | Score model, editing operations, chords, rhythm quantisation |
| `src/io` | File formats |
| `src/render` | Engraving with Verovio, all of a score or only its changed lines; chord diagrams |
| `src/omr` | Reading PDFs (drawing) and scans (pictures) |
| `src/transcribe` | From sound to notes and chords |
| `src/nets` | Running neural networks |
| `src/audio` | Playback, recording, sound export |
| `src/ui` | Interface; `store` holds the state and its commands, `score` shows the score |
| `scripts` | Build fonts, sounds and credits in `public` |
| `tests` | Tests, and [accuracy measurements](tests/README.md) |

[`CLAUDE.md`](CLAUDE.md) explains how the code works and what to change for what, for people and for AI.

Third-party works and their licences are listed in [`public/credits.txt`](public/credits.txt).
