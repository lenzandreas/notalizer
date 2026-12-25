/** Songs with known notes and chords, arranged automatically, for measuring the transcription. */
import { chordPcs } from '../../src/model/chords'
import { writeAt } from '../../src/model/edit'
import { instrument, measureLen, note, newPart, tempoAt } from '../../src/model/score'
import { spellMidi } from '../../src/model/pitch'
import { tinyScore } from '../../src/model/tiny'
import { amazingGrace } from '../../src/model/demos'
import { PPQ, type Score } from '../../src/model/types'

const saints = () =>
  tinyScore({
    title: 'When the Saints', fifths: -1, tempo: 132, instruments: ['Tenor Sax'].slice(0, 0).concat('Voice'),
    voices: [`[F] r:4 F4:4 A4:4 Bb4:4 | C5:1 | r:4 F4:4 A4:4 Bb4:4 | C5:1 | r:4 F4:4 A4:4 Bb4:4 | C5:2 A4:2 | F4:2 A4:2 | [C7] G4:1 | r:4 A4:4 A4:4 G4:4 | [F] F4:2. F4:4 | [F7] A4:2 C5:4 C5:4 | [Bb] Bb4:1 | [F] r:4 A4:4 Bb4:4 C5:4~ | C5:4 A4:4 F4:2 | [C7] G4:1 | [F] F4:1`],
  })
const joy = () =>
  tinyScore({
    title: 'Ode to Joy', fifths: 2, tempo: 112, instruments: ['Violin'],
    voices: [`[D] F#4:4 F#4:4 G4:4 A4:4 | [A] A4:4 G4:4 F#4:4 E4:4 | [Bm] D4:4 D4:4 E4:4 F#4:4 | [D] F#4:4. E4:8 [A] E4:2 | [D] F#4:4 F#4:4 G4:4 A4:4 | [A] A4:4 G4:4 F#4:4 E4:4 | [Bm] D4:4 D4:4 E4:4 F#4:4 | [A] E4:4. D4:8 [D] D4:2 |
      [A] E4:4 E4:4 F#4:4 D4:4 | [A] E4:4 F#4:8 G4:8 F#4:4 [D] D4:4 | [A] E4:4 F#4:8 G4:8 F#4:4 E4:4 | [Bm] D4:4 E4:4 [A] A3:2 | [D] F#4:4 F#4:4 G4:4 A4:4 | [G] B4:4 G4:4 [D] F#4:4 E4:4 | [Bm] D4:4 D4:4 [G] E4:4 F#4:4 | [A] E4:4. D4:8 [D] D4:2`],
  })
const scarborough = () =>
  tinyScore({
    title: 'Scarborough Fair', fifths: 0, minor: true, tempo: 120, meter: { beats: 3, unit: 4 }, instruments: ['Flute'],
    voices: [`[Am] A4:2 A4:4 | E5:4 E5:4 E5:4 | [G] B4:4. C5:8 B4:4 | [Am] A4:2.~ | A4:2 r:4 | [C] E5:4 r:4 G5:4 | [Am] A5:2 G5:4 | [C] E5:4 F#5:4 D5:4 | [Am] E5:2.~ | E5:2 r:4 | [Am] A5:4 A5:4 A5:4 | [C] G5:2 E5:4 | [C] E5:4 D5:4 C5:4 | [G] B4:4 G4:2~ | G4:2 r:4 | [Am] A4:2 E5:4 | [G] D5:2. | [G] C5:4 B4:4 G4:4 | [Am] A4:2.~ | A4:2.`],
  })
const pop = () =>
  tinyScore({
    title: 'Pop', fifths: 0, tempo: 96, instruments: ['Voice'],
    voices: [`[C] E4:8 G4:8 G4:4 A4:8 G4:8 E4:4 | [G] D4:4. E4:8 D4:4 B3:4 | [Am] C4:8 E4:8 A4:4 G4:8 E4:4 D4:8 | [F] C4:2 r:8 C4:8 D4:8 E4:8 | [C] G4:4 G4:8 E4:8 C5:4 B4:8 A4:8 | [G] B4:4. A4:8 G4:2 | [F] A4:8 A4:8 A4:8 C5:8 B4:8 A4:8 G4:8 F4:8 | [G] G4:2. r:4 |
      [Am] A4:4 C5:4 E5:4 D5:8 C5:8 | [F] C5:4. A4:8 F4:4 A4:4 | [C] G4:4 E4:8 G4:8 C5:2 | [G] B4:8 C5:8 D5:4 B4:4 G4:4 | [Am] E5:4 D5:8 C5:8 A4:4 C5:4 | [F] A4:8 G4:8 F4:8 A4:8 C5:4 A4:4 | [G] G4:4 A4:4 B4:4 D5:4 | [C] C5:1`],
  })

export function arrange(s: Score, level: 'solo' | 'duo' | 'band', melodyProgram?: number): Score {
  s.settings.chordPlayback = level === 'solo' ? 'off' : 'strum'
  s.parts[0].volume = 0.95
  if (melodyProgram !== undefined) s.parts[0].program = melodyProgram
  if (level !== 'band') return s
  const n = s.measures.length
  const bass = newPart(instrument('Bass Guitar'), n)
  const drums = newPart(instrument('Drum Kit'), n)
  const pad = newPart(instrument('String Section'), n)
  bass.volume = 0.8
  drums.volume = 0.6
  pad.volume = 0.45
  s.parts.push(bass, drums, pad)
  let cur = s.parts[0].measures.flatMap((m) => m.chords)[0]
  const q = { base: 4 as const, dots: 0 }
  for (let m = 0; m < n; m++) {
    const beats = measureLen(s, m) / PPQ
    for (let b = 0; b < beats; b++) {
      cur = s.parts[0].measures[m].chords.filter((c) => c.tick <= b * PPQ).at(-1) ?? cur
      const pcs = chordPcs(cur)
      const root = 28 + ((pcs[0] - 28 + 120) % 12)
      writeAt(s, { part: 1, staff: 0, voice: 0 }, m, b * PPQ, q, { notes: [note(spellMidi((b % 2 ? root + 7 : root) + 12, 0))] })
      writeAt(s, { part: 3, staff: 0, voice: 0 }, m, b * PPQ, q, { notes: pcs.slice(0, 3).map((p) => note(spellMidi(48 + p, 0))) })
      writeAt(s, { part: 2, staff: 0, voice: 0 }, m, b * PPQ, { base: 8, dots: 0 }, { notes: [note({ step: 'G', octave: 5, alter: 0 }), note(b % 2 ? { step: 'C', octave: 5, alter: 0 } : { step: 'F', octave: 4, alter: 0 })] })
      writeAt(s, { part: 2, staff: 0, voice: 0 }, m, b * PPQ + PPQ / 2, { base: 8, dots: 0 }, { notes: [note({ step: 'G', octave: 5, alter: 0 })] })
    }
  }
  return s
}
export const SONGS: Record<string, () => Score> = {
  'grace-solo': () => arrange(amazingGrace(), 'solo', 73),
  'joy-duo': () => arrange(joy(), 'duo'),
  'scarborough-duo': () => arrange(scarborough(), 'duo'),
  'pop-duo': () => arrange(pop(), 'duo', 52),
  'saints-band': () => arrange(saints(), 'band', 66),
  'pop-band': () => arrange(pop(), 'band', 52),
  'joy-band': () => arrange(joy(), 'band', 40),
  'grace-band': () => arrange(amazingGrace(), 'band', 64),
  'grace-voice': () => arrange(amazingGrace(), 'duo'),
}
export const bpmOf = (s: Score) => tempoAt(s, 0)
