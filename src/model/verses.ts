/** Songs with several verses: deals a text out to the notes in the order they are sung, and keeps further verses as text. */
import { setLyric } from './edit'
import { countWords, fitWords, kindOf, singable, sung, versesOf, wordsAt, type Kind, type Slot, type Sung } from './lyrics'
import { lineNotes, notesOf, passes, type Pass } from './passes'
import { iterVoice } from './score'
import { heard, relay, spansOf, tokens, type Heard } from './relay'
import { languageOf, type Lang } from './syllables'
import type { Loc, Score, Syllable } from './types'

/** Lines of a stanza that are sung together */
export interface Chunk {
  stanza: number
  /** The same as `words`, to be read */
  text: string[]
  words: Sung[]
  /** The lines as they were typed */
  raw: string[]
  to: Goal
  /** Where these words are now */
  from?: Goal
}
/** A line under the notes from a bar on, the text after the music, or nowhere because these words are there already or not wanted */
export type Goal = { start: number; line: number } | 'text' | 'same' | 'none'
interface Line {
  text: string
  raw?: string
  words: Sung[]
  stanza: number
  /** The first line of its stanza */
  first: boolean
}
export const letters = (text: string[]) => text.join('').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
/** Words with their syllables put together again */
export const joined = (list: Syllable[]): string => list.map((x) => x.text + (x.syl === 'begin' || x.syl === 'middle' ? '' : ' ')).join('').trim()

/** Notes that want a syllable of their own */
const room = (notes: Slot[]) => notes.filter((n) => n.slur < 1).length
/** How badly so many syllables suit the notes */
const misfit = (words: number, notes: number) => (words > notes ? 3 * (words / notes - 1) : 1 - words / notes)
/** Notes without words: seldom wanted at first, usual for a chorus when further verses are dealt out */
const SKIP = { first: 1.5, later: 0.5 }
const LEFT = 0.3
const CUT = 2
/**
 * Finds the lines for each stretch of the song. Words and notes come in the same order; stanzas stay whole if they can, and
 * the headings of the text agree with the names in the score. Returns where the lines of each stretch end.
 */
function match(lines: Line[], list: Pass[], kinds: (p: Pass) => Kind | undefined, heads: (Kind | undefined)[], apart: boolean, skip: number): number[] {
  const [N, P] = [lines.length, list.length]
  const sums = [0]
  for (const l of lines) sums.push(sums[sums.length - 1] + l.words.length)
  const cut = (i: number) => (i === 0 || i === N || lines[i].first ? 0 : CUT)
  // cost[p][i]: the first p stretches have the first i lines
  const cost = Array.from({ length: P + 1 }, () => Array<number>(N + 1).fill(Infinity))
  const from = Array.from({ length: P + 1 }, () => Array<number>(N + 1).fill(0))
  cost[0][0] = 0
  for (let p = 0; p < P; p++) {
    const notes = Math.max(1, room(list[p].notes))
    const kind = kinds(list[p])
    for (let i = 0; i <= N; i++) {
      if (cost[p][i] === Infinity) continue
      const put = (j: number, c: number) => {
        if (cost[p][i] + c < cost[p + 1][j]) [cost[p + 1][j], from[p + 1][j]] = [cost[p][i] + c, i]
      }
      // the first time through has words before the second
      put(i, skip + (P - p) * 0.01)
      let c = 0
      for (let j = i + 1; j <= N; j++) {
        const { stanza, first } = lines[j - 1]
        if (first && j - 1 > i) c += apart ? 3 : 0.15
        if ((first || j - 1 === i) && kind && heads[stanza]) c += kind === heads[stanza] ? -0.6 : 2.5
        const words = sums[j] - sums[i]
        put(j, c + cut(j) + misfit(words, notes))
        if (words > notes * 4) break
      }
    }
  }
  // the rest of a stanza should not stay behind
  const later = (i: number) => new Set(lines.slice(i).map((l) => l.stanza)).size * LEFT + cut(i)
  // at first something goes under the notes, even if it suits them badly
  let end = skip === SKIP.first ? 1 : 0
  for (let i = end; i <= N; i++) if (cost[P][i] + later(i) < cost[P][end] + later(end)) end = i
  const out: number[] = []
  for (let p = P; p > 0; p--) {
    out.unshift(end)
    end = from[p][end]
  }
  return out
}
/**
 * Deals the stanzas out in playing order. What is left begins again from the start on the next line, as further verses do.
 * At most `under` lines go under the notes; the others are text.
 */
export function deal(s: Score, list: Pass[], stanzas: { text: string; raw?: string; words: Sung[] }[][], o: { heads?: (Kind | undefined)[]; numbered?: boolean; under: number }): Chunk[] {
  let lines = stanzas.flatMap((x, stanza) => x.map((l, i): Line => ({ ...l, stanza, first: !i })))
  // what comes twice is a chorus
  const all = stanzas.map((x) => letters(x.map((l) => l.text)))
  const heads = stanzas.map((_, i) => o.heads?.[i] ?? (all.indexOf(all[i]) !== all.lastIndexOf(all[i]) ? 'chorus' : undefined))
  const kinds = (p: Pass) => kindOf(s.measures[p.start].section ?? (p.bars[0] !== p.start ? s.measures[p.bars[0]].section : undefined))
  const out: Chunk[] = []
  const next = new Map<number, number>()
  const seen = new Map<string, number>()
  const add = (part: Line[], to: (text: string) => Goal) => {
    for (let i = 0; i < part.length; ) {
      let j = i + 1
      while (j < part.length && !part[j].first) j++
      const text = part.slice(i, j).map((l) => l.text)
      out.push({ stanza: part[i].stanza, text, words: part.slice(i, j).flatMap((l) => l.words), raw: part.slice(i, j).map((l) => l.raw ?? l.text), to: to(letters(text)) })
      i = j
    }
  }
  let round = list
  while (lines.length && round.length) {
    const ends = match(lines, round, kinds, heads, !!o.numbered, round === list ? SKIP.first : SKIP.later)
    round.forEach((p, k) => {
      const part = lines.slice(ends[k - 1] ?? 0, ends[k])
      if (!part.length) return
      const line = round === list ? p.line : (next.get(p.start) ?? 0)
      let used = false
      const ownEnding = p.bars.some((m) => s.measures[m].volta)
      add(part, (text) => {
        if (seen.get(`${p.start}.${text}`) !== undefined && !(round === list && ownEnding)) return 'same'
        seen.set(`${p.start}.${text}`, line)
        if (line >= o.under) return 'text'
        used = true
        return { start: p.start, line }
      })
      if (used) next.set(p.start, Math.max(next.get(p.start) ?? 0, line + 1))
    })
    const done = ends[ends.length - 1]
    if (!done) break
    lines = lines.slice(done)
    // further verses go under each stretch once, and to its last ending
    round = [...new Set(list.map((p) => p.start))].map((start) => list.findLast((p) => p.start === start)!)
  }
  add(lines, () => 'text')
  return out.sort((a, b) => a.stanza - b.stanza)
}
export const keyOf = (g: Goal): string => (typeof g === 'string' ? g : `${g.start}.${g.line}`)
/**
 * Puts the words where they were dealt to; returns how many syllables had no room. With the text as it was before, words
 * that are still the same stay on their notes, and what is no longer in the text goes.
 */
export function layWords(s: Score, list: Pass[], chunks: Chunk[], o: { lang?: Lang; count?: boolean; append?: boolean; was?: { raw: string[]; to: Goal }[] } = {}): number {
  let left = 0
  const goals = new Map<string, { start: number; line: number; chunks: Chunk[] }>()
  for (const c of chunks) {
    if (typeof c.to === 'string') continue
    const key = keyOf(c.to)
    goals.set(key, { ...c.to, chunks: [...(goals.get(key)?.chunks ?? []), c] })
  }
  const old = new Map<string, Heard & { before: string[] }>()
  for (const { raw, to } of o.was ?? []) {
    if (typeof to === 'string') continue
    const x = old.get(keyOf(to)) ?? { ...heard(s, list, to.start, to.line), before: [] }
    x.before.push(...raw.flatMap(tokens))
    old.set(keyOf(to), x)
  }
  const fit = (notes: Slot[], words: Sung[]) => (o.count ? countWords(notes, words) : fitWords(notes, words, o.lang))
  const put = (n: Slot, line: number, x: Syllable | null) => {
    if (JSON.stringify(n.ev.lyrics?.[line] ?? null) !== JSON.stringify(x)) setLyric(s, n.ev.id, line, x)
  }
  const laid: { start: number; got: Map<string, Syllable | undefined> }[] = []
  const rows = [...goals.values()].sort((a, b) => a.line - b.line).map(({ start, line, chunks: own }) => {
    const notes = notesOf(list, start, line)
    const words = own.flatMap((c) => c.words)
    const from = new Set(own.map((c) => c.from && keyOf(c.from)))
    const before = from.size === 1 ? old.get([...from][0] ?? '') : undefined
    const kept = before && relay(before, before.before, notes, own.flatMap((c) => c.raw.flatMap(tokens)), words, fit)
    if (kept) left += kept.left
    if (kept) return { start, line, notes, got: kept.got }
    const r = wordsAt(words, fit(notes, words))
    left += r.left
    return { start, line, notes, got: notes.map((_, i) => r.by.get(i)) }
  })
  for (const { to } of o.was ?? []) if (typeof to === 'object' && !goals.has(keyOf(to))) for (const n of old.get(keyOf(to))!.notes) put(n, to.line, null)
  for (const { start, line, notes, got: row } of rows) {
    const got = new Map(notes.map((n, i) => [n.ev.id, row[i]]))
    // the same words as in another line are written once: the stretch itself and its endings each by themselves
    const lean = new Map(got)
    for (const span of spansOf(s, notes)) {
      const ids = span.map((i) => notes[i].ev.id)
      if (laid.some((x) => x.start === start && ids.every((id) => x.got.has(id) && x.got.get(id)?.text === got.get(id)?.text))) ids.forEach((id) => lean.set(id, undefined))
    }
    laid.push({ start, got })
    for (const n of notes) put(n, line, lean.get(n.ev.id) ?? null)
  }
  const text = chunks.filter((c) => c.to === 'text').map((c) => c.text.join('\n'))
  if (o.was || text.length) s.verses = o.append ? [...(s.verses ?? []), ...text] : text.length ? text : undefined
  return left
}

/** The voice that has the words */
export function voiceWithWords(s: Score): Loc | undefined {
  for (let part = 0; part < s.parts.length; part++)
    for (let staff = 0; staff < s.parts[part].clefs.length; staff++)
      for (let voice = 0; voice < 2; voice++) {
        const l = { part, staff, voice }
        for (const { ev } of iterVoice(s, l)) if (ev.lyrics?.some(Boolean)) return l
      }
}
/** Divides words into lines: after a sentence, and at rests */
export function inLines(row: { x?: Syllable | null; rest: number }[]): Syllable[][] {
  const lines: Syllable[][] = [[]]
  for (const { x, rest } of row) {
    let now = lines[lines.length - 1]
    const last = now[now.length - 1]
    const whole = !last || last.syl === 'single' || last.syl === 'end'
    if (last && whole && ((rest && now.length > 3) || (/[.!?;:…]\W*$/.test(last.text) && now.length > 2) || (/[,–—]\W*$/.test(last.text) && now.length > 4))) lines.push((now = []))
    if (x?.text) now.push(x)
  }
  return lines.filter((l) => l.length)
}
/** A verse under the notes as lines of text */
export const verseText = (s: Score, l: Loc, line: number): string => inLines(lineNotes(s, l, line).map((n) => ({ x: n.ev.lyrics?.[line], rest: n.rest }))).map(joined).filter(Boolean).join('\n')
/** Takes the last verse from under the notes and puts it before the ones after the music. */
export function verseToText(s: Score): void {
  const l = voiceWithWords(s)
  if (!l) return
  const line = versesOf(s, l) - 1
  const text = verseText(s, l, line)
  for (const { ev } of iterVoice(s, l)) if (ev.lyrics && ev.lyrics.length > line) setLyric(s, ev.id, line, null)
  if (text) s.verses = [text, ...(s.verses ?? [])]
}
/** Puts the first verse after the music under the notes, below the others. Returns how many syllables had no room. */
export function verseToNotes(s: Score): number {
  const l = voiceWithWords(s) ?? { part: 0, staff: 0, voice: 0 }
  const [text, ...rest] = s.verses ?? []
  if (!text || !singable(s, l).length) return 0
  const line = versesOf(s, l)
  const list = passes(s, l)
  // where the verse before it stands
  const start = (list.find((p) => p.notes.some((n) => n.ev.lyrics?.[line - 1]?.text)) ?? list[0]).start
  const lang = languageOf(text) ?? languageOf(line ? verseText(s, l, 0) : '') ?? 'en'
  const left = layWords(s, list, [{ stanza: 0, text: [], words: sung(text.split('\n'), lang), raw: [], to: { start, line } }], { lang })
  s.verses = rest.length ? rest : undefined
  return left
}

/**
 * Moves words by one note from a note on: later makes room for a held or a new syllable, earlier closes such a gap.
 * The next note without a word or the end of the phrase takes up the difference, so words further on stay where they are.
 * If all notes have words, the last one has no room any more and is returned. Nothing is returned if nothing can move.
 */
export function shiftWords(s: Score, l: Loc, from: string, line: number, dir: 1 | -1): { lost?: string } | undefined {
  const notes = lineNotes(s, l, line)
  let k = notes.findIndex((n) => n.ev.id === from)
  if (k < 0) return
  const words = notes.map(({ ev }) => ev.lyrics?.[line] ?? null)
  let lost: string | undefined
  if (dir > 0) {
    if (!words[k]) return
    const gap = words.indexOf(null, k)
    const [out] = words.splice(gap < 0 ? words.length - 1 : gap, 1)
    lost = out?.text
    words.splice(k, 0, null)
  } else {
    if (words[k]) k--
    if (k < 0 || words[k] || !words[k + 1]) return
    let end = k + 1
    while (words[end + 1] && !notes[end + 1].rest) end++
    words.splice(k, 1)
    words.splice(end, 0, null)
  }
  notes.forEach(({ ev }, i) => {
    if (JSON.stringify(ev.lyrics?.[line] ?? null) !== JSON.stringify(words[i])) setLyric(s, ev.id, line, words[i])
  })
  return { ...(lost && { lost }) }
}
/** The next note to sing after one with its line of words, in playing order, or the one before */
export function nextSung(s: Score, l: Loc, ev: string, line: number, dir: 1 | -1, skip: (id: string) => boolean = () => false): { ev: string; line: number } | undefined {
  const list = passes(s, l)
  // a chorus that has its words is sung with them again
  const again = (p: Pass) => p.line > 0 && kindOf(s.measures[p.start].section) === 'chorus' && !p.notes.some((n) => n.ev.lyrics?.[p.line]) && notesOf(list, p.start, 0).some((n) => n.ev.lyrics?.[0])
  const path = list.flatMap((p) => (again(p) ? [] : p.notes.map((n) => ({ ev: n.ev.id, line: p.line }))))
  let i = path.findIndex((x) => x.ev === ev && x.line === line)
  const way = i < 0 ? lineNotes(s, l, line).map((n) => ({ ev: n.ev.id, line })) : path
  if (i < 0) i = way.findIndex((x) => x.ev === ev)
  if (i < 0) return
  do i += dir
  while (way[i] && skip(way[i].ev))
  return way[i]
}
/** The line of words that belongs to a note: that of its ending, otherwise the first */
export const lineAt = (s: Score, m: number): number => (s.measures[m].volta?.[0] ?? 1) - 1
/** The verses after the music with their numbers */
export function furtherVerses(s: Score): { no: number; lines: string[] }[] {
  const l = s.verses?.length ? voiceWithWords(s) : undefined
  const before = l ? versesOf(s, l) : 0
  return (s.verses ?? []).map((v, i) => ({ no: before + i + 1, lines: v.split('\n').filter((x) => x.trim()) })).filter((v) => v.lines.length)
}
