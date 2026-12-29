# Tests and accuracy

`npm test` runs the tests. Three of them compare with MuseScore and need `/usr/bin/musescore3`. `npm run test:browser` runs those in `browser`, with the built app: drawing, mouse, finger, playback.

How well music is read, measured with songs and scores that are not in the repository. Those marked with * were not used for tuning.

| What is read | Material | Right |
| --- | --- | --- |
| Melody, voice separated | 10 real pop songs * | 64 % of the notes |
| Melody, voice not separated | the same | 35 % of the notes |
| Bass, leaving octaves aside | real songs | 77 % |
| Lead instrument, leaving octaves aside | real songs | 84 % of the notes are played then by some instrument |
| PDFs from notation software | 194 PDFs of MuseScore users, one or two staves | 97 % of the notes |
| Scans made by a program, 200 to 300 dpi, also crooked and grainy | 58 scores * | 92 % of the notes |
| Scans of real old editions | 57 pages of chamber and piano music | 88 % of the notes |
| Pasted lyrics | 143 real songs * | 63 % of the notes with words got their own back (25 % with one syllable per note) |

The scripts say at their top how to call them with `npx tsx`:

- `audio/real.ts` for melodies, `audio/lines.ts` for bass, lead instrument and second voice, `audio/evaluate.ts` for the songs in `audio/songs.ts`
- `omr/evaluate.ts` for PDFs and `omr/evaluate-scan.ts` for pictures of them
- `lyrics-fit.ts` for pasted lyrics

Known weaknesses:

- **Recordings**: the second voice is rough, and choirs are much weaker. Doubtful bars are not marked, because the analysis knows too little about its own mistakes.
- **PDFs**: large ensembles and staves with one line.
- **Scans**: dashed bar lines, clefs with an 8 above and staves with one line. 200 dpi are enough; a page takes about 5 to 10 seconds on a computer.
- **Lyrics**: songs that hold many syllables over several notes; where there are few of them, 77 % is right.

[`omr/train`](omr/train/README.md) holds the training of the network that reads scans.
