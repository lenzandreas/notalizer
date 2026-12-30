# Notalizer

Editor for lead sheets that runs in the browser alone: React, TypeScript, Vite; Verovio engraves. What it does: `README.md`.

## Commands

```
npx tsc --noEmit && npm run lint     # after every change
npx vitest run tests/edit.test.ts    # one file; `npm test` runs all (about 25 s)
npm run build && npm run test:browser   # after changes to drawing, pointer, playback
```

## Find your way

Every file begins with a line that says what it is for. Read these lines instead of the files:

```
grep -rm1 -A1 '^/\*\*' src/ui --include='*.ts*'
```

| Folder | May use |
| --- | --- |
| `src/model`: the score and everything that is worked out from it. Pure functions, no browser | – |
| `src/io`, `src/render`, `src/omr`, `src/transcribe`, `src/nets`, `src/audio`: formats, engraving, reading PDFs and scans, listening, networks, sound | `model`, each other where needed |
| `src/ui`: components; `ui/store` has the state and all commands, `ui/score` the score on the screen | all |

Nothing outside `ui` imports from `ui`. Heavy modules load on demand (`import()` or a worker).

Large files to read in parts only: `omr/reconstruct.ts`, `io/musicxml-read.ts`, `io/musescore.ts`.

## How it works

- `model/types.ts` is the whole score, plain data. Times are ticks (`PPQ` = 10080 for a quarter), `measures[m]` holds what all parts share.
- Pitches are written, not sounding (`part.transpose`); keys are concert pitch.
- Voice 0 of a bar always adds up to its length, the others may be empty. A bar without notes is one rest with `full`.
- `model/edit` changes the score it is given. The interface wraps it in `S.edit((d) => …)`, which is one undo step; the same `key` merges steps.
- Ids from `uid()` are kept through MEI and SVG, so an element on the screen has the id of its note.
- One change flows: `S.edit` → new `score` → `ui/score/useDrawing` → worker (`render/engrave`, only changed lines) → SVG → `geometry` for clicks, caret and playhead.
- The browser keeps the score as it is in memory (`ui/library.ts`), so scores of older versions come back: new properties are optional.
- MusicXML is the file format that loses nothing; what it has no word for goes into `<?notalizer …?>`. Our PDFs carry it inside.
- `model/timeline.ts` unrolls repeats for playing, MIDI and sound export; `model/song-row.ts` lays the words on that order.
- `Ev.lyrics` holds the words under the notes and is the only truth: the text field is read from it (`model/song-text.ts`). `Score.after` is the text after the music.

## Adding things

**A key**: one line in `ui/shortcuts.ts`; it feeds the help. Buttons show it with `keys="T"`.

**A property of notes** (`git show 735879f` added spoken notes):

1. `model/types.ts`; `note()` in `model/score.ts` if copies must keep it; the edit in `model/edit/signs.ts`
2. what follows from it: `model/timeline.ts` (sound), `tab.ts`, `accidentals.ts`, `slash.ts`
3. `io/mei.ts` (the screen, print, PDF), `io/musicxml-write.ts` and `-read.ts`, `io/musescore-write.ts` and `musescore.ts`, `io/midi.ts`
4. a command in `ui/store/commands.ts`, then `Toolbar.tsx` or `panels/EditPanel.tsx`, and a key
5. a round trip in `tests`; add it to `richScore` and `dump` in `tests/helpers.ts`

**An instrument**: `INSTRUMENTS` in `model/score.ts`. **A file format**: `io/files.ts`; importers best translate to MusicXML (`io/foreign.ts`).

## Style

- No semicolons, single quotes, two spaces. There is no formatter: match the code around, and leave lines alone that you do not change.
- Lines in new and changed code have at most 160 characters.
- Comments say what a thing is for or why, not what the code does. Plain English for people who read music, in comments, texts and commit subjects.
- New files begin with their line. One topic for each file; split one that grows beyond about 400 lines.
- Prefer a function in `model` with a test to logic in a component.
- Errors people see say what they can do. No uploads and no servers: everything stays in the browser.
- Reproduce a bug in a test before mending it. The measured accuracy in `tests/README.md` must not get worse.
