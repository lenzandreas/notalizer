# Notalizer

Write, hear and extract lead sheets in the browser. There is no server and no account: scores are stored in the browser, and recordings, PDFs and scores are never uploaded.

## What it does

- **Lead sheet from a song.** Open an audio file (MP3, M4A, WAV, OGG, FLAC, MP4), or a video, or paste a YouTube link and let the page record its own tab while the video plays (on a phone: listen with the microphone, or open a screen recording). The singing voice is separated from the accompaniment first. You get the melody with chord symbols, key, metre and tempo as a draft to correct, and if you like the bass, the leading instrument and a second voice as parts of their own.
- **Sing or hum** a melody to a click and get it as notes, in a new score or at the selected bar.
- **Import** PDF, MusicXML (also compressed), MuseScore, Guitar Pro, MIDI, ABC, and scans or photos of printed music.
- **Edit** with mouse, keyboard, on-screen piano or touch: several instruments and voices, ties, slurs, tuplets, grace notes, articulations, dynamics, repeats, voltas, jumps, sections, lyrics in several verses (typed note by note, or pasted as a text that is split into syllables and fitted to the phrases), transposition, undo, copy and paste, also of whole bars across several staves.
- **Slashes** instead of the melody in any bars, for solos and accompaniment: one for each beat, or with stems to show a rhythm, in which the chords are then played. The notes stay underneath and come back with one click.
- **Tablature** for guitar, bass or ukulele below the staff, or alone with stems for the rhythm and accents, staccato and other articulations. The program chooses strings and frets, as low on the neck as possible and counted from the capo, in standard tuning, drop D, open tunings, with 5-string bass or with every string tuned as you like; any note can be put on another string by dragging its number. Tablature in MusicXML, MuseScore and Guitar Pro files is read with its fingering. Hammer-ons, pull-offs, slides and bends are drawn, played and kept in files.
- **Correct drafts**: bars whose note values did not add up in a scan or PDF are marked, and so is any bar you want to come back to; go from one to the next and tick them off. Type new pitches over a rhythm that is already right.
- **Compare with the original**: the scan or PDF stays above the score or beside it, follows the selected or sounding bar, and a click in it selects the bar in the score. A recording can be heard instead of the instruments or together with them, in time with the score, looped and slower without changing its pitch. The original is stored in the browser with the score, recordings as a small MP3, until you remove it or delete the score.
- **Chords**: symbols above the staff, guitar and ukulele diagrams with alternative fingerings, for a capo and for the tuning of the tablature, chord playback.
- **Listen and practise**: real instrument sounds, slower or faster without changing pitch, loops, count-in, metronome, mute, solo and volume per part.
- **Export** PDF, MuseScore, MusicXML, MIDI, MP3, WAV, PNG, SVG, ChordPro, MEI, or print.

MusicXML is the native format. Exported PDFs carry the MusicXML inside, so they open again without loss.

## Limits

- Transcription of recordings is a draft. In ten real pop songs that were not used for tuning, about 64 % of the melody notes were right with the voice separated and 35 % without; `tests/audio/real.ts` measures this. Separating the voice needs about 2 GB of memory and one to three times the length of the song, so it is off by default on phones. Leaving octaves aside, about 77 % of the bass is right, and about 84 % of the notes of the lead instrument are really played then by some instrument; the second voice is rough. Choirs are much weaker. Lyrics are not transcribed. Doubtful bars are not marked in transcriptions: what the analysis knows about its own mistakes is too little to be a help.
- Recording a YouTube video takes as long as the video. Recording it directly needs Chrome or Edge on a computer. Videos whose owners forbid embedding cannot be used. Transcribe only what you are allowed to.
- Pasted lyrics: in 143 real songs that were not used for tuning, 63 % of the notes with words got their own words back (25 % with one syllable per note); 77 % where few syllables are held over several notes. The rest can be moved with the arrows in the Edit panel. `tests/lyrics-fit.ts` measures this.
- PDFs made by notation software are read from their drawing. In 194 PDFs of MuseScore users with one or two staves, 97 % of the notes were right. Large ensembles and staves with one line are weaker.
- Scans and photos are read by a small neural network of our own, which finds the signs; the music is then put together as from a drawing. In 58 scores that were not used for tuning, printed and scanned by a program at 200 to 300 dpi, also crooked and grainy, about 92 % of the notes were right; in 57 pages of real old editions of chamber and piano music, 88 %. 200 dpi are enough, a page takes about 5 to 10 seconds on a computer and can be cancelled. Dashed bar lines, clefs with an 8 above and staves with one line are not read well, handwriting not at all. Compare the result with the original. `tests/omr/train` holds the training.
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
