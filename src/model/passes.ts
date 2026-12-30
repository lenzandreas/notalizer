/** The song in the order it is sung: which notes come when, and which line of words belongs to them then. */
import { said, singable, type Slot } from './lyrics'
import { measureLen } from './score'
import { playOrder } from './timeline'
import type { Loc, Score } from './types'

/** A note at one of the times that it is sung, with the line of words it has then */
export interface Time extends Slot {
  line: number
}
/** A stretch of the song, once through. When it comes again, it has the next line of words. */
interface Pass {
  /** Its first bar, the same each time it comes */
  start: number
  /** Its bars in order, with the ending that is played this time */
  bars: number[]
  /** The line of words, counted from 0 */
  line: number
  /** The notes to sing, also those before the first bar line that lead into it */
  notes: Slot[]
}

/** Whether something new begins with this bar */
function opens(s: Score, m: number): boolean {
  const [info, before] = [s.measures[m], s.measures[m - 1]]
  // endings belong to what they end
  if (!before || info.volta) return !before
  return !!(info.section || info.repeatStart || info.jump === 'segno' || info.jump === 'coda' || before.repeatEnd || before.volta || before.jump === 'fine' || /^d[cs]/.test(before.jump ?? ''))
}
/** How long the upbeat is that the song begins with, also if its bar is filled up with rests */
function opening(s: Score, first: Slot | undefined): number {
  if (!first || first.pos.m > 0) return 0
  const len = measureLen(s, 0)
  return s.measures[0].length ? len : first.pos.tick >= len / 2 ? len - first.pos.tick : 0
}
/** How many notes at the end begin so long before the bar line */
function lastNotes(s: Score, notes: Slot[], ticks: number): number {
  const m = notes[notes.length - 1]?.pos.m
  const i = ticks ? notes.findIndex((x) => x.pos.m === m && x.pos.tick === measureLen(s, m) - ticks) : -1
  return i > 0 ? notes.length - i : 0
}
/** How many notes at the end lead over to what follows: a few short ones after a rest or a long note, or as the song begins */
function upbeat(s: Score, notes: Slot[], first: number): number {
  const k = lastNotes(s, notes, first)
  if (k && (notes[notes.length - k].rest || notes[notes.length - k - 1].len > notes[notes.length - k].len)) return k
  const m = notes[notes.length - 1]?.pos.m
  for (let n = 1; n <= 3 && n < notes.length; n++) {
    const [x, before] = [notes[notes.length - n], notes[notes.length - n - 1]]
    if (x.pos.m !== m || x.pos.tick < measureLen(s, m) / 2) break
    if (x.rest || before.len >= Math.max(1.5, 2 * x.len)) return n
  }
  return 0
}
/** Everything that is sung, in playing order. */
function inOrder(s: Score, l: Loc): Pass[] {
  const byBar = new Map<number, Slot[]>()
  const every = singable(s, l)
  const lead = opening(s, every[0])
  for (const x of every) byBar.set(x.pos.m, [...(byBar.get(x.pos.m) ?? []), x])
  const all: Pass[] = []
  let last = -1
  for (const m of playOrder(s)) {
    if (last < 0 || opens(s, m) || (m !== last + 1 && !s.measures[m].volta)) all.push({ start: m, bars: [], line: 0, notes: [] })
    const now = all[all.length - 1]
    now.bars.push(m)
    now.notes.push(...(byBar.get(m) ?? []))
    last = m
  }
  // bars that are left out, as an ending without a repeat, keep their words too
  const played = new Set(all.flatMap((p) => p.bars))
  let gap: Pass | undefined
  for (let m = 0; m < s.measures.length; m++) {
    if (played.has(m) || !byBar.has(m)) {
      if (played.has(m)) gap = undefined
      continue
    }
    if (gap) gap.bars.push(m)
    else {
      gap = { start: m, bars: [m], line: 0, notes: [] }
      all.splice(all.findIndex((p) => p.bars.some((x) => x < m && x >= m - 1)) + 1 || all.length, 0, gap)
    }
    gap.notes.push(...byBar.get(m)!)
  }
  // an upbeat at the beginning belongs to the bars after it, also when the song begins again
  if (lead && !(s.measures[0].section && s.measures[1]?.section))
    for (let i = all.length - 2; i >= 0; i--) {
      if (all[i].start !== 0 || all[i].bars.length !== 1 || all[i + 1].start !== 1) continue
      all[i + 1].bars.unshift(0)
      all[i + 1].notes.unshift(...all[i].notes)
      all.splice(i, 1)
    }
  const times = new Map<number, number>()
  for (const p of all) {
    p.line = times.get(p.start) ?? 0
    times.set(p.start, p.line + 1)
  }
  const leading = new Set<number>()
  const counts = all.map((p, i) => {
    const next = all[i + 1]
    const end = p.bars[p.bars.length - 1]
    const n = (next ? next.notes[0]?.pos.tick === 0 : leading.has(end)) ? upbeat(s, p.notes, lead) : 0
    if (n) leading.add(end)
    return n
  })
  const ticks = (p: Pass, n: number) => measureLen(s, p.notes[p.notes.length - n].pos.m) - p.notes[p.notes.length - n].pos.tick
  // what has an upbeat one time has it each time
  all.forEach((p, i) => {
    const next = all[i + 1]
    if (counts[i] || next?.notes[0]?.pos.tick !== 0) return
    const k = all.findIndex((x, j) => x.start === next.start && counts[j - 1])
    if (k > 0) counts[i] = lastNotes(s, p.notes, ticks(all[k - 1], counts[k - 1]))
  })
  const cut = all.map((p, i) => (counts[i] ? p.notes.slice(-counts[i]) : []))
  all.forEach((p, i) => {
    if (counts[i]) p.notes = p.notes.slice(0, -counts[i])
  })
  cut.forEach((notes, i) => {
    if (all[i + 1]) all[i + 1].notes = [...notes, ...all[i + 1].notes]
  })
  return all.filter((p) => p.notes.length)
}
/** A stretch in the rolled out melody */
export interface Stretch extends Omit<Pass, 'notes'> {
  notes: Time[]
  /** The place of its first note in the whole row, and the place behind its last one */
  from: number
  to: number
  /** How often the whole melody was there before: each verse under the notes goes through it once */
  round: number
}
/** Lines of words that are possible under a note */
export const MAX_VERSES = 20
/** The melody with all its repeats and endings, one stretch after the other, as often as there are verses. */
export function rollOut(s: Score, l: Loc, verses: number): Stretch[] {
  const once = inOrder(s, l)
  // how many lines each time through the melody needs
  const times = new Map<number, number>()
  for (const p of once) times.set(p.start, Math.max(times.get(p.start) ?? 0, p.line + 1))
  // a note that leads into several parts can have the same line in two of them; then it takes one that is free
  const taken = new Map<string, Set<number>>()
  const own = (ev: string, line: number) => {
    const lines = taken.get(ev) ?? new Set()
    if (lines.has(line)) for (line = 0; lines.has(line); ) line++
    taken.set(ev, lines.add(line))
    return line
  }
  let to = 0
  return Array.from({ length: verses }, (_, round) =>
    once.map((p) => {
      const line = p.line + round * times.get(p.start)!
      const from = to
      to += p.notes.length
      return { ...p, line, round, from, to, notes: p.notes.map((n) => ({ ...n, line: own(n.ev.id, line) })) }
    }),
  ).flat()
}
/** How many verses stand under the notes: as many as someone wants, or more if there are so many lines of words */
export function versesOf(s: Score, l: Loc): number {
  const times = new Map<string, { sung: number; words: number }>()
  for (const { ev } of rollOut(s, l, 1).flatMap((p) => p.notes)) times.set(ev.id, { sung: (times.get(ev.id)?.sung ?? 0) + 1, words: ev.lyrics?.filter(said).length ?? 0 })
  return Math.min(MAX_VERSES, Math.max(s.settings.verses ?? 1, ...[...times.values()].map((x) => Math.ceil(x.words / x.sung))))
}
