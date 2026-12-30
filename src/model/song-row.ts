/**
 * The words under the notes as one row, and back. The melody is rolled out with all its repeats and endings, once for each verse,
 * and the first syllable or sign _ belongs to the first note, and so on. Nothing else decides where a word goes.
 *
 * The notes hold all there is to know, as in any printed score: a repeat has a line of its own only if its words are others than
 * the first time. New lines and headings stand on the notes too, in front of their word.
 */
import { goesOn, isDecoration, said, split, toSyllables, type Cell } from './lyrics'
import { rollOut, versesOf, type Stretch } from './passes'
import type { Lang } from './syllables'
import type { Ev, Loc, Score } from './types'

const NONE = { text: '', syl: 'single' } as const
/** A cell with something else in front of it */
export function led(x: Cell, before: string | undefined): Cell {
  if (!x?.text && !before) return null
  const { text, syl } = x ?? NONE
  return { text, syl, ...(before && { before }) }
}
export const shown = (x: Cell | undefined) => (said(x) ? x.text.trim().replace(/[-‐‑_]/g, '').replace(/\s+(?=\S*[\p{L}\p{N}])/gu, '‿') : '_')
/** An empty line, or a heading between two lines */
export const newStanza = (before = ''): boolean => /\n[^]*\n/.test(before)

/* ---- text ---- */

/** A word goes on or ends as the syllables before say */
export function joinUp(row: Cell[]): void {
  let open = false
  row.forEach((x, i) => {
    if (!said(x)) return
    const goes = goesOn(x)
    row[i] = { ...x, syl: goes ? (open ? 'middle' : 'begin') : open ? 'end' : 'single' }
    open = goes
  })
}
/** `lang` tells how a word is split; without a language only at its hyphens. What stands behind the last word is in front of an empty cell. */
export function parse(text: string, lang: (word: string) => Lang | undefined = () => undefined): Cell[] {
  const cells: Cell[] = []
  let before = ''
  text.split('\n').forEach((line, i) => {
    if (i) before += '\n'
    const [lead] = /^\s*(\(?\d{1,2}\s*[.):]\s*(?=\S))?/.exec(line)!
    const rest = line.slice(lead.length)
    const words = split(rest)
    const now = isDecoration(line) ? [] : toSyllables(rest, (k) => lang(words[k]))
    if (!now.length) return void (before += line)
    cells.push(led(now[0], before + lead), ...now.slice(1))
    before = ''
  })
  if (before) cells.push(led(null, before))
  joinUp(cells)
  return cells
}
/** The text, and where each cell stands in it. Hyphens stand only between the syllables of a word. */
export function render(cells: Cell[]): { text: string; at: [number, number][] } {
  let text = ''
  let open = false
  const at = cells.map((x, i): [number, number] => {
    text += (open ? '-' : i && !x?.before ? ' ' : '') + (x?.before ?? '')
    const from = text.length
    // what waits for its first word
    if (i < cells.length - 1 || !x?.before || said(x)) text += shown(x)
    if (said(x)) open = goesOn(x)
    return [from, text.length]
  })
  return { text: text + (open ? '-' : ''), at }
}
/** The same as text that is only read, with whole words and without signs */
export function plain(cells: Cell[]): string {
  let open = false
  return cells
    .map((x) => {
      const gap = x?.before ?? (said(x) && !open ? ' ' : '')
      if (said(x)) open = goesOn(x)
      return gap + (said(x) ? x.text.trim() : '')
    })
    .join('')
    .trim()
}

/* ---- notes ---- */

/** A note at one of the times it is sung */
interface Sung {
  ev: Ev
  line: number
  /** Its place in the row the first time, in this verse or else in the first one */
  first?: number
  /** That was in the same verse */
  within: boolean
  /** A part of the melody begins here */
  starts: boolean
}
/** The rolled out melody. `spans` are the places in the row that have words of their own or those of the first time, as a whole. */
export function roll(s: Score, l: Loc, verses: number): { list: Stretch[]; notes: Sung[]; spans: [number, number][] } {
  const list = rollOut(s, l, verses)
  const notes: Sung[] = []
  const spans: [number, number][] = []
  const firsts = new Map<string, number>()
  for (const p of list) {
    let last: string | undefined
    for (const [k, { ev, line, pos }] of p.notes.entries()) {
      const i = notes.length
      const key = `${ev.id} ${p.start}`
      const [here, ever] = [firsts.get(`${key} ${p.round}`), firsts.get(key)]
      notes.push({ ev, line, first: here ?? ever, within: here !== undefined, starts: !k })
      if (here === undefined) firsts.set(`${key} ${p.round}`, i)
      if (ever === undefined) firsts.set(key, i)
      // each ending is by itself, and so are notes that were not there the first time, as another upbeat
      const kind = `${s.measures[pos.m].volta} ${here !== undefined} ${ever !== undefined}`
      if (kind === last) spans[spans.length - 1][1]++
      else spans.push([i, i + 1])
      last = kind
    }
  }
  return { list, notes, spans }
}
const isSame = (a: Cell, b: Cell) => (said(a) && said(b) ? a.text === b.text && goesOn(a) === goesOn(b) : !said(a) && !said(b))
/** What a repeat has if it has no words of its own. It begins on a new line, but a heading or number stands there only the first time. */
const again = (row: Cell[], { first, within, starts }: Sung): Cell => {
  const x = row[first!] ?? null
  if (!x || !starts) return x
  const { before = '' } = x
  return led(x, within ? (newStanza(before) ? '\n\n' : '\n') : first ? before || '\n' : `\n\n${before}`)
}
/** The words of each note by the line with which it is sung. Those on another line, as the only ones under a second ending, take the first free one. */
function linesOf(notes: Sung[]): Map<string, Cell[]> {
  const sung = new Map<string, { ev: Ev; lines: number[] }>()
  for (const { ev, line } of notes) sung.set(ev.id, { ev, lines: [...(sung.get(ev.id)?.lines ?? []), line] })
  return new Map(
    [...sung].map(([id, { ev, lines }]) => {
      const row = Array.from({ length: Math.max(...lines) + 1 }, (_, v) => (lines.includes(v) && ev.lyrics?.[v]) || null)
      ev.lyrics?.forEach((x, v) => {
        const free = lines.find((k) => !said(row[k]))
        if (said(x) && !lines.includes(v) && free !== undefined) row[free] = x
      })
      return [id, row]
    }),
  )
}
/** The line with which the word on a line is sung */
export function heardOn(s: Score, l: Loc, ev: string, line: number): number {
  const { notes } = roll(s, l, versesOf(s, l))
  const word = notes.find((x) => x.ev.id === ev)?.ev.lyrics?.[line]
  const at = said(word) ? linesOf(notes).get(ev)!.indexOf(word) : -1
  return at < 0 ? line : at
}
export interface Read extends ReturnType<typeof roll> {
  /** What each note is sung with */
  cells: Cell[]
  /** What the notes have of their own, and whether they have the words of the first time instead */
  own: Cell[]
  same: boolean[]
  /** The place behind the last word; a repeat after it belongs to it if its part has words up to its end */
  end: number
}
export function read(s: Score, l: Loc, verses = versesOf(s, l)): Read {
  const rolled = roll(s, l, verses)
  const { list, notes, spans } = rolled
  const lines = linesOf(notes)
  const own = notes.map((x) => lines.get(x.ev.id)![x.line])
  const cells: Cell[] = []
  const same: boolean[] = []
  let end = 0
  for (const [a, b] of spans) {
    const repeats = notes[a].first !== undefined && !own.slice(a, b).some(said)
    for (let i = a; i < b; i++) {
      const x = repeats ? again(cells, notes[i]) : own[i]
      cells.push(repeats && own[i] ? led(x, own[i]!.before) : x)
      same.push(repeats)
    }
    const last = a + (repeats ? cells : own).slice(a, b).findLastIndex(Boolean) + 1
    const verse = list.find((p) => a < p.to)!
    if (last > a && (!repeats || own.slice(a, b).some(Boolean) || (end === a && a > verse.round * (notes.length / verses)))) end = last
  }
  return { ...rolled, cells, own, same, end }
}
/** Puts the cells on the notes, one after the other. What is more than the notes can take is left out. */
export function save(s: Score, l: Loc, row: Cell[], verses: number): void {
  const { notes, spans } = roll(s, l, verses)
  const cells: Cell[] = []
  const words = new Map<string, Cell[]>(notes.map((x) => [x.ev.id, []]))
  for (const [a, b] of spans) {
    const now = notes.slice(a, b).map((_, k) => row[a + k] ?? null)
    const before = notes[a].first === undefined ? undefined : notes.slice(a, b).map((x) => again(cells, x))
    const same = before && (!now.some(said) || now.every((x, k) => isSame(x, before[k])))
    now.forEach((x, k) => {
      const other = !same || (x && x.before !== before[k]?.before)
      cells.push(same ? (x ? led(before[k], x.before) : before[k]) : x)
      if (other) words.get(notes[a + k].ev.id)![notes[a + k].line] = same ? { ...NONE, ...(x!.before && { before: x!.before }) } : x
    })
  }
  for (const { ev } of notes) {
    const lyrics = Array.from(words.get(ev.id)!, (x) => x ?? null)
    lyrics.length = lyrics.findLastIndex(Boolean) + 1
    if (JSON.stringify(lyrics) === JSON.stringify(ev.lyrics ?? [])) continue
    if (lyrics.length) ev.lyrics = lyrics
    else delete ev.lyrics
  }
  // a tied note that has lost its word is no note to sing any more
  const now = new Set(rollOut(s, l, 1).flatMap((p) => p.notes.map((x) => x.ev.id)))
  if (notes.some((x) => !now.has(x.ev.id))) save(s, l, row.filter((_, i) => !notes[i] || now.has(notes[i].ev.id)), verses)
}
