/** The score: parts → measures → staves → voices → events (`Ev`) with their notes. Plain data, all times in ticks. */

/** Ticks per quarter note. Divisible by 2^5, 3^2, 5 and 7 so common tuplets stay exact integers. */
export const PPQ = 10080

export type Step = 'C' | 'D' | 'E' | 'F' | 'G' | 'A' | 'B'
export interface Pitch {
  step: Step
  /** -2..2 semitones */
  alter: number
  octave: number
}
/** 1 = whole, 2 = half, 4 = quarter … 64 */
export type Base = 1 | 2 | 4 | 8 | 16 | 32 | 64
export interface Dur {
  base: Base
  dots: number
}
export interface Note extends Pitch {
  id: string
  /** Tied to the next note of the same pitch in this voice. */
  tie?: boolean
  /** The string to play it on in tablature when the user or a file chose one, 1 is the top line */
  string?: number
  /** How it is played on a string */
  play?: Play
  /** Spoken, not sung: an x at its place in the staff, without a pitch to be heard. Drums have their own signs. */
  spoken?: true
}
/** A hammer-on or pull-off or a slide to the next note, or a bend by so many semitones */
export type Play = 'hammer' | 'slide' | 1 | 2 | 3
export type SylType = 'single' | 'begin' | 'middle' | 'end'
export interface Syllable {
  text: string
  syl: SylType
}
export type Artic = 'stacc' | 'ten' | 'acc' | 'marc' | 'fermata'
export const DYNAMICS = ['ppp', 'pp', 'p', 'mp', 'mf', 'f', 'ff', 'fff'] as const
export type Dynamic = (typeof DYNAMICS)[number]
export interface Tuplet {
  id: string
  num: number
  den: number
}
export interface Grace {
  id: string
  notes: Note[]
  base: Base
  slash: boolean
}
/** A note, chord (several notes) or rest (no notes). */
export interface Ev {
  id: string
  dur: Dur
  notes: Note[]
  /** Whole-measure rest; its length is the measure length whatever `dur` says. */
  full?: boolean
  tuplet?: Tuplet
  lyrics?: (Syllable | null)[]
  artics?: Artic[]
  dyn?: Dynamic
  text?: string
  graces?: Grace[]
  /** Manual beaming relative to the previous event. */
  beam?: 'break' | 'join'
}
export type Voicing = {
  /** Lowest string first; -1 = muted, 0 = open. Absolute frets. */
  frets: number[]
}
export interface ChordSym {
  id: string
  tick: number
  root: { step: Step; alter: number }
  /** Quality suffix as displayed, e.g. "", "m7", "maj7", "sus4". */
  kind: string
  bass?: { step: Step; alter: number }
  voicing?: Voicing
}
export type ClefName = 'G' | 'F' | 'C' | 'T' | 'G8vb' | 'perc'
/** Slashes instead of the notes: one for each beat, or with stems in the rhythm of the notes */
export type Slash = 'beats' | 'rhythm'
/** Instruments with tablature */
export type Fretted = 'guitar' | 'bass' | 'ukulele'
export interface PartMeasure {
  /** voices[staff][voice] → events. Voice 0 is always complete; others may be empty. */
  staves: Ev[][][]
  chords: ChordSym[]
  /** Clef change at the start of this measure, per staff. */
  clefs?: (ClefName | null)[]
  /** Staves that show slashes in this bar */
  slash?: (Slash | null)[]
}
export interface Span {
  id: string
  /** Event ids */
  start: string
  end: string
  kind: 'slur' | 'cresc' | 'dim'
}
export interface Part {
  id: string
  name: string
  abbr: string
  /** General MIDI program 0..127 */
  program: number
  percussion?: boolean
  volume: number
  pan: number
  mute?: boolean
  solo?: boolean
  /** Written → sounding, e.g. Bb trumpet {dia:-1, chrom:-2}. */
  transpose: { dia: number; chrom: number }
  clefs: ClefName[]
  /** Tablature below the staff */
  tab?: Fretted
  /** The tablature is shown without the notes, with stems for the rhythm */
  tabOnly?: boolean
  /** Open strings of the tablature as MIDI pitches, from the bottom line up, when it is not the usual tuning */
  tuning?: number[]
  spans: Span[]
  measures: PartMeasure[]
}
export interface Meter {
  beats: number
  unit: number
}
export type Jump = 'segno' | 'coda' | 'toCoda' | 'fine' | 'dc' | 'ds' | 'dcFine' | 'dsFine' | 'dcCoda' | 'dsCoda'
export interface MeasureInfo {
  id: string
  meter?: Meter
  /** Key signature change: sharps > 0, flats < 0 (concert pitch). */
  key?: { fifths: number; minor?: boolean }
  tempo?: number
  /** Actual length in ticks when it differs from the meter (pickup). */
  length?: number
  repeatStart?: boolean
  /** Total number of times the section is played. */
  repeatEnd?: number
  volta?: number[]
  section?: string
  barline?: 'double' | 'final'
  break?: 'system' | 'page'
  jump?: Jump
  /** To be looked at again: the note values of a scan or PDF did not add up, or the user wants to come back */
  check?: 'rhythm' | 'later'
  /** When the bar is heard in the recording it was written down from: seconds at equal steps, from its start to its end */
  heard?: number[]
}
export interface ScoreSettings {
  /** 'none' | above each chord | only once at the top */
  diagrams: 'none' | 'inline' | 'top'
  capo: number
  tuning: 'guitar' | 'ukulele'
  staffSize: number
  /** White edge around the pages in mm */
  margin: number
  /** Size of the words in percent of the usual one, under the notes and after the music */
  lyricsSize: number
  /** Space between the lines of music in percent of the usual one */
  lineSpace: number
  measureNumbers: boolean
  chordPlayback: 'off' | 'sustain' | 'strum'
  chordProgram: number
  /** Shuffle feel, 0.5 straight … 0.67 triplet swing */
  swing: number
  paper: 'a4' | 'letter'
  /** 0 lets the program choose */
  barsPerLine: number
  /** Verses under the notes, if someone has chosen; the others are printed after the music */
  verses?: number
  /** Words of a repeat that are not those of the first time are red in the text. Otherwise they are a further line under the notes. */
  sameWords?: boolean
}
export interface Score {
  title: string
  subtitle: string
  composer: string
  lyricist: string
  copyright: string
  /** Further verses as text after the music, in files and as printed. While a song is edited they are on the notes like all words. */
  verses?: string[]
  /** Repeats of a line within a verse, which are no verses of their own, see `linesWithin`. Only as printed. */
  within?: string[]
  /** All the words as they were typed, as they are sung. The notes have the last say, see model/song-row.ts. */
  words?: string
  /** The notes have their words for each time they are sung, also if these are the same */
  sung?: true
  settings: ScoreSettings
  measures: MeasureInfo[]
  parts: Part[]
}

/** Location of an event slot. */
export interface Loc {
  part: number
  staff: number
  voice: number
}
