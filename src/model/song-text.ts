/**
 * All the words of a song as one text, in the order they are sung. The text says what every note has: a syllable, or the sign _
 * for a note without one. It is always read from the notes, so both are the same. What the notes do not know comes from the text
 * as it was last written (`Score.words`): headings, where lines end, and words that found no note.
 *
 * Changed text is laid out by counting: the first syllable or sign goes to the first note, and so on, so that everything after
 * an added or deleted word moves along. Only new words are fitted to the melody, which puts the signs where they belong.
 */
import { setLyric } from './edit'
import { alreadySplit, breaths, fitWords, readWords, split, toSyllables, versesOf, wordsAt, type Slot } from './lyrics'
import { notesOf, passes, wordOn, type Pass } from './passes'
import { languageOf, type Lang } from './syllables'
import type { Loc, Score, Syllable } from './types'
import { deal, keyOf, voiceWithWords, type Goal } from './verses'

/** What one note has */
type Cell = Syllable | null
/** A stanza of the text and where it is */
export interface Block {
  title?: string
  lines: Cell[][]
  to: Goal
  /** How many of its last syllables and signs found no note */
  lost: number
  /** Lines without notes, as they are printed after the music */
  plain?: string[]
  /** Where the same words are, if they are not written again */
  of?: Goal
}
/** Stands before words without a note in the text that is kept; it is never shown */
const LOST = '\u2063'
const NUMBER = /^\d+\.$/
const said = (x: Cell | undefined): x is Syllable => !!x && /[\p{L}\p{N}]/u.test(x.text)
const letters = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
const goesOn = (x: Syllable) => x.syl === 'begin' || x.syl === 'middle'
const isNote = (g: Goal): g is { start: number; line: number } => typeof g === 'object'

/* ---- text ---- */

/** Lines as text. Hyphens stand only between the syllables of a word. */
export function render(lines: Cell[][]): string[] {
  const all = lines.flat().filter(said)
  let k = 0
  let open = false
  return lines.map((line) => {
    let out = ''
    for (const x of line) {
      const text = said(x) ? x.text.trim().replace(/[-‐‑_]/g, '').replace(/\s+(?=\S*[\p{L}\p{N}])/gu, '‿') : '_'
      out += (out ? (open ? '-' : ' ') : '') + text
      if (!said(x)) continue
      const next = all[++k]
      open = goesOn(x) && !!next && !(next.syl === 'begin' || next.syl === 'single')
      if (goesOn(x) && !next) out += '-'
    }
    // a word that goes on in the next line
    if (open && !out.endsWith('-')) out += '-'
    return out
  })
}
const linesOf = (b: Block): string[] => b.plain ?? render(b.lines)
function written(blocks: Block[], marks = false): string {
  return blocks
    .map((b) => {
      let lines = linesOf(b)
      if (marks && b.lost) {
        const keep = b.lines.flat().length - b.lost
        let n = 0
        lines = b.lines.flatMap((x, i) => {
          const from = keep - n
          n += x.length
          // the word that is parted by the end of the notes is written in two
          return from >= 0 && from < x.length ? [`${render([x.slice(0, from)])[0]}${from ? ' ' : ''}${LOST}${render([x.slice(from)])[0]}`] : [render(b.lines)[i]]
        })
      }
      return (b.title && NUMBER.test(b.title) && lines.length ? [`${b.title} ${lines[0]}`, ...lines.slice(1)] : [...(b.title ? [b.title] : []), ...lines]).join('\n')
    })
    .join('\n\n')
}
const namesOf = (s: Score) => s.measures.flatMap((m) => (m.section ? [m.section] : []))
/** Empty lines and headings at the end, where the text will go on */
function tailOf(text: string, names: string[]): string {
  const rows = text.split('\n')
  let n = rows.length
  while (n > 0 && !readWords(rows[n - 1], names).stanzas.length) n--
  // a heading that waits for its words
  if (!n) return text.trim() ? text : ''
  return rows.slice(n).map((x) => `\n${x}`).join('') + (/\s*$/.exec(rows[n - 1])![0] && n === rows.length ? / *$/.exec(rows[n - 1])![0] : '')
}

/** The text without that */
const bodyOf = (text: string, names: string[]) => text.slice(0, text.length - tailOf(text, names).length)

/* ---- words ---- */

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
/** The same for lines: a word can go on in the next one */
function joinLines(lines: Cell[][]): Cell[][] {
  const row = lines.flat()
  joinUp(row)
  let n = 0
  for (const x of lines) for (let i = 0; i < x.length; i++) x[i] = row[n++]
  return lines
}
/** A word as places in a row of cells; signs within it belong to it */
interface Word {
  text: string
  from: number
  to: number
}
function wordsOf(row: Cell[]): Word[] {
  const out: Word[] = []
  let open = false
  row.forEach((x, i) => {
    if (!said(x)) return
    const last = out[out.length - 1]
    if (open && last && (x.syl === 'middle' || x.syl === 'end')) {
      last.text += letters(x.text)
      last.to = i + 1
    } else out.push({ text: letters(x.text), from: i, to: i + 1 })
    open = goesOn(x)
  })
  return out
}
/** For each entry of b its partner in a, or -1: as many as possible, in the same order */
function common(a: string[], b: string[], same = (x: string, y: string) => x === y): number[] {
  const n = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1))
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) n[i][j] = same(a[i], b[j]) ? n[i + 1][j + 1] + 1 : Math.max(n[i + 1][j], n[i][j + 1])
  const out = b.map(() => -1)
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    if (same(a[i], b[j])) out[j++] = i++
    else if (n[i + 1][j] >= n[i][j + 1]) i++
    else j++
  }
  return out
}
/** 0 … 2 */
const likeness = (a: string[], b: string[]) => {
  const hits = common(a, b).filter((i) => i >= 0).length
  return a.length && b.length ? hits / a.length + hits / b.length : 0
}
const trimmed = (row: Cell[]) => row.slice(0, row.findLastIndex(said) + 1)
const sameCells = (a: Cell[], b: Cell[]) => a.length === b.length && a.every((x, i) => (said(x) ? x.text : '') === (said(b[i]) ? b[i]!.text : ''))
const plainWords = (lines: string[]) => lines.flatMap(split).map(letters).filter(Boolean)
const textOf = (b: Block) => (b.plain ? plainWords(b.plain) : wordsOf(b.lines.flat()).map((w) => w.text))

/* ---- from the notes ---- */

/**
 * What the notes have for a line of words. Words that are the same as in an earlier line stand there only; but if nothing
 * follows them in this line, there are none.
 */
function cellsOf(s: Score, list: Pass[], start: number, line: number): { notes: Slot[]; cells: Cell[] } {
  const notes = notesOf(list, start, line)
  const cells = notes.map((n) => wordOn(n, line))
  const spans = spansOf(s, notes)
  // the words of an ending may stand on a line that is not sung there
  for (const span of spans) {
    const v = borrowed(list, start, line, span.map((i) => notes[i]))
    if (v !== undefined) for (const i of span) cells[i] = wordOn(notes[i], v)
  }
  const last = cells.findLastIndex(said)
  if (last >= 0)
    for (const span of spans) {
      if (span[0] > last || span.some((i) => said(cells[i]))) continue
      for (let v = line - 1; v >= 0; v--) {
        if (!span.some((i) => said(wordOn(notes[i], v)))) continue
        for (const i of span) cells[i] = wordOn(notes[i], v)
        break
      }
    }
  return { notes, cells: cells.map((x) => (said(x) ? x : null)) }
}
/** Whether a note has a word on a line that is never sung there, as the only line of words under a second ending */
const strayed = (list: Pass[], n: Slot, line: number) => said(wordOn(n, line)) && !list.some((p) => p.notes.some((x) => x.ev.id === n.ev.id) && notesOf(list, p.start, line).some((x) => x.ev.id === n.ev.id))
/** The line that has the words of an ending for the first time through that sings it, if its own line has none */
function borrowed(list: Pass[], start: number, line: number, span: Slot[]): number | undefined {
  const id = span[0].ev.id
  if (span.some((n) => said(wordOn(n, line))) || firstLine(list, start, id) !== line) return
  for (let v = 0; v < 8; v++) if (span.some((n) => strayed(list, n, v))) return v
}
const firstLine = (list: Pass[], start: number, id: string) => list.find((p) => p.start === start && p.notes.some((n) => n.ev.id === id))?.line
/** Notes with words of a verse that never comes there, as when endings were added later */
function strays(s: Score, list: Pass[], start: number, line: number): Slot[] {
  const all = new Map(list.filter((p) => p.start === start).flatMap((p) => p.notes.map((n) => [n.ev.id, n] as const)))
  return [...all.values()].filter((n) => {
    if (!strayed(list, n, line)) return false
    const own = firstLine(list, start, n.ev.id)!
    const notes = notesOf(list, start, own)
    const span = spansOf(s, notes).find((x) => x.some((i) => notes[i].ev.id === n.ev.id))!
    return borrowed(list, start, own, span.map((i) => notes[i])) !== line
  })
}
/** Notes that stand under the same endings */
function spansOf(s: Score, notes: Slot[]): number[][] {
  const spans = new Map<string, number[]>()
  notes.forEach((n, i) => {
    const key = s.measures[n.pos.m].volta?.join() ?? ''
    spans.set(key, [...(spans.get(key) ?? []), i])
  })
  return [...spans.values()]
}
interface Group {
  to: Goal
  cells: Cell[]
  notes: Slot[]
  plain?: string[]
  title?: string
  /** Words of this verse where it is not sung */
  stray?: Cell[]
}
/** Everything that stands under the notes and after them, as it is sung */
function groupsOf(s: Score, l: Loc, list: Pass[]): Group[] {
  const out: Group[] = []
  const add = (start: number, line: number) => {
    const to = { start, line }
    if (out.some((g) => keyOf(g.to) === keyOf(to))) return
    const own = cellsOf(s, list, start, line)
    const stray = strays(s, list, start, line).map((n) => n.ev.lyrics![line]!)
    if (!own.cells.some(said) && !stray.length) return
    const section = s.measures[start].section
    out.push({ to, ...own, ...(stray.length && { stray }), ...(section && { title: `[${section}]` }) })
  }
  for (const p of list) add(p.start, p.line)
  for (let line = 0; line < versesOf(s, l); line++) for (const p of list) add(p.start, line)
  for (const v of s.verses ?? []) {
    const plain = v.split('\n').map((x) => x.trim()).filter(Boolean)
    if (plain.length) out.push({ to: 'text', cells: [], notes: [], plain })
  }
  return out
}
/** Divides words into lines where nothing says how: after a sentence, and at rests */
function inLines(cells: Cell[], notes: Slot[]): Cell[][] {
  const lines: Cell[][] = [[]]
  for (const w of [...wordsOf(cells), undefined]) {
    const now = lines[lines.length - 1]
    const done = lines.reduce((n, x) => n + x.length, 0)
    if (!w) {
      now.push(...cells.slice(done))
      break
    }
    now.push(...cells.slice(done, w.from))
    const size = now.filter(said).length
    const last = now.findLast(said)?.text ?? ''
    const row = size && ((notes.slice(w.from - (now.length - 1 - now.findLastIndex(said)), w.from + 1).some((n) => n.rest) && size > 3) || (/[.!?;:…]\W*$/.test(last) && size > 2) || (/[,–—]\W*$/.test(last) && size > 4))
    if (row) lines.push([])
    lines[lines.length - 1].push(...cells.slice(w.from, w.to))
  }
  return lines
}
/** Gives the stanzas of a stretch what its notes have, in the lines they had. */
function relined(own: Block[], cells: Cell[]): void {
  const old = own.flatMap((b, k) => b.lines.flatMap((x, line) => x.map((cell) => ({ cell, k, line }))))
  const lost = own[own.length - 1].lost
  const before = lost ? old.slice(0, -lost) : old
  if (sameCells(trimmed(before.map((x) => x.cell)), trimmed(cells))) return
  if (!lost) cells = trimmed(cells)
  const rows = own.map((b) => b.lines.map((): Cell[] => []))
  const [was, now] = [wordsOf(before.map((x) => x.cell)), wordsOf(cells)]
  const partner = common(was.map((w) => w.text), now.map((w) => w.text))
  const place = (i: number) => before[was[Math.max(0, Math.min(was.length - 1, i))]?.from ?? 0] ?? { k: 0, line: 0 }
  let here = place(0)
  let done = 0
  now.forEach((w, i) => {
    let p = partner[i]
    if (p < 0) {
      // in the place of what was there, otherwise with the word before
      let a = i
      while (a > 0 && partner[a - 1] < 0) a--
      const [from, end] = [a ? partner[a - 1] + 1 : 0, partner.slice(i).find((x) => x >= 0) ?? was.length]
      p = end > from ? Math.min(from + i - a, end - 1) : from - 1
    }
    const next = place(p)
    // signs between two words: as many at the end of the line as before
    const gap = w.from - done
    let left = gap
    if (next.k !== here.k || next.line !== here.line) {
      const q = was[p]
      let head = 0
      while (q && before[q.from - head - 1] && !said(before[q.from - head - 1].cell) && before[q.from - head - 1].k === next.k && before[q.from - head - 1].line === next.line) head++
      left = Math.max(0, gap - head)
    } else if (!i) here = next
    rows[here.k][here.line].push(...cells.slice(done, done + left))
    here = next
    rows[here.k][here.line].push(...cells.slice(done + left, w.to))
    done = w.to
  })
  if (lost) rows[here.k][here.line].push(...cells.slice(done))
  const rest = lost ? old.slice(-lost) : []
  for (const x of rest) rows[x.k][x.line].push(x.cell)
  own.forEach((b, k) => (b.lines = rows[k].filter((x) => x.length)))
}
/** The stanzas as the notes have them now */
export function readBlocks(s: Score, l: Loc): Block[] {
  const list = passes(s, l)
  const owner = voiceWithWords(s)
  const mine = !owner || (owner.part === l.part && owner.staff === l.staff && owner.voice === l.voice)
  const groups = groupsOf(mine ? s : { ...s, verses: undefined }, l, list)
  const names = namesOf(s)
  const read = readWords(mine ? bodyOf(s.words ?? '', names) : '', names)
  const blocks = read.stanzas.map((raw, i): Block => {
    const lines = joinLines(raw.map((x) => toSyllables(x.replace(LOST, ''))))
    const row = raw.findIndex((x) => x.includes(LOST))
    // counted from the end; a word that was parted there is put together again
    const lost = row < 0 ? 0 : lines.slice(row).flat().length - toSyllables(raw[row].slice(0, raw[row].indexOf(LOST))).length
    return { lines, to: 'none', lost, plain: raw.map((x) => x.replace(LOST, '')), ...(read.titles?.[i] && { title: read.titles[i] }) }
  })
  // the best pairs first; a stretch may have several stanzas, and a stanza that is sung again is written once
  const own = groups.map((): Block[] => [])
  const words = blocks.map((b) => wordsOf(b.lines.flat().slice(0, b.lost ? -b.lost : undefined)).map((w) => w.text))
  const free = groups.map((g) => (g.plain ? wordsOf(g.plain.flatMap((x) => toSyllables(x))) : wordsOf(g.cells)).map((w) => w.text))
  const all = free.map((x) => [...x])
  const pairs = blocks.flatMap((_, b) => groups.map((_g, k) => ({ b, k, x: likeness(words[b], all[k]) }))).filter((p) => p.x >= 0.6)
  const used = new Set<Block>()
  pairs.sort((p, q) => q.x - p.x || p.b - q.b || p.k - q.k)
  for (const { b, k } of pairs) {
    if (used.has(blocks[b])) continue
    const partner = common(words[b], free[k])
    const hits = partner.filter((i) => i >= 0).length
    if (hits / words[b].length + hits / (free[k].length || 1) < 0.6) continue
    blocks[b].to = groups[k].to
    own[k].push(blocks[b])
    free[k] = free[k].filter((_, i) => partner[i] < 0)
    used.add(blocks[b])
  }
  // what has found no notes of its own is sung again
  for (const { b, k, x } of pairs) {
    if (used.has(blocks[b]) || x < 1.4) continue
    Object.assign(blocks[b], { to: 'same', of: groups[k].to })
    used.add(blocks[b])
  }
  const whole = blocks.map((b) => ({ lines: b.lines.map((x) => [...x]), lost: b.lost }))
  const out = blocks.filter((b) => used.has(b) || (b.lost > 0 && b.lost === b.lines.flat().length) || !groups.length)
  for (const b of out) if (b.to !== 'text') delete b.plain
  const dropLost = (b: Block) => {
    let n = b.lines.flat().length - b.lost
    b.lines = b.lines.map((x) => x.slice(0, Math.max(0, (n -= x.length) + x.length))).filter((x) => x.length)
    b.lost = 0
  }
  /** The last part of each stanza */
  const ends = new Map<number, { block: Block; at: number }>()
  /** A repeat or a section that was put into a stanza parts it: finds the lines of its other part. */
  const partOf = (g: Group, k: number) => {
    const hits = blocks.map((b, i) => (isNote(b.to) && !b.of ? common(words[i], free[k]) : []))
    const count = hits.map((x) => x.filter((i) => i >= 0).length)
    const i = count.indexOf(Math.max(0, ...count))
    if (i < 0 || !count[i] || count[i] < free[k].length * 0.8) return
    const from = blocks[i]
    const home = groups.findIndex((x) => keyOf(x.to) === keyOf(from.to))
    const others = common(words[i], all[home])
    const block: Block = { lines: whole[i].lines.map((x) => [...x]), to: g.to, lost: whole[i].lost }
    // the words without a note are those at the end
    const end = ends.get(i) ?? { block: from, at: Math.max(...others) }
    const at = Math.max(...hits[i])
    dropLost(at > end.at ? end.block : block)
    ends.set(i, at > end.at ? { block, at } : end)
    relined([block], g.cells)
    const first = Math.min(...hits[i].filter((x) => x >= 0)) < Math.min(...others.filter((x) => x >= 0))
    const title = first ? (from.title ?? g.title) : g.title
    if (first && groups[home].title) from.title = groups[home].title
    else if (first) delete from.title
    if (title) block.title = title
    return { block, from, first }
  }
  let at = 0
  groups.forEach((g, k) => {
    own[k].sort((a, b) => out.indexOf(a) - out.indexOf(b))
    if (!own[k].length) {
      const part = g.plain ? undefined : partOf(g, k)
      if (part) {
        const from = out.indexOf(part.from)
        at = part.first ? from : Math.max(at, from + 1)
        out.splice(at++, 0, part.block)
        own[k].push(part.block)
        return
      }
      const b: Block = { lines: g.plain ? [] : inLines(trimmed(g.cells), g.notes), lost: 0, to: g.to, ...(g.plain && { plain: g.plain }), ...(g.title && groups.length > 1 && { title: g.title }) }
      out.splice(at++, 0, b)
      own[k].push(b)
      return
    }
    if (g.plain) {
      own[k][0].plain = g.plain
      own[k][0].lines = []
    } else {
      // only the last one can have words without a note
      const last = own[k][own[k].length - 1]
      for (const b of own[k].slice(0, -1).filter((x) => x.lost)) {
        const lost = b.lines.flat().slice(-b.lost)
        dropLost(b)
        last.lines.push(lost)
        last.lost += lost.length
      }
      relined(own[k], g.cells)
    }
    at = out.indexOf(own[k][own[k].length - 1]) + 1
  })
  // they stay in the text, without a note
  groups.forEach((g, k) => {
    const b = own[k][own[k].length - 1]
    if (!g.stray || !b) return
    const lost = b.lost ? b.lines.flat().slice(-b.lost) : []
    dropLost(b)
    b.lines = [...b.lines, [...g.stray, ...lost]]
    b.lost = g.stray.length + lost.length
  })
  for (const b of out) {
    const k = b.of ? groups.findIndex((g) => keyOf(g.to) === keyOf(b.of!)) : -1
    if (k >= 0 && own[k].length === 1) Object.assign(b, { lines: own[k][0].lines, plain: own[k][0].plain, lost: 0 })
  }
  return out.filter((b) => b.plain || b.lines.some((x) => x.length))
}
export interface SongText {
  text: string
  blocks: Block[]
  /** Words that found no note */
  lost: string
  /** There are free notes for some of them */
  room: boolean
}
export function openText(s: Score, l: Loc): SongText {
  const blocks = readBlocks(s, l)
  const tail = tailOf((s.words ?? '').replaceAll(LOST, ''), namesOf(s))
  const without = blocks.filter((b) => isNote(b.to) && b.lost)
  const room = (b: Block) => {
    const { cells } = cellsOf(s, passes(s, l), (b.to as { start: number }).start, (b.to as { line: number }).line)
    return !cells[cells.length - 1]
  }
  return { text: written(blocks) + tail, blocks, lost: without.flatMap((b) => render([b.lines.flat().slice(-b.lost).filter(said)])).join(' ').replace(/-/g, '').replace(/[.,;:]+$/, ''), room: without.some(room) }
}

/* ---- to the notes ---- */

interface Item {
  cell: Cell
  /** The stanza and the line it stands in */
  b: number
  line: number
}
/** Finds the notes for syllables by the melody. What is beyond the last note has found none. */
function byMelody(items: Item[], notes: Slot[], lang: Lang): Item[] {
  const words = items.filter((x) => said(x.cell))
  const lines: Cell[][] = []
  words.forEach((x, i) => {
    if (!i || x.b !== words[i - 1].b || x.line !== words[i - 1].line) lines.push([])
    lines[lines.length - 1].push(x.cell)
  })
  const row = breaths(lines)
  const at = fitWords(notes, row, lang)
  const { by } = wordsAt(row, at)
  const out: Item[] = []
  let here = words[0]
  for (let j = 0; j <= Math.max(-1, ...at); j++) {
    here = words[at.indexOf(j)] ?? here
    out.push({ ...here, cell: by.get(j) ?? null })
  }
  const rest = words.filter((_, i) => at[i] < 0)
  // signs up to the last note, so that the count is right
  if (rest.length) while (out.length < notes.length) out.push({ ...here, cell: null })
  return [...out, ...rest]
}
const flat = (blocks: { lines: Cell[][] }[], b0 = 0): Item[] => blocks.flatMap((x, b) => x.lines.flatMap((row, line) => row.map((cell) => ({ cell, b: b + b0, line }))))
const cellsIn = (x: Item[]) => x.map((y) => y.cell)

/** Lays the stanzas of a stretch: by count what was there, by the melody what is new. */
function lay(now: Item[], old: Block[], notes: Slot[], lang: Lang, fresh: boolean): Item[] {
  const signs = (x: Item[]) => x.some((y) => !said(y.cell))
  if (fresh || (!old.length && !signs(now))) return byMelody(now, notes, lang)
  if (!old.length) return now
  const was = flat(old)
  const same = common(was.map((x) => (said(x.cell) ? x.cell.text : '_')), now.map((x) => (said(x.cell) ? x.cell.text : '_')))
  if (!same.some((i) => i >= 0)) return signs(now) ? now : byMelody(now, notes, lang)
  // words that were added at the end
  const last = same.findLastIndex((i, k) => i >= 0 && said(now[k].cell))
  const added = now.slice(last + 1)
  const gone = cellsIn(was.slice(same[last] + 1)).filter(said).length
  if (last < 0 || !added.some((x) => said(x.cell)) || signs(added) || gone > 3) return now
  const head = now.slice(0, last + 1)
  // nobody has moved the words yet: all of them can find a better place now
  const fitted = byMelody(was, notes, lang)
  const by = sameCells(trimmed(cellsIn(fitted)), trimmed(cellsIn(was)))
  if (by && sameCells(cellsIn(head), cellsIn(was.slice(0, last + 1)))) return byMelody(now, notes, lang)
  if (last >= notes.length) return now
  return [...head.slice(0, -1), ...byMelody(now.slice(last), notes.slice(last), lang)]
}

/** Writes the words of all stretches, given by their goals, and the text that is kept. */
function writeAll(s: Score, l: Loc, blocks: Block[], before: Block[], tail: string): void {
  const list = passes(s, l)
  const rows = new Map<string, { start: number; line: number; row: Cell[] }>()
  for (const b of blocks) {
    if (!isNote(b.to)) continue
    const row = b.lines.flat()
    const x = rows.get(keyOf(b.to)) ?? { ...b.to, row: [] }
    x.row.push(...(b.lost ? row.slice(0, -b.lost) : row))
    rows.set(keyOf(b.to), x)
  }
  const put = (n: Slot, line: number, x: Cell) => {
    const old = n.ev.lyrics?.[line] ?? null
    if ((said(old) || said(x)) && JSON.stringify(old) !== JSON.stringify(x)) setLyric(s, n.ev.id, line, x)
  }
  for (const b of before) if (isNote(b.to)) for (const n of strays(s, list, b.to.start, b.to.line)) put(n, b.to.line, null)
  // words of an ending that stood on another line
  const tidy = (n: Slot, line: number) => {
    if (n.moved?.to === line && !said(n.ev.lyrics?.[line])) put(n, n.moved.from, null)
    if (!said(n.ev.lyrics?.[line])) n.ev.lyrics?.forEach((_, v) => v !== line && strayed(list, n, v) && put(n, v, null))
  }
  for (const b of before) {
    if (!isNote(b.to) || rows.has(keyOf(b.to))) continue
    for (const n of notesOf(list, b.to.start, b.to.line)) {
      tidy(n, b.to.line)
      put(n, b.to.line, null)
    }
  }
  const laid: { start: number; got: Map<string, Cell> }[] = []
  for (const { start, line, row } of [...rows.values()].sort((a, b) => a.line - b.line)) {
    const notes = notesOf(list, start, line)
    const got = new Map(notes.map((n, i) => [n.ev.id, row[i] ?? null]))
    // the same words as in another line are written once: the stretch itself and its endings each by themselves
    const lean = new Map(got)
    const spans = spansOf(s, notes)
    const id = (i: number) => notes[i].ev.id
    const again = spans.map((span) => laid.some((x) => x.start === start && span.every((i) => x.got.has(id(i)) && x.got.get(id(i))?.text === got.get(id(i))?.text)))
    // something must follow to show that there is a verse
    const last = Math.max(-1, ...spans.flatMap((span, k) => (again[k] ? [] : span.filter((i) => said(row[i] ?? null)))))
    spans.forEach((span, k) => again[k] && span[0] < last && span.forEach((i) => lean.set(id(i), null)))
    laid.push({ start, got })
    for (const n of notes) {
      tidy(n, line)
      put(n, line, lean.get(n.ev.id) ?? null)
    }
  }
  const verses = blocks.filter((b) => b.to === 'text').map((b) => linesOf(b).join('\n'))
  s.verses = verses.length ? verses : undefined
  s.words = written(blocks, true) + tail || undefined
}

export interface Way {
  /** How new words are split; nothing means by the language of the text */
  lang?: Lang
  /** The language if the text does not tell */
  other: Lang
  /** At most so many lines under the notes */
  under: number
  /** The text was pasted: words that come without signs are new */
  pasted?: boolean
  /** The stanzas whose words are split as they should be */
  split?: (stanza: number) => boolean
}
export const langOf = (text: string, way: Way): Lang => way.lang ?? languageOf(text.replace(/[-‐‑_]/g, '')) ?? way.other

/** Puts a changed text under the notes. */
export function writeText(s: Score, l: Loc, text: string, way: Way, once = false): void {
  const names = namesOf(s)
  const before = readBlocks(s, l)
  const all = readWords(text, names)
  const body = readWords(bodyOf(text, names), names)
  // a heading at the end repeats the chorus in a text that is complete; while one types, it waits for its words
  const again = !!way.pasted && all.stanzas.length > body.stanzas.length
  const read = again ? all : body
  const lang = langOf(text, way)
  const now = read.stanzas.map((x) => plainWords(x.map((y) => y.replace(/[-‐‑_]/g, ''))))
  const was = before.map(textOf)
  // which stanza was which
  let partner = now.map((_, i) => i)
  if (now.length !== was.length) {
    const alike = before.map((_, i) => now.map((x) => likeness(was[i], x) >= 1.1))
    partner = common(was.map((_, i) => `${i}`), now.map((_, i) => `${i}`), (i, j) => alike[+i][+j])
    for (let i = 0; i < partner.length; i++) {
      if (partner[i] >= 0) continue
      let e = i
      while (e < partner.length && partner[e] < 0) e++
      const [a, b] = [i ? partner[i - 1] + 1 : 0, e < partner.length ? partner[e] : was.length]
      if (b - a === e - i) for (let k = i; k < e; k++) partner[k] = a + k - i
      i = e
    }
  }
  // a chorus that comes again is changed with the others
  const raws = (x: string[]) => x.join(' ').replace(/\s+/g, ' ').trim()
  for (const key of new Set(before.flatMap((b) => (b.of ? [keyOf(b.of)] : [])))) {
    const all = partner.flatMap((k, i) => (k >= 0 && [before[k].to, before[k].of].some((g) => g && keyOf(g) === key) ? [i] : []))
    const own = all.filter((i) => before[partner[i]].of || was[partner[i]].join() === before.filter((b) => b.of && keyOf(b.of) === key).map(textOf)[0].join())
    const changed = own.find((i) => raws(read.stanzas[i]) !== raws(linesOf(before[partner[i]])))
    if (changed === undefined) continue
    for (const i of own) {
      if (raws(read.stanzas[i]) !== raws(linesOf(before[partner[i]]))) continue
      read.stanzas[i] = [...read.stanzas[changed]]
      now[i] = now[changed]
    }
  }
  // words that are still the same stay split as they are; a word whose hyphens were taken out is one syllable
  const fresh = new Set<number>()
  // nothing stands under the notes yet
  const none = !before.some((b) => b.to !== 'none')
  const stanzas = read.stanzas.map((raw, i) => {
    const exact = before.findIndex((_, k) => was[k].join() === now[i].join() && !before[k].plain)
    const old = none ? undefined : before[exact >= 0 ? exact : partner[i]]
    const tokens = raw.map(split)
    const flatNow = tokens.flat()
    const flatOld = old && !old.plain ? render(old.lines).flatMap(split) : []
    const same = common(flatOld, flatNow)
    const kept = (j: number) => {
      // the same stanza somewhere else says nothing about this one
      if (exact >= 0 && exact !== partner[i]) return false
      let [a, b] = [j, j]
      while (a > 0 && same[a - 1] < 0) a--
      while (b < same.length && same[b] < 0) b++
      const gap = flatOld.slice(a ? same[a - 1] + 1 : 0, b < same.length ? same[b] : flatOld.length)
      return gap.some((x) => letters(x) === letters(flatNow[j]))
    }
    const signs = flatNow.some((x) => x.includes('_'))
    const merged = flatNow.filter((x, j) => same[j] < 0 && !/[-‐‑]/.test(x) && kept(j)).length
    const clean = !signs && !alreadySplit(raw.join('\n')) && (!flatOld.length || (!!way.pasted && (merged > 1 || flatOld.filter((x) => x.includes('_')).length > 1)))
    if (clean) fresh.add(i)
    const byHand = !flatOld.length && (way.split ? way.split(i) : signs || alreadySplit(raw.join('\n')))
    let n = 0
    return raw.map((line, row) => {
      const at = n
      n += tokens[row].length
      return toSyllables(line, (k) => (byHand || (!clean && (same[at + k] >= 0 || /[-‐‑_]/.test(flatNow[at + k]) || kept(at + k))) ? undefined : lang))
    })
  })
  // a text that is new altogether is dealt out from the start
  stanzas.forEach(joinLines)
  const goals = placed(s, l, way.pasted && fresh.size === stanzas.length ? [] : before, partner, stanzas, read, way)

  const list = passes(s, l)
  const blocks = goals.map((c): Block => {
    const lines = stanzas[c.stanza].slice(c.from, c.to)
    const raw = read.stanzas[c.stanza].slice(c.from, c.to)
    // hyphens of a text that came with them, or that was under the notes, are not printed
    const split = raw.some((x) => x.includes('_')) || alreadySplit(raw.join('\n'))
    const title = c.from ? undefined : read.titles?.[c.stanza]
    const plain = c.goal === 'text' ? (split || !before[partner[c.stanza]]?.plain ? raw.map((x) => (split || before.some((b) => !b.plain && textOf(b).join() === now[c.stanza].join()) ? x.replace(/(?<=\p{L})[-‐‑]_*[-‐‑]?(?=\p{L})/gu, '').replace(/_/g, '').replace(/\s+/g, ' ').trim() : x)) : raw) : undefined
    return { lines: plain ? [] : lines, to: c.goal, lost: 0, ...(plain && { plain }), ...(title && { title }) }
  })
  const stretches = new Map<string, number[]>()
  blocks.forEach((b, i) => isNote(b.to) && stretches.set(keyOf(b.to), [...(stretches.get(keyOf(b.to)) ?? []), i]))
  for (const [key, own] of stretches) {
    const to = blocks[own[0]].to as { start: number; line: number }
    const notes = notesOf(list, to.start, to.line)
    const old = before.filter((b) => keyOf(b.to) === key)
    const items = own.flatMap((i) => flat([blocks[i]], i))
    let out = lay(items, old, notes, lang, own.every((i) => fresh.has(goals[i].stanza)) && !!way.pasted)
    // signs that counted notes of another stretch would push all the words off this one
    const first = out.findIndex((x) => said(x.cell))
    if (first >= notes.length) out = out.slice(first)
    // signs beyond the last note say nothing
    while (out.length > notes.length && !said(out[out.length - 1].cell)) out.pop()
    spread(blocks, own, out, Math.max(0, out.length - notes.length))
  }
  writeAll(s, l, blocks, before, again ? '' : tailOf(text, names))
  // a stanza that was pushed off the notes altogether finds a place of its own
  if (!once && list.length && readBlocks(s, l).some((b) => b.to === 'none')) writeText(s, l, openText(s, l).text, { ...way, pasted: false }, true)
}
/** Gives the items of a stretch back to its stanzas */
function spread(blocks: Block[], own: number[], items: Item[], lost: number): void {
  for (const i of own) {
    const lines = new Map<number, Cell[]>()
    for (const x of items) if (x.b === i) lines.set(x.line, [...(lines.get(x.line) ?? []), x.cell])
    blocks[i].lines = [...lines.keys()].sort((a, b) => a - b).map((k) => lines.get(k)!)
    blocks[i].lost = 0
  }
  for (const i of [...own].reverse()) {
    const n = Math.min(lost, blocks[i].lines.flat().length)
    blocks[i].lost = n
    lost -= n
  }
}
interface Place {
  stanza: number
  from: number
  to: number
  goal: Goal
}
const shape = (lines: Cell[][]) => lines.map((x) => ({ text: x.filter(said).map((y) => letters(y.text)).join(''), size: x.filter(said).length }))
/** Where the stanzas would go if their text were new */
function dealt(s: Score, list: Pass[], blocks: Block[], way: Way): Place[] {
  const { heads, numbered } = readWords(written(blocks), namesOf(s))
  const lines = blocks.map((b) => shape(b.plain ? b.plain.map((x) => toSyllables(x, langOf(b.plain!.join(' '), way))) : b.lines))
  return deal(s, list, lines, { heads, titles: blocks.map((b) => b.title), numbered, under: way.under })
}
/** Decides where the stanzas go: as dealt out by the program, unless the notes say that they stand somewhere else. */
function placed(s: Score, l: Loc, before: Block[], partner: number[], stanzas: Cell[][][], read: ReturnType<typeof readWords>, way: Way): Place[] {
  const list = passes(s, l)
  if (!list.length) return stanzas.map((x, stanza) => ({ stanza, from: 0, to: x.length, goal: 'none' }))
  const fresh = deal(s, list, stanzas.map(shape), { heads: read.heads, titles: read.titles, numbered: read.numbered, under: way.under })
  if (!before.some((b) => b.to !== 'none')) return fresh
  const again = dealt(s, list, before, way)
  if (again.length === before.length && again.every((c, i) => c.stanza === i && keyOf(c.goal) === keyOf(before[i].to))) return fresh

  const out: Place[] = []
  stanzas.forEach((x, stanza) => {
    const b = before[partner[stanza]]
    if (b && b.to !== 'none') out.push({ stanza, from: 0, to: x.length, goal: b.to })
  })
  const at = (g: Goal) => out.find((c) => keyOf(c.goal) === keyOf(g))
  // a chorus that comes again takes the place of the first one if that is gone
  for (const c of out) {
    const { of } = before[partner[c.stanza]]
    if (c.goal === 'same' && of && isNote(of) && !at(of)) c.goal = of
  }
  // later verses move up when one is gone
  const gone = before.flatMap((b) => (isNote(b.to) && !at(b.to) ? [b.to] : []))
  for (const g of gone.sort((a, b) => b.line - a.line)) for (const c of out) if (isNote(c.goal) && c.goal.start === g.start && c.goal.line > g.line) c.goal = { ...c.goal, line: c.goal.line - 1 }
  // new ones go where they are dealt to, on a line that is free
  const taken = new Set(out.map((c) => keyOf(c.goal)))
  const mine = new Set<string>()
  for (const c of fresh) {
    if (out.some((x) => x.stanza === c.stanza && x.from <= c.from && x.to >= c.to)) continue
    let { goal } = c
    while (isNote(goal) && taken.has(keyOf(goal)) && !mine.has(keyOf(goal))) goal = { ...goal, line: goal.line + 1 }
    if (isNote(goal) && goal.line >= way.under) goal = 'text'
    if (isNote(goal)) {
      taken.add(keyOf(goal))
      mine.add(keyOf(goal))
    }
    out.push({ ...c, goal })
  }
  return out.sort((a, b) => a.stanza - b.stanza || a.from - b.from)
}
/** Lets all words find their places again, as if the text were new; how they are split stays. */
export function refit(s: Score, l: Loc, way: Way): void {
  const { text } = openText(s, l)
  const before = readBlocks(s, l).filter((b) => b.plain || b.lines.some((x) => x.some(said)))
  const list = passes(s, l)
  for (const p of list) for (const n of p.notes) for (let v = (n.ev.lyrics?.length ?? 0) - 1; v >= 0; v--) setLyric(s, n.ev.id, v, null)
  s.verses = s.words = undefined
  const names = namesOf(s)
  writeText(s, l, bodyOf(text, names).replace(/(?<=[-‐‑])_+[-‐‑]|_/g, ''), { ...way, pasted: true, split: (i) => !before[i]?.plain })
  s.words = (s.words ?? '') + tailOf(text, names) || undefined
}
/** Sets how many lines of words stand under the notes; the other verses are text after the music. */
export function setLines(s: Score, l: Loc, lines: number, way: Way): void {
  const { text } = openText(s, l)
  const list = passes(s, l)
  const tail = tailOf(text, namesOf(s))
  for (let n = versesOf(s, l); n > lines; n--) {
    const before = readBlocks(s, l)
    const clean = (x: string) => x.replace(/(?<=\p{L})-(?:_-)*(?=\p{L})/gu, '').replace(/_/g, '').replace(/\s+/g, ' ').trim()
    const now = before.map((b): Block => (isNote(b.to) && b.to.line === n - 1 ? { ...(b.title && { title: b.title }), to: 'text', plain: render(b.lines).map(clean), lines: [], lost: 0 } : b))
    writeAll(s, l, now, before, tail)
  }
  while (versesOf(s, l) < lines) {
    const before = readBlocks(s, l)
    const now = before.map((b) => ({ ...b }))
    const taken = new Set(before.map((b) => keyOf(b.to)))
    const put = (i: number, to: Goal) => {
      if (!isNote(to) || taken.has(keyOf(to))) return
      taken.add(keyOf(to))
      const notes = notesOf(list, to.start, to.line)
      const lang = langOf(text, way)
      const items = byMelody(flat([{ lines: now[i].plain!.map((x) => toSyllables(x, lang)) }], i), notes, lang)
      Object.assign(now[i], { to, plain: undefined })
      spread(now, [i], items, Math.max(0, items.length - notes.length))
    }
    // to the part of the song that they belong to
    for (const c of dealt(s, list, before, { ...way, under: lines })) if (before[c.stanza].to === 'text' && !c.from) put(c.stanza, c.goal)
    const i = now.findIndex((b) => b.to === 'text')
    if (!now.some((b, k) => b.to !== before[k].to)) {
      if (i < 0) break
      const last = before.findLast((b) => isNote(b.to) && b.to.line === versesOf(s, l) - 1)?.to
      put(i, { start: last && isNote(last) ? last.start : list[0].start, line: versesOf(s, l) })
    }
    writeAll(s, l, now, before, tail)
  }
}

/* ---- on the notes ---- */

/** The word that a note is sung with, also if it is written only on another line */
export function wordAt(s: Score, l: Loc, ev: string, line: number): Syllable | undefined {
  const list = passes(s, l)
  const start = list.find((p) => notesOf(list, p.start, line).some((n) => n.ev.id === ev))?.start
  if (start === undefined) return
  const { notes, cells } = cellsOf(s, list, start, line)
  return cells[notes.findIndex((n) => n.ev.id === ev)] ?? undefined
}
/**
 * Changes the row of syllables and signs at a note; everything after it in this verse moves along. Words that have no note any
 * more stay in the text. Returns false if the note is not sung with this line of words.
 */
export function changeAt(s: Score, l: Loc, ev: string, line: number, change: (row: Cell[], at: number, size: number) => boolean): boolean {
  const list = passes(s, l)
  const start = list.find((p) => notesOf(list, p.start, line).some((n) => n.ev.id === ev))?.start
  if (start === undefined) return false
  const { notes, cells } = cellsOf(s, list, start, line)
  const before = readBlocks(s, l)
  const now = before.map((b) => ({ ...b, lines: b.lines.map((x) => [...x]) }))
  const to = { start, line }
  let own = now.flatMap((b, i) => (keyOf(b.to) === keyOf(to) ? [i] : []))
  if (!own.length) {
    now.push({ lines: [[]], to, lost: 0 })
    own = [now.length - 1]
  }
  const items = own.flatMap((i) => flat([now[i]], i))
  const lost = now[own[own.length - 1]].lost
  const lostItems = lost ? items.splice(-lost) : []
  const home = items[items.length - 1] ?? { b: own[0], line: 0 }
  // the row as the notes have it, with what has no note behind it
  const row: Cell[] = [...cells, ...lostItems.map((x) => x.cell)]
  const places = row.map((_, i) => items[i] ?? lostItems[i - cells.length] ?? home)
  const at = notes.findIndex((n) => n.ev.id === ev)
  const old = [...row]
  if (!change(row, at, notes.length)) return false
  joinUp(row)
  const by = row.length - old.length
  const out = row.map((cell, i): Item => {
    // what is added belongs to the line of the word that was there
    const p = i < at ? places[i] : places[Math.max(Math.min(at, places.length - 1), Math.min(i - by, places.length - 1))]
    return { cell, b: p?.b ?? own[0], line: p?.line ?? 0 }
  })
  const end = Math.max(out.findLastIndex((x) => said(x.cell)) + 1, 0)
  spread(now, own, out.slice(0, end), Math.max(0, end - notes.length))
  writeAll(s, l, now.filter((b) => b.plain || b.lines.some((x) => x.length)), before, tailOf((s.words ?? '').replaceAll(LOST, ''), namesOf(s)))
  return true
}
/** Moves the words from a note on by one note. Earlier is possible only where a note before them is free. */
export const shiftWords = (s: Score, l: Loc, ev: string, line: number, dir: 1 | -1): boolean =>
  changeAt(s, l, ev, line, (row, at) => {
    if (dir > 0) return said(row[at]) && !!row.splice(at, 0, null)
    const free = said(row[at]) ? at - 1 : at
    return free >= 0 && !said(row[free]) && row.slice(free).some(said) && !!row.splice(free, 1)
  })
/** Takes a syllable out; those after it move up. */
export const dropAt = (s: Score, l: Loc, ev: string, line: number): boolean =>
  changeAt(s, l, ev, line, (row, at) => {
    const [x] = row.splice(at, 1)
    if (!said(x)) return false
    // the word ends with the syllable before
    const k = x.syl === 'end' ? row.slice(0, at).findLastIndex(said) : -1
    if (k >= 0) row[k] = { ...row[k]!, syl: 'single' }
    return true
  })
/** Puts syllables and signs on the notes from one on, in the place of what is there or before it. Returns how many had a note. */
export function putAt(s: Score, l: Loc, ev: string, line: number, cells: (Syllable | null)[], insert: boolean): number {
  let n = 0
  changeAt(s, l, ev, line, (row, at, size) => {
    n = insert ? cells.length : Math.min(cells.length, size - at)
    row.splice(at, insert && said(row[at]) ? 0 : n, ...cells.slice(0, n))
    return true
  })
  return n
}
