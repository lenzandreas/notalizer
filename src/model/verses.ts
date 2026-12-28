/** Songs with several verses: deals a text out to the notes in the order they are sung, and keeps further verses as text. */
import { kindOf, nameOf, versesOf, type Kind, type Slot } from './lyrics'
import { lineNotes, notesOf, passes, type Pass } from './passes'
import { iterVoice } from './score'
import type { Loc, Score } from './types'

/** Lines of a stanza that are sung together */
export interface Chunk {
  stanza: number
  /** Its lines, counted from the first of the stanza */
  from: number
  to: number
  goal: Goal
}
/** A line under the notes from a bar on, the text after the music, or nowhere because these words are there already or not wanted */
export type Goal = { start: number; line: number } | 'text' | 'same' | 'none'
export const keyOf = (g: Goal): string => (typeof g === 'string' ? g : `${g.start}.${g.line}`)
interface Line {
  /** Its letters */
  text: string
  /** How many syllables */
  size: number
  stanza: number
  no: number
  /** The first line of its stanza */
  first: boolean
}
/** Notes that want a syllable of their own */
const room = (notes: Slot[]) => notes.filter((n) => n.slur < 1).length
/** How badly so many syllables suit the notes */
const misfit = (words: number, notes: number) => (words > notes ? 3 * (words / notes - 1) : 1 - words / notes)
/** Notes without words: seldom wanted at first, usual for a chorus when further verses are dealt out */
const SKIP = { first: 1.5, later: 0.5 }
const LEFT = 0.3
/** The words begin where the song does, even if they would suit a later stretch better */
const LATE = 4
/** Stretches that are played and not sung */
const PLAYED = /^(intro|prelud|vorspiel|einleitung|instrumental|solo|interlud|zwischenspiel|riff|break)/
const CUT = 2
/** How much it matters that the last words leave notes free */
const OPEN = 0.5
/**
 * Finds the lines for each stretch of the song. Words and notes come in the same order; stanzas stay whole if they can, and
 * the headings of the text agree with the names in the score. Returns where the lines of each stretch end.
 */
function match(lines: Line[], list: Pass[], suits: (p: Pass, stanza: number) => number, apart: boolean, skip: (p: Pass, i: number) => number, some: boolean): number[] {
  const [N, P] = [lines.length, list.length]
  const sums = [0]
  for (const l of lines) sums.push(sums[sums.length - 1] + l.size)
  const cut = (i: number) => (i === 0 || i === N || lines[i].first ? 0 : CUT)
  // cost[p][i]: the first p stretches have the first i lines
  const cost = Array.from({ length: P + 1 }, () => Array<number>(N + 1).fill(Infinity))
  const from = Array.from({ length: P + 1 }, () => Array<number>(N + 1).fill(0))
  cost[0][0] = 0
  for (let p = 0; p < P; p++) {
    const notes = Math.max(1, room(list[p].notes))
    for (let i = 0; i <= N; i++) {
      if (cost[p][i] === Infinity) continue
      const put = (j: number, c: number) => {
        if (cost[p][i] + c < cost[p + 1][j]) [cost[p + 1][j], from[p + 1][j]] = [cost[p][i] + c, i]
      }
      // the first time through has words before the second, and nothing is left out before the last words
      put(i, skip(list[p], i) + (P - p) * 0.01 + (i < N ? 0.1 : 0))
      let c = 0
      for (let j = i + 1; j <= N; j++) {
        const { stanza, first } = lines[j - 1]
        if (first && j - 1 > i) c += apart ? 3 : 0.15
        if (first || j - 1 === i) c += suits(list[p], stanza)
        const words = sums[j] - sums[i]
        // the text may go on after its last line
        put(j, c + cut(j) + misfit(words, notes) * (j === N && words < notes ? OPEN : 1))
        if (words > notes * 4) break
      }
    }
  }
  // the rest of a stanza should not stay behind
  const later = (i: number) => new Set(lines.slice(i).map((l) => l.stanza)).size * LEFT + cut(i)
  // at first something goes under the notes, even if it suits them badly
  let end = some ? 1 : 0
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
export function deal(s: Score, list: Pass[], stanzas: { text: string; size: number }[][], o: { heads?: (Kind | undefined)[]; titles?: (string | undefined)[]; numbered?: boolean; under: number }): Chunk[] {
  let lines = stanzas.flatMap((x, stanza) => x.map((l, no): Line => ({ ...l, stanza, no, first: !no })))
  // what comes twice is a chorus
  const all = stanzas.map((x) => x.map((l) => l.text).join(''))
  const heads = stanzas.map((_, i) => o.heads?.[i] ?? (all.indexOf(all[i]) !== all.lastIndexOf(all[i]) ? 'chorus' : undefined))
  const section = (p: Pass) => s.measures[p.start].section ?? (p.bars[0] !== p.start ? s.measures[p.bars[0]].section : undefined)
  const names = new Set(list.map(section).filter((x) => x !== undefined).map(nameOf))
  const suits = (p: Pass, i: number) => {
    const [name, title] = [section(p), o.titles?.[i]]
    if (name && PLAYED.test(nameOf(name)) && !(title && nameOf(title) === nameOf(name))) return 2.5
    if (title && names.has(nameOf(title))) return name && nameOf(name) === nameOf(title) ? -1 : 2.5
    const kind = kindOf(name)
    return kind && heads[i] ? (kind === heads[i] ? -0.6 : 2.5) : 0
  }
  const skip = (p: Pass, i: number) => {
    const name = section(p)
    if (name && PLAYED.test(nameOf(name))) return 0.2
    if (i || suits(p, 0) > 0) return SKIP.first
    // a few notes that lead in
    const size = stanzas[0].reduce((n, l) => n + l.size, 0)
    return !name && room(p.notes) <= 12 && room(p.notes) * 3 < size ? SKIP.first : LATE
  }
  const out: Chunk[] = []
  const next = new Map<number, number>()
  const seen = new Map<string, number>()
  const add = (part: Line[], to: (text: string) => Goal) => {
    for (let i = 0; i < part.length; ) {
      let j = i + 1
      while (j < part.length && !part[j].first) j++
      out.push({ stanza: part[i].stanza, from: part[i].no, to: part[j - 1].no + 1, goal: to(part.slice(i, j).map((l) => l.text).join('')) })
      i = j
    }
  }
  let round = list
  while (lines.length && round.length) {
    const ends = match(lines, round, suits, !!o.numbered, round === list ? skip : () => SKIP.later, round === list)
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
  // words that are written once stand on the first line, also if a later time through suits them better
  for (const start of new Set(out.flatMap((c) => (typeof c.goal === 'object' ? [c.goal.start] : [])))) {
    const own = out.flatMap((c) => (typeof c.goal === 'object' && c.goal.start === start ? [c.goal] : []))
    const lines = [...new Set(own.map((g) => g.line))].sort((a, b) => a - b)
    for (const g of own) g.line = lines.indexOf(g.line)
  }
  return out.sort((a, b) => a.stanza - b.stanza || a.from - b.from)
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
/** The line of words that a note is sung with: the given one if there is such a time through, otherwise that of its ending */
export function sungLine(s: Score, l: Loc, ev: string, line: number): number {
  const list = passes(s, l)
  const has = (p: Pass) => p.notes.some((n) => n.ev.id === ev)
  const own = list.filter(has)
  const moved = own[0]?.notes.find((n) => n.ev.id === ev)?.moved
  if (moved?.from === line && !own.some((p) => p.line === line)) return moved.to
  return !own.length || own.some((p) => notesOf(list, p.start, line).some((n) => n.ev.id === ev)) ? line : own[0].line
}
/** The line of words that belongs to a note: that of its ending, otherwise the first */
export const lineAt = (s: Score, m: number): number => (s.measures[m].volta?.[0] ?? 1) - 1
/** The verses after the music with their numbers */
export function furtherVerses(s: Score): { no: number; lines: string[] }[] {
  const l = s.verses?.length ? voiceWithWords(s) : undefined
  const before = l ? versesOf(s, l) : 0
  return (s.verses ?? []).map((v, i) => ({ no: before + i + 1, lines: v.split('\n').filter((x) => x.trim()) })).filter((v) => v.lines.length)
}
