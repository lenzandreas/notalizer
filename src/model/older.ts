/** Songs of earlier versions, which had all verses on the notes and all the words a second time as a text. */
import { rollOut, versesOf } from './passes'
import { led, parse, read, save, shown, plain } from './song-row'
import { addAfter, setVerses } from './song-text'
import type { Score } from './types'
import { lastVerse, voiceWithWords, withNumber } from './verses'

export interface Older extends Score {
  /** The notes had their words for each time they are sung */
  sung?: true
  words?: string
  /** Text after the music, in files */
  verses?: string[]
}
/** Stood in the text before the first word without a note */
const LOST = '\u2063'

/** The song in today's form; one that has it already is left alone. */
export function renewed(old: Older): Score {
  const { sung, words, verses, ...rest } = old
  if (!sung && words === undefined && !verses) return old
  const s: Score = { ...structuredClone(rest), settings: { ...rest.settings, verses: undefined } }
  const l = voiceWithWords(s)
  const [text = '', lost = ''] = (words ?? '').split(LOST)
  if (!l) {
    addAfter(s, [text, ...(verses ?? [])].filter(Boolean).join('\n\n'))
    return s
  }
  const typed = parse(text)
  const count = versesOf(s, l)
  const { cells, end } = read(s, l, count)
  // headings and new lines were only in the text
  const other = cells.findIndex((x, i) => i >= typed.length || shown(x) !== shown(typed[i]))
  const row = cells.slice(0, end).map((x, i) => (other < 0 || i < other ? led(x, typed[i]?.before) : x))
  s.settings.verses = count
  save(s, l, row, count)
  if (sung) {
    // up to three verses stood under the notes
    const times = Math.max(...rollOut(s, l, 1).map((p) => p.line + 1))
    setVerses(s, l, Math.min(count, Math.max(1, Math.floor((old.settings.verses ?? 3) / times))))
  }
  const first = lastVerse(s, l) + 1
  addAfter(s, (verses ?? []).map((v, i) => withNumber(v, first + i)).join('\n\n'), true)
  addAfter(s, plain(parse(lost)), true)
  return s
}
