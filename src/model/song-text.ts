/** The text of a song as it is read and changed, in the field and on the notes. How it belongs to the melody, see song-row.ts. */
import { alreadySplit, breaths, cleanWords, FIT, fitWords, split, wordsAt, type PartOf } from './lyrics'
import { rollOut, type Stretch } from './passes'
import { hidden } from './song-print'
import { emptyRepeats, goesOn, joinUp, notesIn, parse, read, render, said, save, shown, type Cell, type Row } from './song-row'
import { languageOf, type Lang } from './syllables'
import type { Loc, Score, Syllable } from './types'

export interface SongText {
  text: string
  /** Where the text is red: words without a note, and repeats without words */
  red: [number, number][]
  /** Words that have no note */
  lost: string
  /** How many notes behind the last words are a repeat that has none yet */
  open: number
  /** There are words, but none is under a note */
  waiting: boolean
}
export function openText(s: Score, l: Loc): SongText {
  const { row, list } = read(s, l)
  const { cells, lost } = row
  const { text, at } = render(row)
  const span = (a: number, b: number): [number, number] => [at[a][0], at[b - 1][1]]
  const red = emptyRepeats(list, cells.slice(0, lost)).map(([a, b]) => span(a, b))
  if (lost && lost < cells.length) red.push(span(lost, cells.length))
  let n = 0
  const next = list.find((p) => (n += p.notes.length) - p.notes.length >= lost)
  return {
    text,
    red,
    lost: lost ? render({ cells: cells.slice(lost).filter(said), breaks: new Map(), lost: -1 }).text.replaceAll('-', '') : '',
    open: lost && next?.line && !next.round ? next.notes.length : 0,
    waiting: !lost && cells.some(said),
  }
}

/* ---- to the notes ---- */

export interface Way {
  /** How new words are split; nothing means by the language of the text */
  lang?: Lang
  /** The language if the text does not tell */
  other: Lang
  /** The text was pasted: words that come without signs are new */
  pasted?: boolean
  /** All words are fitted to the melody again; how they are split stays */
  anew?: boolean
}
export const langOf = (text: string, way: Way): Lang => way.lang ?? languageOf(text.replace(/[-‐‑_]/g, '')) ?? way.other

/** Parts of a song without words */
const PLAYED = /^\W*(intro|outro|instrumental|interlude|solo|vorspiel|zwischenspiel|nachspiel)/i
/** Finds the notes for the words among these cells by the melody. For each cell that comes out: the one that went in, or -1 for a sign. */
function byMelody(s: Score, row: Row, from: number, to: number, list: Stretch[], first: number, lang: Lang, room = Infinity, w = FIT): { cell: Cell; was: number }[] {
  const words = row.cells.flatMap((x, i) => (i >= from && i < to && said(x) ? [i] : []))
  const parts: PartOf[] = []
  let at = 0
  list.forEach((p, k) => {
    // words begin with the melody, also when it starts again, but need not go on to its end then
    const cost = PLAYED.test(s.measures[p.start].section ?? '') ? 0 : p.round !== list[k - 1]?.round ? 40 : p.round ? 4 : p.line ? 6 : 10
    if (at + p.notes.length > first && at < first + room) parts.push({ at: Math.max(0, at - first), cost, end: p.round ? 0 : cost / 4 })
    at += p.notes.length
  })
  const lines: Syllable[][] = [[]]
  const stanzas = new Set<number>()
  words.forEach((i, k) => {
    // a new line is a hint for where a phrase ends, and an empty one for the end of a part, but not within a word
    const gap = k && !goesOn(row.cells[words[k - 1]]!) ? [...row.breaks].filter(([j]) => j > words[k - 1] && j <= i).map(([, x]) => x).join('') : ''
    if (gap.includes('\n')) lines.push([])
    if (/\n[^]*\n/.test(gap)) stanzas.add(k - 1)
    lines[lines.length - 1].push(row.cells[i]!)
  })
  const text = breaths(lines, stanzas)
  const where = fitWords(notesIn(list).slice(first, first + room).map((x) => x.n), text, parts, lang, w)
  const by = wordsAt(text, where)
  const out = Array.from({ length: Math.max(-1, ...where) + 1 }, (_, j) => ({ cell: by.get(j) ?? null, was: words[where.indexOf(j)] ?? -1 }))
  where.forEach((x, k) => x < 0 && out.push({ cell: row.cells[words[k]], was: words[k] }))
  return out
}
/** Puts signs into a stretch of the row */
export function fitted(s: Score, row: Row, from: number, to: number, list: Stretch[], first: number, lang: Lang, room?: number, w = FIT): Row {
  const now = byMelody(s, row, from, to, list, first, lang, room, w)
  while (room && now.length < room) now.push({ cell: null, was: -1 })
  const all = [...row.cells.slice(0, from).map((cell, was) => ({ cell, was })), ...now, ...row.cells.slice(to).map((cell, i) => ({ cell, was: to + i }))]
  const breaks = new Map<number, string>()
  for (const [i, gap] of row.breaks) {
    const at = all.findIndex((x) => x.was >= i)
    breaks.set(at < 0 ? all.length : at, at === 0 ? gap.trimStart() : gap)
  }
  const cells = all.map((x) => x.cell)
  // a repeat without words stands by itself
  for (const [a, b] of emptyRepeats(list, cells)) for (const i of [a, b]) if (!breaks.get(i)?.includes('\n\n')) breaks.set(i, `\n\n${breaks.get(i)?.trim() ?? ''}`)
  return { cells, breaks, lost: all.length }
}
const letters = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
/** Puts a changed text under the notes: what was there by counting, and what is new by the melody. */
export function writeText(s: Score, l: Loc, text: string, way: Way): void {
  if (way.pasted) text = cleanWords(text)
  const { row: old, list: before } = read(s, l)
  const was = render(old).text
  const signs = text.includes('_') || alreadySplit(text)
  const fresh = !old.lost || (!!way.pasted && !signs)
  const [had, have] = [split(was), split(text)]
  const known = new Set(had)
  // a word whose hyphens were taken out is one syllable
  const gone = new Set(had.filter((x) => !have.includes(x)).map(letters))
  const lang = langOf(text, way)
  const whole = (w: string) => (fresh ? signs : /[-‐‑_]/.test(w) || known.has(w) || gone.has(letters(w)))
  const row = parse(text, (w) => (whole(w) ? undefined : lang))
  save(s, l, placed(s, l, old, row, before, lang, way, fresh && !signs))
}
function placed(s: Score, l: Loc, old: Row, row: Row, before: Stretch[], lang: Lang, way: Way, fresh: boolean): Row {
  const once = notesIn(rollOut(s, l, 0, 0)).length
  const all = (x: Row, w = FIT) => {
    const n = x.cells.filter(said).length
    return fitted(s, x, 0, x.cells.length, rollOut(s, l, n > once * 0.7 ? n * 1.5 + once : 0, 0), 0, lang, undefined, w)
  }
  if (fresh || way.anew) return all(row)
  const [a, b] = [old.cells.map(shown), row.cells.map(shown)]
  let [head, tail] = [0, 0]
  while (head < a.length && head < b.length && a[head] === b[head]) head++
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++
  const [added, removed] = [row.cells.slice(head, b.length - tail), old.cells.slice(head, a.length - tail)]
  const n = added.filter(said).length
  if (!n || added.some((x) => !said(x))) return row
  // words that are typed into a repeat without words take the place of its signs
  const [from, to] = emptyRepeats(before, old.cells.slice(0, old.lost)).find(([x, y]) => x <= a.length - tail && y >= head) ?? []
  if (from !== undefined) return fitted(s, row, Math.min(head, from), Math.max(b.length - tail, b.length - (a.length - to!)), before, from, lang, to! - from)
  const more = n > removed.filter(said).length
  if (!row.cells.slice(b.length - tail).some(said) && more) {
    // until the melody is full, and as long as nobody has moved the words, all of them can find a better place; what is split by hand stays so
    const whole = { ...FIT, joinInner: -Infinity }
    if (head >= old.lost && all({ ...old, cells: old.cells.slice(0, old.lost) }, whole).cells.map(shown).join() === a.slice(0, old.lost).join()) {
      const now = all(row, whole)
      if (now.cells.length <= once) return now
    }
    const last = row.cells.slice(0, head).findLastIndex(said)
    return fitted(s, row, Math.max(0, last), row.cells.length, rollOut(s, l, row.cells.length * 1.5, 0), Math.max(0, last), lang)
  }
  if (way.pasted && more) return fitted(s, row, head, b.length - tail, rollOut(s, l, row.cells.length * 1.5, 0), head, lang)
  return row
}
/** Lets all words find their places again. */
export const refit = (s: Score, l: Loc, way: Way): void => writeText(s, l, openText(s, l).text.replace(/(?<=[-‐‑])_[-‐‑]|_ ?/g, ''), { ...way, anew: true })

/* ---- on the notes ---- */

/** Where a note is in the row when it is sung with a line of words */
function placeOf(s: Score, l: Loc, ev: string, line: number) {
  const notes = notesIn(rollOut(s, l, 0, line + 1))
  return { notes, at: notes.findIndex((x) => x.n.ev.id === ev && x.line === line) }
}
export function wordAt(s: Score, l: Loc, ev: string, line: number): Syllable | undefined {
  return read(s, l).row.cells[placeOf(s, l, ev, line).at] ?? undefined
}
/** Changes the row at a note. Returns false if the note is not sung with this line of words. */
function change(s: Score, l: Loc, ev: string, line: number, fn: (cells: Cell[], at: number) => boolean): boolean {
  const { at } = placeOf(s, l, ev, line)
  if (at < 0) return false
  const { row } = read(s, l)
  const cells = [...row.cells]
  while (cells.length <= at) cells.push(null)
  const size = cells.length
  if (!fn(cells, at)) return false
  joinUp(cells)
  const by = cells.length - size
  // decoration in front of the word stays there
  const breaks = new Map([...row.breaks].map(([i, gap]) => [i > at ? (i >= row.cells.length ? cells.length : i + by) : i, gap]))
  save(s, l, { cells, breaks, lost: cells.length })
  return true
}
/** Moves all words from a note on by one note. Earlier is possible only where a note before them is free. */
export const shiftWords = (s: Score, l: Loc, ev: string, line: number, dir: 1 | -1): boolean =>
  change(s, l, ev, line, (row, at) => {
    if (dir > 0) return said(row[at]) && !!row.splice(at, 0, null)
    const free = said(row[at]) ? at - 1 : at
    return free >= 0 && !said(row[free]) && row.slice(free).some(said) && !!row.splice(free, 1)
  })
/** Puts others in the place of some cells; a word that loses its end ends before */
function replace(row: Cell[], at: number, n: number, cells: Cell[]): boolean {
  const last = row.splice(at, n, ...cells).findLast(said)
  const before = row.slice(0, at).findLastIndex(said)
  if (last && !goesOn(last) && !cells.some(said) && before >= 0) row[before] = { ...row[before]!, syl: 'single' }
  return true
}
/** Takes a word off its note, and all later ones move up. */
export const dropAt = (s: Score, l: Loc, ev: string, line: number): boolean => change(s, l, ev, line, (row, at) => replace(row, at, 1, []))
/** Puts syllables and signs on the notes from one on. With `insert`, all words from there on move along. */
export function putAt(s: Score, l: Loc, ev: string, line: number, cells: Cell[], insert: boolean): void {
  const { notes, at } = placeOf(s, l, ev, line)
  // what is printed once is changed each time that it is sung
  const twice = hidden(s, l)
  const twins = insert ? [] : cells.flatMap((cell, k) => {
    const x = notes[at + k]
    return (x?.n.ev.lyrics ?? []).flatMap((_, v) => (v > x.line && twice.has(`${x.n.ev.id}.${v}`) ? [{ ev: x.n.ev.id, line: v, cell }] : []))
  })
  change(s, l, ev, line, (row, i) => replace(row, i, insert && said(row[i]) ? 0 : cells.length, cells))
  for (const x of twins) change(s, l, x.ev, x.line, (row, i) => ((row[i] = x.cell), true))
}
