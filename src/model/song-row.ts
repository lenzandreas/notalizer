/**
 * All the words of a song as one text. The melody is rolled out with all its repeats and endings, and the text is one row of
 * syllables and signs _: the first one belongs to the first note, and so on. Nothing else decides where a word goes. Headings,
 * numbers and new lines are decoration that is kept with the word behind it.
 *
 * Every note keeps its words for each time it is sung, so the text can always be read from the notes. Only decoration and words
 * without a note come from the text as it was last written (`Score.words`). New words have no signs yet; they are put in by the
 * melody once, when the words are written.
 */
import { isDecoration, split, toSyllables, type Slot } from './lyrics'
import { rollOut, type Stretch } from './passes'
import type { Lang } from './syllables'
import type { Loc, Score, Syllable } from './types'
import { versesOf, voiceWithWords } from './verses'

/** What one note has: a syllable, or nothing, which is written as _ */
export type Cell = Syllable | null
export interface Row {
  cells: Cell[]
  /** Decoration in front of a cell, as it was typed; behind the last one, that of the end */
  breaks: Map<number, string>
  /** From here on, words have no note */
  lost: number
}
/** Stands before the first word without a note in the text that is kept; it is never shown */
export const LOST = '\u2063'
export const said = (x: Cell | undefined): x is Syllable => !!x && /[\p{L}\p{N}&]/u.test(x.text)
export const shown = (x: Cell) => (said(x) ? x.text.trim().replace(/[-‐‑_]/g, '').replace(/\s+(?=\S*[\p{L}\p{N}])/gu, '‿') : '_')
export const goesOn = (x: Syllable) => x.syl === 'begin' || x.syl === 'middle'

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
/** `lang` tells how a word is split; without a language only at its hyphens */
export function parse(text: string, lang: (word: string) => Lang | undefined = () => undefined): Row {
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
export function render({ cells, breaks, lost }: Row, mark = ''): { text: string; at: [number, number][] } {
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
export function common(a: string[], b: string[]): number[] {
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
export const notesIn = (list: Stretch[]): { n: Slot; line: number }[] => list.flatMap((p) => p.notes.map((n) => ({ n, line: n.line })))
/** Repeats that have no words although the song goes on after them, as ranges of cells */
export function emptyRepeats(list: Stretch[], cells: Cell[]): [number, number][] {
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
/**
 * `homeless` are words on lines with which their note is not sung any more, as after a change of repeats, where another word
 * is sung. As event and line; in the text they are among the words without a note.
 */
export function read(s: Score, l: Loc): { row: Row; list: Stretch[]; homeless: string[] } {
  const list = rollOut(s, l, 0, versesOf(s, l))
  const notes = notesIn(list)
  const lines = new Map<string, Set<number>>()
  for (const { n, line } of notes) lines.set(n.ev.id, (lines.get(n.ev.id) ?? new Set()).add(line))
  // words on a line that is never sung there, as the only one under a second ending
  const strays = new Map<string, number[]>()
  for (const { n } of notes) strays.set(n.ev.id, (n.ev.lyrics ?? []).flatMap((x, v) => (said(x) && !lines.get(n.ev.id)!.has(v) ? [v] : [])))
  const cells = notes.map(({ n, line }): Cell => {
    const own = n.ev.lyrics?.[line]
    if (said(own) || n.ev.lyrics?.some((x, v) => said(x) && lines.get(n.ev.id)!.has(v))) return said(own) ? own : null
    // the first time that the note is sung
    const v = strays.get(n.ev.id)!.shift()
    return v === undefined ? null : n.ev.lyrics![v]
  })
  const events = new Map(notes.map(({ n }) => [n.ev.id, n.ev]))
  const left = [...strays].flatMap(([ev, at]) => at.map((v) => ({ key: `${ev}.${v}`, word: { ...events.get(ev)!.lyrics![v]!, syl: 'single' as const } })))
  cells.length = cells.findLastIndex(said) + 1
  const old = s.words && owns(s, l) ? parse(s.words) : undefined
  const breaks = !old ? decorated(s, list, cells) : cells.length ? moved(old, cells) : new Map(old.breaks)
  // notes were lost without which there is nothing to go by
  const rest = old ? (cells.length ? old.cells.slice(old.lost) : old.cells) : []
  const from = cells.length + left.length
  if (rest.length && cells.length) for (const [i, gap] of old!.breaks) if (i >= old!.lost) breaks.set(i - old!.lost + from, gap)
  return { row: { cells: [...cells, ...left.map((x) => x.word), ...rest], breaks, lost: cells.length }, list, homeless: left.map((x) => x.key) }
}
/** The text for files, with a mark where words have no note */
export function textToKeep(s: Score): string {
  const l = voiceWithWords(s)
  return l && s.sung ? render(read(s, l).row, LOST).text : (s.words ?? '')
}
/* ---- to the notes ---- */

/** The row without some of its cells; decoration stays in front of what follows */
export function without({ cells, breaks }: Row, gone: (i: number) => boolean): Row {
  const to: number[] = []
  const out = cells.filter((_, i) => {
    to.push(i - (i ? cells.slice(0, i).filter((_x, k) => gone(k)).length : 0))
    return !gone(i)
  })
  const moved = new Map<number, string>()
  for (const [i, gap] of breaks) {
    const at = to[i] ?? out.length
    if (gap.length > (moved.get(at)?.length ?? 0)) moved.set(at, gap)
  }
  return { cells: out, breaks: moved, lost: out.length }
}
/** Puts the cells on the notes, one after the other, and keeps the text */
export function save(s: Score, l: Loc, row: Row): void {
  const { cells, breaks } = row
  const mine = owns(s, l)
  const end = cells.findLastIndex(said) + 1
  const list = rollOut(s, l, end, 0)
  const notes = notesIn(list)
  const lost = Math.min(end, notes.length)
  const want = new Map<string, Cell[]>()
  notes.forEach(({ n, line }, i) => {
    const words = want.get(n.ev.id) ?? []
    while (words.length <= line) words.push(null)
    if (i < lost && said(cells[i])) words[line] = cells[i]
    want.set(n.ev.id, words)
  })
  for (const { n } of notes) {
    const words = want.get(n.ev.id)!
    words.length = words.findLastIndex(Boolean) + 1
    if (JSON.stringify(words) === JSON.stringify(n.ev.lyrics ?? [])) continue
    if (words.length) n.ev.lyrics = words
    else delete n.ev.lyrics
  }
  // a tied note that has lost its word is no note to sing any more, and the others can lead into other parts without it
  const now = new Set(notesIn(rollOut(s, l, 0, 0)).map((x) => x.n.ev.id))
  if (notes.some((x) => !now.has(x.n.ev.id))) return save(s, l, without(row, (i) => !!notes[i] && !now.has(notes[i].n.ev.id)))
  // signs at the end say nothing
  const tail = [...breaks].filter(([i]) => i >= end).map(([, gap]) => gap)
  const kept = new Map([...breaks].filter(([i]) => i < end))
  if (tail.length) kept.set(end, tail.reduce((a, b) => (b.length > a.length ? b : a)))
  // another voice keeps its text
  if (owns(s, l)) s.words = render({ cells: cells.slice(0, end), breaks: kept, lost }, LOST).text || undefined
  else if (mine) delete s.words
  s.sung = true
  delete s.verses
}
