/** The words under the notes as they are read and changed, in the field and on the notes. How they belong to the melody, see song-row.ts. */
import { alreadySplit, breaths, cleanWords, fitWords, goesOn, said, split, wordsAt, type Cell, type PartOf } from './lyrics'
import { MAX_VERSES, versesOf, type Stretch } from './passes'
import { iterVoice } from './score'
import { joinUp, led, newStanza, parse, plain, read, render, roll, save, shown } from './song-row'
import { languageOf, type Lang } from './syllables'
import type { Loc, Score, Syllable } from './types'
import { lastVerse, stanzasOf, sungLine, versesWith, withNumber } from './verses'

/* ---- what the text says ---- */

/**
 * A part of the melody and a line do not begin together: the word there, and how many syllables are too many, or missing if less
 * than 0. Or the text has the heading of another part than the melody, or a repeat has another word than the first time.
 */
export type Misfit = { word: string; by: number } | { says: string; plays: string } | { word: string; first: string }
export interface SongText {
  cells: Cell[]
  text: string
  /** Where the text is red: lines that do not begin with their part of the melody, and other words in repeats if they should be the same */
  red: [number, number][]
  /** What does not suit at the first red place */
  off?: Misfit
  /** How many notes of the last part have no words behind the last one */
  ending: number
}
interface Mark {
  from: number
  to: number
  off: Misfit
}
/**
 * Where a part of the melody begins, but no line of the text: the cells between that place and the next beginning of a line. The
 * words stay as they are; whoever wrote them sees where a syllable is missing or too many.
 */
function misfits(s: Score, list: Stretch[], cells: Cell[]): Mark[] {
  const where = (is: (before: string) => boolean) => [0, ...cells.flatMap((x, i) => (i && x?.before && is(x.before) ? [i] : [])), cells.length]
  const [lines, stanzas] = [where((x) => x.includes('\n')), where(newStanza)]
  // a text in one line says nothing about its parts
  if (lines.length < 3) return []
  return list.flatMap((p, k): Mark[] => {
    const { from } = p
    if (!from || from >= cells.length || !cells.slice(from, p.to).some(said)) return []
    // so far, it is the same line that began too early or too late, and not another one
    const near = Math.max(1, Math.min(p.notes.length, list[k - 1].notes.length) >> 1)
    const nearest = (among: number[]) => among.filter((x) => Math.abs(x - from) <= near).sort((x, y) => Math.abs(x - from) - Math.abs(y - from))[0]
    // what has a name begins with a stanza, and what did so the first time does so again
    const first = list.find((q) => q.start === p.start)!
    const to = (s.measures[p.start].section || (first !== p && stanzas.includes(first.from)) ? nearest(stanzas) : undefined) ?? nearest(lines)
    if (to === undefined) return []
    const [a, b] = [Math.min(from, to), Math.max(from, to)]
    const word = cells.slice(a, b).find(said)
    return word ? [{ from: a, to: b, off: { word: shown(word), by: to - from } }] : []
  })
}
const letters = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
/** Where repeats within a verse do not have the words of the first time */
function otherWords(list: Stretch[], cells: Cell[]): Mark[] {
  const out: Mark[] = []
  const heard = new Map<string, Cell>()
  const keys = list.flatMap((p) => p.notes.map((n) => `${n.ev.id} ${p.start} ${p.round}`))
  keys.slice(0, cells.length).forEach((key, i) => {
    if (!heard.has(key)) return void heard.set(key, cells[i])
    const [word, first] = [cells[i], heard.get(key)].map(shown)
    if (letters(word) === letters(first)) return
    if (out.at(-1)?.to === i) out.at(-1)!.to++
    else out.push({ from: i, to: i + 1, off: { word, first } })
  })
  return out
}
const nameOf = (heading: string) => heading.toLowerCase().replace(/[^\p{L}]/gu, '')
/** Headings in front of the words for a part of the melody that has the name of another one */
function otherParts(s: Score, list: Stretch[], cells: Cell[]): { cell: number; line: string; off: Misfit }[] {
  const names = new Set(s.measures.map((m) => nameOf(m.section ?? '')))
  return list.flatMap((p) => {
    // any words can be another line of a repeat
    if (!s.settings.sameWords && list.find((q) => q.start === p.start && q.round === p.round) !== p) return []
    const plays = s.measures[p.start].section
    const line = cells[p.from]?.before?.split('\n').findLast((x) => nameOf(x))?.trim()
    if (!plays || !line || !cells.slice(p.from, p.to).some(said)) return []
    const says = nameOf(line)
    return names.has(says) && says !== nameOf(plays) ? [{ cell: p.from, line, off: { says: line.replace(/^\W+|\W+$/g, ''), plays } }] : []
  })
}
/** Compares a text with the melody. */
function check(s: Score, l: Loc, cells: Cell[]): SongText {
  const { list } = roll(s, l, versesOf(s, l))
  const { text, at } = render(cells)
  const span = ({ from, to, off }: Mark) => ({ at: [at[from][0], at[to - 1][1]] as const, off })
  const marks = [
    ...misfits(s, list, cells).map(span),
    ...otherParts(s, list, cells).map(({ cell, line, off }) => {
      const from = text.lastIndexOf(line, at[cell][0])
      return { at: [from, from + line.length] as const, off }
    }),
    ...(s.settings.sameWords ? otherWords(list, cells) : []).map(span),
  ].sort((x, y) => x.at[0] - y.at[0])
  const red: [number, number][] = []
  for (const { at: [a, b] } of marks) {
    const from = Math.max(a, red.at(-1)?.[1] ?? 0)
    if (from < b) red.push([from, b])
  }
  const words = cells.findLastIndex(said) + 1
  const last = list.find((p) => words > p.from && words <= p.to)
  return { cells, text, red, ...(marks[0] && { off: marks[0].off }), ending: last ? last.to - words : 0 }
}
/** New lines and headings for words that have none, as those of other programs: where a phrase ends, and the names of the sections */
function decorated(s: Score, list: Stretch[], cells: Cell[]): Cell[] {
  const out = [...cells]
  for (const p of list) {
    const { section } = s.measures[p.start]
    const now = cells.slice(p.from, p.to)
    if (now.some(said) && (p.from || section)) out[p.from] = led(now[0], `${p.from ? '\n\n' : ''}${section ? `[${section}]\n` : ''}`)
    let size = 0
    now.forEach((x, i) => {
      const last = now.slice(0, i).findLast(said)
      const ends = (signs: RegExp) => !!last && signs.test(last.text)
      if (said(x) && last && !goesOn(last) && ((p.notes[i].rest && size > 3) || (ends(/[.!?;:…]\W*$/) && size > 2) || (ends(/[,–—]\W*$/) && size > 4))) {
        out[p.from + i] = led(x, '\n')
        size = 0
      }
      if (said(x)) size++
    })
  }
  return out
}
/** The words under the notes as a text, with every repeat */
export function openText(s: Score, l: Loc): SongText {
  const { cells, own, list, end } = read(s, l)
  const row = cells.slice(0, end)
  return check(s, l, own.some((x) => x?.before) ? row : decorated(s, list, row))
}

/* ---- from the text to the notes ---- */

/** Puts words in front of the text after the music, or behind it. */
export function addAfter(s: Score, text: string, behind = false): void {
  const all = (behind ? [s.after, text] : [text, s.after]).filter((x) => x?.trim())
  if (all.length) s.after = all.join('\n\n')
}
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
/** Finds the notes for the words by the melody. Words of which there are too many come at the end. */
function byMelody(s: Score, list: Stretch[], words: Syllable[], lang: Lang): Cell[] {
  const parts = list.map((p, k): PartOf => {
    // words begin with the melody, also when it starts again, but need not go on to its end then
    const cost = PLAYED.test(s.measures[p.start].section ?? '') ? 0 : p.round !== list[k - 1]?.round ? 40 : p.round ? 4 : p.line ? 6 : 10
    return { at: p.from, cost, end: p.round ? 0 : cost / 4 }
  })
  const lines: Syllable[][] = [[]]
  const stanzas = new Set<number>()
  words.forEach((x, k) => {
    // a new line is a hint for where a phrase ends, and an empty one for the end of a part, but not within a word
    const before = k && !goesOn(words[k - 1]) ? (x.before ?? '') : ''
    if (before.includes('\n')) lines.push([])
    if (newStanza(before)) stanzas.add(k - 1)
    lines[lines.length - 1].push(x)
  })
  const text = breaths(lines, stanzas)
  const notes = list.flatMap((p) => p.notes)
  const where = fitWords(notes, text, parts, lang)
  const by = wordsAt(text, where)
  const over = words.filter((_, k) => where[k] < 0)
  return [...(over.length ? notes : notes.slice(0, Math.max(-1, ...where) + 1)).map((_, j) => by.get(j) ?? null), ...over]
}
/** Puts a row under the notes. What they cannot take goes in front of the text after the music. */
function place(s: Score, l: Loc, row: Cell[], verses: number): Cell[] {
  const { length } = roll(s, l, verses).notes
  let end = Math.min(length, row.length)
  if (row.slice(end).some((x) => x?.text || x?.before?.trim())) {
    // a verse of which only some words of the first line would have room begins after the music
    const line = row.slice(0, end + 1).findLastIndex((x) => x?.before?.includes('\n'))
    if (line > 0 && newStanza(row[line]!.before)) end = line
    // and a word is not parted
    const word = row.slice(0, end + 1).findLastIndex((x) => said(x) && (x.syl === 'single' || x.syl === 'begin'))
    const last = row.slice(0, end).findLast(said)
    if (word > 0 && last && goesOn(last)) end = word
    addAfter(s, plain(row.slice(end)))
  }
  const under = row.slice(0, end)
  if (under[0]?.before) under[0] = led(under[0], under[0].before.replace(/^\n+/, ''))
  s.settings.verses = verses
  save(s, l, under, verses)
  return under
}
/**
 * Puts a changed text under the notes by counting: one syllable or sign for each note. New words are split into syllables, but no
 * sign is put in: where the text does not suit the melody, it is red. `had` is the text before the change.
 * @returns the text as it is understood, and that part of it that is under the notes
 */
export function writeText(s: Score, l: Loc, text: string, way: Way, had = render(read(s, l).cells).text): { cells: Cell[]; under: Cell[] } {
  if (way.pasted) text = cleanWords(text)
  const signs = text.includes('_') || alreadySplit(text)
  const [was, now] = [split(had), split(text)]
  const known = new Set(was)
  // a word whose hyphens were taken out is one syllable
  const gone = new Set(way.pasted ? [] : was.filter((x) => !now.includes(x)).map(letters))
  const lang = langOf(text, way)
  const whole = (w: string) => (known.size && /\p{L}/u.test(had) ? /[-‐‑_]/.test(w) || known.has(w) || gone.has(letters(w)) : signs)
  const cells = parse(text, (w) => (whole(w) ? undefined : lang))
  return { cells, under: place(s, l, cells, versesOf(s, l)) }
}
/** Puts the text after the music under the notes, as far as they go. */
export function wordsUnder(s: Score, l: Loc, way: Way): void {
  const { after = '' } = s
  delete s.after
  writeText(s, l, after, { ...way, pasted: true })
}
/** Lets the words under the notes find their places again. */
export function refit(s: Score, l: Loc, way: Way): void {
  const verses = versesOf(s, l)
  const { cells } = openText(s, l)
  let before = ''
  const words = cells.flatMap((x) => {
    before = (x?.before?.length ?? 0) > before.length ? x!.before! : before
    if (!said(x)) return []
    const word = led(x, before)!
    before = ''
    return [word]
  })
  place(s, l, byMelody(s, roll(s, l, verses).list, words, langOf(plain(words), way)), verses)
}
/** Lets so many verses stand under the notes. They come from the text after the music, or go there. */
export function setVerses(s: Score, l: Loc, verses: number): void {
  const now = versesOf(s, l)
  const { notes, cells, own, same } = read(s, l, now)
  const size = notes.length / now
  // a melody that repeats can take several verses each time through
  const each = lastVerse(s, l, 1)
  if (verses < now) {
    save(s, l, own.slice(0, verses * size), verses)
    s.settings.verses = verses
    const first = lastVerse(s, l) + 1
    // a chorus that has the words of the first verse need not come again
    const words: Cell[] = []
    cells.forEach((x, i) => words.push(same[i] && (!notes[i].within || !words[notes[i].first!]) ? null : x))
    const gone = Array.from({ length: now - verses }, (_, k) => plain(words.slice((verses + k) * size, (verses + k + 1) * size)))
    const texts = gone.flatMap((x) => (each > 1 ? stanzasOf(x) : [x.replace(/\n\s*\n/g, '\n')])).filter(Boolean)
    return addAfter(s, texts.map((x, k) => withNumber(x, first + k)).join('\n\n'))
  }
  const stanzas = stanzasOf(s.after ?? '')
  const come = Array.from({ length: verses - now }, () => stanzas.splice(0, each).join('\n\n'))
  if (stanzas.length) s.after = stanzas.join('\n\n')
  else delete s.after
  const row = [...own]
  come.forEach((text, k) => {
    const lang = languageOf(text) ?? 'en'
    row.length = (now + k) * size
    if (text) row.push(...parse(`\n\n${text}`, () => lang))
  })
  place(s, l, Array.from(row, (x) => x ?? null), Math.min(MAX_VERSES, verses))
}

/* ---- on the notes ---- */

/** The word a note is sung with, also if it is that of the first time */
export function wordAt(s: Score, l: Loc, ev: string, line: number): Syllable | undefined {
  const { notes, cells } = read(s, l, versesWith(s, l, ev, line))
  const x = cells[notes.findIndex((n) => n.ev.id === ev && n.line === line)]
  return said(x) ? x : undefined
}
/**
 * Changes the words from a note on. Repeats with the same words are left out: they stand under the notes once, and change with the
 * first time. One of them that is changed itself gets a line of its own. Returns false if the note is not sung with this line.
 */
function change(s: Score, l: Loc, ev: string, line: number, fn: (row: Cell[], at: number) => boolean): boolean {
  const verses = versesWith(s, l, ev, line)
  const { notes, spans, cells, own, same } = read(s, l, verses)
  const at = notes.findIndex((n) => n.ev.id === ev && n.line === line)
  if (at < 0) return false
  const [a, b] = spans.find((x) => at < x[1])!
  for (let i = a; i < b; i++) if (same[i]) [own[i], same[i]] = [cells[i], false]
  const places = notes.flatMap((_, i) => (same[i] ? [] : [i]))
  const row = places.map((i) => own[i])
  if (!fn(row, places.indexOf(at))) return false
  joinUp(row)
  places.forEach((i, k) => (own[i] = row[k] ?? null))
  place(s, l, [...own, ...row.slice(places.length)], verses)
  return true
}
/** Puts others in the place of some cells. What stands in front of a cell stays there. */
function put(row: Cell[], at: number, n: number, cells: Cell[]): true {
  const before = row.slice(at, at + Math.max(1, Math.min(n, cells.length))).map((x) => x?.before)
  for (let k = at; k < at + before.length && k < row.length; k++) row[k] = led(row[k], undefined)
  row.splice(at, n, ...cells)
  before.forEach((x, k) => x && (row[at + k] = led(row[at + k] ?? null, x)))
  return true
}
/** Puts words in the place of others; a word that loses its end ends before. */
function replace(row: Cell[], at: number, n: number, cells: Cell[]): true {
  const last = row.slice(at, at + n).findLast(said)
  const before = row.slice(0, at).findLastIndex(said)
  if (last && !goesOn(last) && !cells.some(said) && before >= 0) row[before] = { ...row[before]!, syl: 'single' }
  return put(row, at, n, cells)
}
/** Moves all words from a note on by one note. Earlier is possible only where a note before them is free. */
export const shiftWords = (s: Score, l: Loc, ev: string, line: number, dir: 1 | -1): boolean =>
  change(s, l, ev, line, (row, at) => {
    if (dir > 0) return said(row[at]) && put(row, at, 0, [null])
    const free = said(row[at]) ? at - 1 : at
    return free >= 0 && !said(row[free]) && row.slice(free).some(said) && put(row, free, 1, [])
  })
/** Takes a word off its note, and all later ones move up. */
export const dropAt = (s: Score, l: Loc, ev: string, line: number): boolean => change(s, l, ev, line, (row, at) => replace(row, at, 1, []))
/** Puts syllables and signs on the notes from one on. With `insert`, all words from there on move along. False if there is no such note. */
export function putAt(s: Score, l: Loc, ev: string, line: number, cells: Cell[], insert: boolean): boolean {
  const write = (at: number, fresh = false) => change(s, l, ev, at, (row, i) => replace(row, i, insert && said(row[i]) ? (fresh ? 1 : 0) : cells.length, cells))
  if (write(line)) return true
  // a tied note has a place in the row as soon as it has a word
  const tied = [...iterVoice(s, l)].find((x) => x.ev.id === ev && x.ev.notes.length)?.ev
  if (!tied || !said(cells[0])) return false
  tied.lyrics = [{ text: 'x', syl: 'single' }]
  return write(sungLine(s, l, ev, line), true)
}
