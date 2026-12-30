/** The text of a song as it is read and changed, in the field and on the notes. How it belongs to the melody, see song-row.ts. */
import { alreadySplit, breaths, cleanWords, fitWords, split, wordsAt, type PartOf } from './lyrics'
import { rollOut, type Stretch } from './passes'
import { hidden } from './song-print'
import { goesOn, joinUp, newStanza, notesIn, parse, read, render, said, save, shown, type Cell, type Row } from './song-row'
import { iterVoice } from './score'
import { languageOf, type Lang } from './syllables'
import type { Loc, Score, Syllable } from './types'
import { sungLine } from './verses'

/**
 * A part of the melody and a line do not begin together: the word there, and how many syllables are too many, or missing if less
 * than 0. Or the text has the heading of another part than the melody, or a repeat has another word than the first time.
 */
export type Misfit = { word: string; by: number } | { says: string; plays: string } | { word: string; first: string }
export interface SongText {
  text: string
  /** Where the text is red: words without a note, lines that do not begin with their part of the melody, and repeats if they should have the same words */
  red: [number, number][]
  /** Words that have no note */
  lost: string
  /** What does not suit at the first red place, if there are words */
  off?: Misfit
  /** How many notes of the last part have no words behind the last one */
  ending: number
  /** How many notes behind the last words are a repeat that has none yet */
  open: number
  /** There are words, but none is under a note */
  waiting: boolean
}
/**
 * Where a part of the melody begins, but no line of the text: the cells between that place and the next beginning of a line. The
 * words stay as they are; whoever wrote them sees where a syllable is missing or too many.
 */
function misfits(s: Score, list: Stretch[], { cells, breaks, lost }: Row): { from: number; to: number; by: number }[] {
  const has = (is: (gap: string) => boolean) => {
    const inside = [...breaks].flatMap(([i, x]) => (i > 0 && i < lost && is(x) ? [i] : []))
    return [0, ...inside, ...(lost === cells.length ? [lost] : [])]
  }
  const [lines, stanzas] = [has((x) => x.includes('\n')), has(newStanza)]
  // a text in one line says nothing about its parts
  if (lines.length < 3 && !(lines.length === 2 && lines[1] < lost)) return []
  return list.flatMap((p, k) => {
    const { from } = p
    const first = list.find((q) => q.start === p.start)!
    if (!from || from >= lost || !cells.slice(from, p.to).some(said)) return []
    // so far, it is the same line that began too early or too late, and not another one
    const near = Math.max(1, Math.min(p.notes.length, list[k - 1].notes.length) >> 1)
    const nearest = (among: number[]) => among.filter((x) => Math.abs(x - from) <= near).sort((x, y) => Math.abs(x - from) - Math.abs(y - from))[0]
    // what has a name begins with a stanza, and what did so the first time does so again
    const to = (s.measures[p.start].section || (first !== p && stanzas.includes(first.from)) ? nearest(stanzas) : undefined) ?? nearest(lines)
    if (to === undefined) return []
    const [a, b] = [Math.min(from, to), Math.max(from, to)]
    return cells.slice(a, b).some(said) ? [{ from: a, to: b, by: to - from }] : []
  })
}
/** Whether the melody repeats here within a time through the song; when the song starts again, it is another verse */
const repeats = (list: Stretch[], p: Stretch) => list.find((q) => q.start === p.start && q.round === p.round) !== p
const letters = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
/** Where repeats do not have the words of the first time */
function otherWords(list: Stretch[], { cells, lost }: Row): { from: number; to: number; word: string; first: string }[] {
  const out: { from: number; to: number; word: string; first: string }[] = []
  const heard = new Map<string, Cell>()
  const keys = list.flatMap((p) => p.notes.map((n) => `${n.ev.id} ${p.start} ${p.round}`))
  keys.slice(0, lost).forEach((key, i) => {
    if (!heard.has(key)) return void heard.set(key, cells[i])
    const [word, first] = [cells[i], heard.get(key)!].map(shown)
    if (letters(word) === letters(first)) return
    if (out.at(-1)?.to === i) out.at(-1)!.to++
    else out.push({ from: i, to: i + 1, word, first })
  })
  return out
}
const nameOf = (heading: string) => heading.toLowerCase().replace(/[^\p{L}]/gu, '')
/** Headings in front of the words for a part of the melody that has the name of another one */
function otherParts(s: Score, list: Stretch[], { cells, breaks, lost }: Row): { cell: number; line: string; says: string; plays: string }[] {
  const names = new Set(s.measures.map((m) => nameOf(m.section ?? '')))
  return list.flatMap((p) => {
    const cell = p.from
    // any words can be another line of a repeat
    if (!s.settings.sameWords && repeats(list, p)) return []
    const plays = s.measures[p.start].section
    const line = breaks.get(cell)?.split('\n').findLast((x) => nameOf(x))?.trim()
    if (!plays || !line || cell >= lost || !cells.slice(cell, p.to).some(said)) return []
    const says = nameOf(line)
    return names.has(says) && says !== nameOf(plays) ? [{ cell, line, says: line.replace(/^\W+|\W+$/g, ''), plays }] : []
  })
}
export function openText(s: Score, l: Loc): SongText {
  const { row, list } = read(s, l)
  const { cells, lost } = row
  const { text, at } = render(row)
  const span = (a: number, b: number): [number, number] => [at[a][0], at[b - 1][1]]
  const marks: { at: [number, number]; off?: Misfit }[] = [
    ...misfits(s, list, row).map((x) => ({ at: span(x.from, x.to), off: { word: shown(cells.slice(x.from).find(said)!), by: x.by } })),
    ...otherParts(s, list, row).map(({ cell, line, ...off }) => {
      const from = at[cell][0] - row.breaks.get(cell)!.length + row.breaks.get(cell)!.lastIndexOf(line)
      return { at: [from, from + line.length] as [number, number], off }
    }),
    ...(s.settings.sameWords ? otherWords(list, row) : []).map(({ from, to, ...off }) => ({ at: span(from, to), off })),
  ].sort((x, y) => x.at[0] - y.at[0])
  const red: [number, number][] = []
  for (const { at: [a, b] } of marks) {
    const from = Math.max(a, red.at(-1)?.[1] ?? 0)
    if (from < b) red.push([from, b])
  }
  if (lost && lost < cells.length) red.push(span(lost, cells.length))
  const next = list.find((p) => p.from >= lost)
  const endsAt = lost ? (next?.from ?? list.at(-1)!.to) : 0
  return {
    text,
    red,
    lost: lost ? render({ cells: cells.slice(lost).filter(said), breaks: new Map(), lost: -1 }).text.replaceAll('-', '') : '',
    ...(marks[0]?.off && { off: marks[0].off }),
    ending: endsAt > lost ? endsAt - lost : 0,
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
function byMelody(s: Score, row: Row, first: number, list: Stretch[], lang: Lang): { cell: Cell; was: number }[] {
  const words = row.cells.flatMap((x, i) => (i >= first && said(x) ? [i] : []))
  const parts: PartOf[] = []
  list.forEach((p, k) => {
    // words begin with the melody, also when it starts again, but need not go on to its end then
    const cost = PLAYED.test(s.measures[p.start].section ?? '') ? 0 : p.round !== list[k - 1]?.round ? 40 : p.round ? 4 : p.line ? 6 : 10
    if (p.to > first) parts.push({ at: Math.max(0, p.from - first), cost, end: p.round ? 0 : cost / 4 })
  })
  const lines: Syllable[][] = [[]]
  const stanzas = new Set<number>()
  words.forEach((i, k) => {
    // a new line is a hint for where a phrase ends, and an empty one for the end of a part, but not within a word
    const gap = k && !goesOn(row.cells[words[k - 1]]!) ? [...row.breaks].filter(([j]) => j > words[k - 1] && j <= i).map(([, x]) => x).join('') : ''
    if (gap.includes('\n')) lines.push([])
    if (newStanza(gap)) stanzas.add(k - 1)
    lines[lines.length - 1].push(row.cells[i]!)
  })
  const text = breaths(lines, stanzas)
  const where = fitWords(notesIn(list).slice(first).map((x) => x.n), text, parts, lang)
  const by = wordsAt(text, where)
  const out = Array.from({ length: Math.max(-1, ...where) + 1 }, (_, j) => ({ cell: by.get(j) ?? null, was: words[where.indexOf(j)] ?? -1 }))
  where.forEach((x, k) => x < 0 && out.push({ cell: row.cells[words[k]], was: words[k] }))
  return out
}
/** Repeats that have no words although the song goes on after them, as ranges of cells */
const emptyRepeats = (list: Stretch[], cells: Cell[]): [number, number][] =>
  list.flatMap((p) => (p.line && p.to < cells.length && !cells.slice(p.from, p.to).some(said) ? [[p.from, p.to]] : []))
/** Puts signs between the words from a cell on, by the melody. Only for words of other programs, and when someone asks for it. */
export function fitted(s: Score, row: Row, first: number, list: Stretch[], lang: Lang): Row {
  const all = [...row.cells.slice(0, first).map((cell, was) => ({ cell, was })), ...byMelody(s, row, first, list, lang)]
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
/**
 * Puts a changed text under the notes by counting: one syllable or sign for each note. New words are split into syllables, but no
 * sign is put in: where the text does not suit the repeats, `openText` marks it.
 */
export function writeText(s: Score, l: Loc, text: string, way: Way): void {
  if (way.pasted) text = cleanWords(text)
  const { row: old, list } = read(s, l)
  const signs = text.includes('_') || alreadySplit(text)
  const [had, have] = [split(render(old).text), split(text)]
  const known = new Set(had)
  // a word whose hyphens were taken out is one syllable
  const gone = new Set(way.pasted ? [] : had.filter((x) => !have.includes(x)).map(letters))
  const lang = langOf(text, way)
  const whole = (w: string) => (old.lost ? /[-‐‑_]/.test(w) || known.has(w) || gone.has(letters(w)) : signs)
  const row = parse(text, (w) => (whole(w) ? undefined : lang))
  if (way.anew) {
    const n = row.cells.filter(said).length
    const once = notesIn(rollOut(s, l, 0, 0)).length
    return save(s, l, fitted(s, row, 0, rollOut(s, l, n > once * 0.7 ? n * 1.5 + once : 0, 0), lang))
  }
  save(s, l, overSigns(old, row, list))
}
/** Words that are written into a repeat without words take the place of its signs, so that what follows stays on its notes. */
function overSigns(old: Row, row: Row, list: Stretch[]): Row {
  const [a, b] = [old.cells.map(shown), row.cells.map(shown)]
  let [head, tail] = [0, 0]
  while (head < a.length && head < b.length && a[head] === b[head]) head++
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++
  const end = b.length - tail
  if (head + tail < a.length || !row.cells.slice(head, end).every(said)) return row
  const [, to] = emptyRepeats(list, old.cells.slice(0, old.lost)).find(([x, y]) => x <= head && head < y) ?? []
  const n = Math.min(end - head, (to ?? head) - head)
  if (!n) return row
  const cells = [...row.cells]
  cells.splice(end, n)
  const breaks = new Map<number, string>()
  for (const [i, gap] of row.breaks) {
    const at = i <= end ? i : Math.max(end, i - n)
    if (gap.length > (breaks.get(at)?.length ?? 0)) breaks.set(at, gap)
  }
  return { cells, breaks, lost: cells.length }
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
/** Gives a tied note a place in the row: it has one as soon as it has a word. All other words keep their notes. */
function makeRoom(s: Score, l: Loc, id: string, line: number): boolean {
  const ev = [...iterVoice(s, l)].find((x) => x.ev.id === id && x.ev.notes.length)?.ev
  if (!ev) return false
  const { row } = read(s, l)
  const word: Syllable = { text: 'x', syl: 'single' }
  ev.lyrics = [word]
  const notes = notesIn(rollOut(s, l, 2 * row.cells.length, line + 1))
  const own = notes.flatMap(({ n, line }, i) => (n.ev.id === id ? [{ i, line }] : []))
  const at = (own.find((x) => x.line === line) ?? own[0]).i
  // where the cells of before are now
  const place = notes.flatMap(({ n }, i) => (n.ev.id === id ? [] : [i]))
  const to = (i: number) => place[i] ?? notes.length + i - place.length
  const cells: Cell[] = Array(Math.max(at + 1, to(row.cells.length))).fill(null)
  row.cells.forEach((x, i) => (cells[to(i)] = x))
  cells[at] = word
  save(s, l, { cells, breaks: new Map([...row.breaks].map(([i, gap]) => [to(i), gap])), lost: cells.length })
  return true
}
/** Puts syllables and signs on the notes from one on. With `insert`, all words from there on move along. False if there is no such note. */
export function putAt(s: Score, l: Loc, ev: string, line: number, cells: Cell[], insert: boolean): boolean {
  let { notes, at } = placeOf(s, l, ev, line)
  const tied = at < 0 && said(cells[0]) && makeRoom(s, l, ev, line)
  if (tied) ({ notes, at } = placeOf(s, l, ev, (line = sungLine(s, l, ev, line))))
  // what is printed once is changed each time that it is sung
  const twice = hidden(s, l)
  const twins = insert ? [] : cells.flatMap((cell, k) => {
    const x = notes[at + k]
    return (x?.n.ev.lyrics ?? []).flatMap((_, v) => (twice.get(`${x.n.ev.id}.${v}`) === x.line ? [{ ev: x.n.ev.id, line: v, cell }] : []))
  })
  const ok = change(s, l, ev, line, (row, i) => replace(row, i, insert && said(row[i]) ? (tied ? 1 : 0) : cells.length, cells))
  for (const x of twins) change(s, l, x.ev, x.line, (row, i) => ((row[i] = x.cell), true))
  return ok
}
