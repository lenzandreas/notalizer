/**
 * All the words of a song as one text. The melody is rolled out with all its repeats and endings, and the text is one row of
 * syllables and signs _: the first one belongs to the first note, and so on. Nothing else decides where a word goes. Headings,
 * numbers and new lines are decoration that is kept with the word behind it.
 *
 * Every note keeps its words for each time it is sung, so the text can always be read from the notes. Only decoration and words
 * without a note come from the text as it was last written (`Score.words`). New words have no signs yet; they are put in by the
 * melody once, when the words are written.
 */
import { alreadySplit, breaths, FIT, fitWords, isDecoration, split, toSyllables, wordsAt, type PartOf, type Slot } from './lyrics'
import { rollOut, type Stretch } from './passes'
import { languageOf, type Lang } from './syllables'
import type { Loc, Score, Syllable } from './types'
import { versesOf, voiceWithWords } from './verses'

/** What one note has: a syllable, or nothing, which is written as _ */
type Cell = Syllable | null
interface Row {
  cells: Cell[]
  /** Decoration in front of a cell, as it was typed; behind the last one, that of the end */
  breaks: Map<number, string>
  /** From here on, words have no note */
  lost: number
}
/** Stands before the first word without a note in the text that is kept; it is never shown */
const LOST = '\u2063'
const said = (x: Cell | undefined): x is Syllable => !!x && /[\p{L}\p{N}&]/u.test(x.text)
const letters = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
const shown = (x: Cell) => (said(x) ? x.text.trim().replace(/[-‐‑_]/g, '').replace(/\s+(?=\S*[\p{L}\p{N}])/gu, '‿') : '_')
const goesOn = (x: Syllable) => x.syl === 'begin' || x.syl === 'middle'

/* ---- text ---- */

/** A word goes on or ends as the syllables before say */
function joinUp(row: Cell[]): void {
  let open = false
  row.forEach((x, i) => {
    if (!said(x)) return
    const goes = goesOn(x)
    row[i] = { ...x, syl: goes ? (open ? 'middle' : 'begin') : open ? 'end' : 'single' }
    open = goes
  })
}
/** `lang` tells how a word is split; without a language only at its hyphens */
function parse(text: string, lang: (word: string) => Lang | undefined = () => undefined): Row {
  const cells: Cell[] = []
  const breaks = new Map<number, string>()
  let before = ''
  text.split('\n').forEach((line, i) => {
    if (i) before += '\n'
    const [lead] = /^\s*(\(?\d{1,2}\s*[.):]\s*(?=\S))?/.exec(line)!
    const rest = line.slice(lead.length)
    const words = split(rest)
    const now = isDecoration(line) ? [] : toSyllables(rest, (k) => lang(words[k]))
    if (!now.length) return void (before += line)
    if (before + lead) breaks.set(cells.length, before + lead)
    cells.push(...now)
    before = /\s*$/.exec(rest)![0]
  })
  if (before) breaks.set(cells.length, before)
  let lost = cells.findIndex((x) => x?.text.startsWith(LOST))
  if (lost < 0) lost = cells.length
  else cells[lost] = { ...cells[lost]!, text: cells[lost]!.text.slice(1) }
  joinUp(cells)
  return { cells, breaks, lost }
}
/** The text, and where each cell stands in it. Hyphens stand only between the syllables of a word. */
function render({ cells, breaks, lost }: Row, mark = ''): { text: string; at: [number, number][] } {
  let text = ''
  let open = false
  const at = cells.map((x, i): [number, number] => {
    const gap = breaks.get(i)
    text += (open ? '-' : i && !gap ? ' ' : '') + (gap ?? '') + (i === lost ? mark : '')
    const from = text.length
    text += shown(x)
    if (said(x)) open = goesOn(x)
    return [from, text.length]
  })
  return { text: text + (open ? '-' : '') + (breaks.get(cells.length) ?? ''), at }
}

/* ---- rows ---- */

/** For each entry of b its partner in a, or -1: as many as possible, in the same order */
function common(a: string[], b: string[]): number[] {
  const out = b.map(() => -1)
  let [head, tail] = [0, 0]
  while (head < a.length && head < b.length && a[head] === b[head]) out[head] = head++
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) out[b.length - 1 - tail] = a.length - 1 - tail++
  const [n, m] = [a.length - head - tail, b.length - head - tail]
  const size = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1))
  const same = (i: number, j: number) => a[head + i] === b[head + j]
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) size[i][j] = same(i, j) ? size[i + 1][j + 1] + 1 : Math.max(size[i + 1][j], size[i][j + 1])
  for (let i = 0, j = 0; i < n && j < m; ) {
    if (same(i, j)) out[head + j++] = head + i++
    else if (size[i + 1][j] >= size[i][j + 1]) i++
    else j++
  }
  return out
}
/** Moves decoration to where its words are now */
function moved(old: Row, cells: Cell[]): Map<number, string> {
  const partner = common(old.cells.slice(0, old.lost).map(shown), cells.map(shown))
  const out = new Map<number, string>()
  for (const [i, gap] of old.breaks) {
    // what stood behind the word before still does, if the word itself is another one now
    let to = partner.indexOf(i)
    if (to < 0) {
      const k = partner.findLastIndex((x) => x >= 0 && x < i)
      const next = partner.findIndex((x) => x > i)
      to = i >= old.lost ? cells.length : Math.min((k < 0 ? 0 : k) + i - (k < 0 ? 0 : partner[k]), next < 0 ? cells.length : next)
    }
    if (gap.length > (out.get(to)?.length ?? 0)) out.set(to, gap)
  }
  return out
}
const notesIn = (list: Stretch[]): { n: Slot; line: number }[] => list.flatMap((p) => p.notes.map((n) => ({ n, line: p.line })))
/** Repeats that have no words although the song goes on after them, as ranges of cells */
function emptyRepeats(list: Stretch[], cells: Cell[]): [number, number][] {
  let at = 0
  return list.flatMap((p): [number, number][] => {
    const from = at
    at += p.notes.length
    return p.line && at < cells.length && !cells.slice(from, at).some(said) ? [[from, at]] : []
  })
}
/** Decoration for words that never had any: the names of the sections, and a new line where a phrase ends */
function decorated(s: Score, list: Stretch[], cells: Cell[]): Map<number, string> {
  const out = new Map<number, string>()
  let at = 0
  for (const p of list) {
    const { section } = s.measures[p.start]
    const now = cells.slice(at, at + p.notes.length)
    if (now.some(said) && (at || section)) out.set(at, `${at ? '\n\n' : ''}${section ? `[${section}]\n` : ''}`)
    let size = 0
    now.forEach((x, i) => {
      const last = now.slice(0, i).findLast(said)
      if (said(x) && last && !goesOn(last) && ((p.notes[i].rest && size > 3) || (/[.!?;:…]\W*$/.test(last.text) && size > 2) || (/[,–—]\W*$/.test(last.text) && size > 4))) {
        out.set(at + i, '\n')
        size = 0
      }
      if (said(x)) size++
    })
    at += p.notes.length
  }
  return out
}

/* ---- from the notes ---- */

/** Whether the text that is kept belongs to this voice */
function owns(s: Score, l: Loc): boolean {
  const o = voiceWithWords(s)
  return !o || (o.part === l.part && o.staff === l.staff && o.voice === l.voice)
}
function read(s: Score, l: Loc): { row: Row; list: Stretch[] } {
  const list = rollOut(s, l, 0, versesOf(s, l))
  const notes = notesIn(list)
  const lines = new Map<string, Set<number>>()
  for (const { n, line } of notes) lines.set(n.ev.id, (lines.get(n.ev.id) ?? new Set()).add(line))
  // words on a line that is never sung there, as the only one under a second ending
  const stray = ({ ev }: Slot) => (ev.lyrics?.some((x, v) => said(x) && lines.get(ev.id)!.has(v)) ? undefined : ev.lyrics?.find(said))
  const cells = notes.map(({ n, line }): Cell => [n.ev.lyrics?.[line], stray(n)].find(said) ?? null)
  cells.length = cells.findLastIndex(said) + 1
  const old = s.words && owns(s, l) ? parse(s.words) : undefined
  const breaks = !old ? decorated(s, list, cells) : cells.length ? moved(old, cells) : new Map(old.breaks)
  // notes were lost without which there is nothing to go by
  const rest = old ? (cells.length ? old.cells.slice(old.lost) : old.cells) : []
  if (rest.length && cells.length) for (const [i, gap] of old!.breaks) if (i >= old!.lost) breaks.set(i - old!.lost + cells.length, gap)
  const row = { cells: [...cells, ...rest], breaks, lost: cells.length }
  return { row, list }
}
/** The text for files, with a mark where words have no note */
export function textToKeep(s: Score): string {
  const l = voiceWithWords(s)
  return l && s.sung ? render(read(s, l).row, LOST).text : (s.words ?? '')
}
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

/** Puts the cells on the notes, one after the other, and keeps the text */
function save(s: Score, l: Loc, { cells, breaks }: Row): void {
  const end = cells.findLastIndex(said) + 1
  const list = rollOut(s, l, end, 0)
  const notes = notesIn(list)
  const lost = Math.min(end, notes.length)
  const want = new Map<string, Cell[]>()
  notes.forEach(({ n, line }, i) => {
    const row = want.get(n.ev.id) ?? []
    while (row.length <= line) row.push(null)
    if (i < lost && said(cells[i])) row[line] = cells[i]
    want.set(n.ev.id, row)
  })
  for (const { n } of notes) {
    const row = want.get(n.ev.id)!
    row.length = row.findLastIndex(Boolean) + 1
    if (JSON.stringify(row) === JSON.stringify(n.ev.lyrics ?? [])) continue
    if (row.length) n.ev.lyrics = row
    else delete n.ev.lyrics
  }
  // signs at the end say nothing
  const tail = [...breaks].filter(([i]) => i >= end).map(([, gap]) => gap)
  const kept = new Map([...breaks].filter(([i]) => i < end))
  if (tail.length) kept.set(end, tail.reduce((a, b) => (b.length > a.length ? b : a)))
  s.words = render({ cells: cells.slice(0, end), breaks: kept, lost }, LOST).text || undefined
  s.sung = true
  delete s.verses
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
  const lines: Cell[][] = [[]]
  const stanzas = new Set<number>()
  words.forEach((i, k) => {
    // a new line is a hint for where a phrase ends, and an empty one for the end of a part, but not within a word
    const gap = k && !goesOn(row.cells[words[k - 1]]!) ? [...row.breaks].filter(([j]) => j > words[k - 1] && j <= i).map(([, x]) => x).join('') : ''
    if (gap.includes('\n')) lines.push([])
    if (/\n[^]*\n/.test(gap)) stanzas.add(k - 1)
    lines[lines.length - 1].push(row.cells[i])
  })
  const text = breaths(lines, stanzas)
  const where = fitWords(notesIn(list).slice(first, first + room).map((x) => x.n), text, lang, w, parts)
  const { by } = wordsAt(text, where)
  const out = Array.from({ length: Math.max(-1, ...where) + 1 }, (_, j) => ({ cell: by.get(j) ?? null, was: words[where.indexOf(j)] ?? -1 }))
  where.forEach((x, k) => x < 0 && out.push({ cell: row.cells[words[k]], was: words[k] }))
  return out
}
/** Puts signs into a stretch of the row */
function fitted(s: Score, row: Row, from: number, to: number, list: Stretch[], first: number, lang: Lang, room?: number, w = FIT): Row {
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
/** Puts a changed text under the notes: what was there by counting, and what is new by the melody. */
export function writeText(s: Score, l: Loc, text: string, way: Way): void {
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
    // until the melody is full, and as long as nobody has moved the words, all of them can find a better place
    // and what is split by hand stays so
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

/** Words can stand on the second line though their part comes only once: they go to a line that is sung. */
function toSungLines(s: Score, l: Loc): void {
  const list = rollOut(s, l, 0, 0)
  const done = new Set<string>()
  for (const start of new Set(list.map((p) => p.start))) {
    const same = list.filter((p) => p.start === start)
    const events = [...new Map(same.flatMap((p) => p.notes.map((n) => [n.ev.id, n.ev] as const))).values()].filter((e) => !done.has(e.id))
    for (const e of events) done.add(e.id)
    // more lines than times are further verses
    if (events.some((e) => (e.lyrics?.filter(said).length ?? 0) > same.length)) continue
    for (const e of events) {
      if (!e.lyrics || e.lyrics.findLastIndex(said) < same.length) continue
      const row: Cell[] = same.map((_, v) => e.lyrics![v] ?? null)
      for (const x of e.lyrics.slice(same.length)) if (said(x)) row[row.findIndex((y) => !said(y))] = x
      e.lyrics = row
    }
  }
}
/** What is the same as the time before is written once; every time through gets its words. */
function fillRepeats(s: Score, at: Loc, lines: number): void {
  const list = rollOut(s, at, 0, lines)
  // behind the last words nothing is known
  const last = list.findLastIndex((p) => p.notes.some((n) => said(n.ev.lyrics?.[p.line]) || (p.line && !p.round && s.measures[n.pos.m].volta && n.ev.lyrics?.some(said))))
  for (const p of list.slice(0, last + 1)) {
    if (!p.line) continue
    const ends = new Map<string, Slot[]>()
    for (const n of p.notes) {
      const key = s.measures[n.pos.m].volta?.join() ?? ''
      ends.set(key, [...(ends.get(key) ?? []), n])
    }
    for (const span of ends.values()) {
      if (span.some((n) => said(n.ev.lyrics?.[p.line]))) continue
      const from = Array.from({ length: p.line }, (_, i) => p.line - 1 - i).find((v) => span.some((n) => said(n.ev.lyrics?.[v])))
      if (from === undefined) continue
      for (const { ev } of span) {
        if (!said(ev.lyrics?.[from])) continue
        const row = [...ev.lyrics!]
        while (row.length < p.line) row.push(null)
        row[p.line] = row[from]
        ev.lyrics = row
      }
    }
  }
}
/** Verses after the music and words that had no note begin with the next time through; how they are split stays as it was. */
function addRest(s: Score, at: Loc): void {
  const typed = parse(s.words?.replaceAll(LOST, '') ?? s.verses?.join('\n\n') ?? '', s.words ? undefined : () => languageOf(s.verses!.join('\n')) ?? 'en')
  s.words &&= s.words.replaceAll(LOST, '')
  const { row } = read(s, at)
  const partner = common(typed.cells.map(shown), row.cells.map(shown))
  const there = new Set(partner)
  // the text can have another order than the melody
  const others = row.cells.filter((_, j) => partner[j] < 0).map(shown)
  const once = notesIn(rollOut(s, at, 0, 0)).length
  const first = once ? Math.ceil(row.cells.length / once) * once : 0
  const cells = [...row.cells]
  let gap = ''
  typed.cells.forEach((x, i) => {
    gap += typed.breaks.get(i) ?? ''
    const other = there.has(i) ? -1 : others.indexOf(shown(x))
    if (said(x) && other >= 0) others.splice(other, 1)
    if (there.has(i) || other >= 0) gap = ''
    if (there.has(i) || other >= 0 || !said(x)) return
    if (cells.length === row.cells.length) {
      row.breaks.delete(cells.length)
      if (!gap.includes('\n')) gap = '\n\n'
    }
    while (cells.length < first) cells.push(null)
    if (gap) row.breaks.set(cells.length, gap)
    cells.push(x)
    gap = ''
  })
  const all = { cells, breaks: row.breaks, lost: cells.length }
  save(s, at, cells.length > first && once ? fitted(s, all, first, cells.length, rollOut(s, at, cells.length * 1.5 + once, 0), first, languageOf(render(all).text) ?? 'en') : all)
}
/** Reads words as other programs and older versions have them: one line for each verse, and what comes again only once. */
export function asSung(s: Score): Score {
  const l = voiceWithWords(s)
  if (s.sung || (!l && !s.verses)) return s
  const at = l ?? { part: 0, staff: 0, voice: 0 }
  if (l && s.words) {
    // our own files have the text, which says it all
    const own = structuredClone(s)
    save(own, at, parse(s.words))
    const lyrics = (x: Score) => JSON.stringify(x.parts[at.part].measures.map((m) => m.staves[at.staff][at.voice]?.map((e) => e.lyrics ?? [])))
    if (lyrics(asPrinted(own)) === lyrics(s)) return Object.assign(s, own)
  }
  toSungLines(s, at)
  const lines = versesOf(s, at)
  if (lines > 3 || s.verses?.length) s.settings.verses = Math.max(1, lines)
  fillRepeats(s, at, lines)
  addRest(s, at)
  return s
}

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

/* ---- on paper ---- */

/** Words that are the same as before, from the beginning of a time through on: they are printed once. As event and line. */
function hidden(s: Score, l: Loc, list = rollOut(s, l, 0, versesOf(s, l))): Set<string> {
  const out = new Set<string>()
  list.forEach((p, k) => {
    const before = list.slice(0, k).filter((q) => q.start === p.start)
    const ending = (i: number) => s.measures[p.notes[i].pos.m].volta?.join()
    for (let i = 0; i < p.notes.length; ) {
      let j = i
      while (j < p.notes.length && ending(j) === ending(i)) j++
      const span = p.notes.slice(i, j)
      const same = (line: number) => span.every((n) => (n.ev.lyrics?.[line]?.text ?? '') === (n.ev.lyrics?.[p.line]?.text ?? ''))
      const again = before.filter((q) => q.notes.some((n) => n.ev.id === span[0].ev.id))
      // an upbeat can stand somewhere else each time
      const lead = !i && !again.length
      if (!again.some((q) => same(q.line)) && !lead) break
      if (again.length) for (const n of span) out.add(`${n.ev.id}.${p.line}`)
      i = j
    }
  })
  return out
}
/** How many lines of words stand under the notes; what is more is printed after the music. */
export const linesUnder = (s: Score, l: Loc): number => s.settings.verses ?? Math.max(3, ...rollOut(s, l, 0, 0).map((p) => p.line + 1))
/** The song as it is printed: words that come again stand there once, and further verses are text. */
export function asPrinted(s: Score): Score {
  const l = voiceWithWords(s)
  const count = l ? versesOf(s, l) : 0
  if (!l || !s.sung || count < 2) return s
  const { row, list } = read(s, l)
  const under = linesUnder(s, l)
  const twice = hidden(s, l, list)
  // whatever has a line too many is text, and a further round as a whole
  const fresh = (p: Stretch) => p.line >= under && p.notes.some((n) => said(n.ev.lyrics?.[p.line]) && !twice.has(`${n.ev.id}.${p.line}`))
  const rounds = new Set(list.filter((p) => p.round && fresh(p)).map((p) => p.round))
  const away = new Set(twice)
  const verses: string[] = []
  let [at, gap, open, last] = [0, '', false, -1]
  for (const p of list) {
    const from = at
    at += p.notes.length
    const below = rounds.has(p.round) || fresh(p)
    p.notes.forEach((n, i) => {
      gap += row.breaks.get(from + i) ?? ''
      const x = row.cells[from + i]
      if (!below || from + i >= row.lost || !said(x) || twice.has(`${n.ev.id}.${p.line}`)) return
      away.add(`${n.ev.id}.${p.line}`)
      // an empty line begins a new verse, and so does the melody
      if (last !== p.round || /\n[^]*\n/.test(gap)) verses.push(x.text.trim())
      else verses[verses.length - 1] += (gap.includes('\n') ? '\n' : open ? '' : ' ') + x.text.trim()
      open = goesOn(x)
      last = p.round
      gap = ''
    })
  }
  const { part, staff, voice } = l
  const p = s.parts[part]
  const measures = p.measures.map((pm) => {
    if (!pm.staves[staff][voice]?.some((e) => (e.lyrics?.length ?? 0) > 1)) return pm
    const events = pm.staves[staff][voice].map((e) => {
      if (!e.lyrics) return e
      const lyrics = e.lyrics.slice(0, under).map((x, v) => (away.has(`${e.id}.${v}`) ? null : x))
      while (lyrics.length && !lyrics[lyrics.length - 1]) lyrics.pop()
      return { ...e, lyrics: lyrics.length ? lyrics : undefined }
    })
    return { ...pm, staves: pm.staves.map((st, i) => (i === staff ? st.map((v, k) => (k === voice ? events : v)) : st)) }
  })
  return { ...s, sung: undefined, ...(verses.length && { verses }), parts: s.parts.map((x, i) => (i === part ? { ...p, measures } : x)) }
}
