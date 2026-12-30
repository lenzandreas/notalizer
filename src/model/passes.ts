/** The song in the order it is sung: which notes come when, and which line of words belongs to them then. */
import { singable, type Slot } from './lyrics'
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
  /** How often the whole melody was there before: it starts again if there are more words */
  round: number
}
/** Lines of words that are possible under a note */
export const MAX_VERSES = 20
/**
 * The melody with all its repeats and endings, one stretch after the other. Behind its end it starts again from the beginning,
 * until there are so many notes, and so many lines of words under each.
 */
export function rollOut(s: Score, l: Loc, notes: number, lines: number): Stretch[] {
  const once = inOrder(s, l)
  const size = once.reduce((n, p) => n + p.notes.length, 0)
  if (!size) return []
  // how many lines each time through the melody needs
  const times = new Map<number, number>()
  for (const p of once) times.set(p.start, Math.max(times.get(p.start) ?? 0, p.line + 1))
  const rounds = Math.min(Math.ceil(MAX_VERSES / Math.max(...times.values())), Math.max(1, Math.ceil(notes / size), Math.ceil(lines / Math.min(...times.values()))))
  // a note that leads into several parts can have the same line in two of them; then it takes one that is free
  const taken = new Map<string, Set<number>>()
  const own = (ev: string, line: number) => {
    const lines = taken.get(ev) ?? new Set()
    if (lines.has(line)) for (line = 0; lines.has(line); ) line++
    taken.set(ev, lines.add(line))
    return line
  }
  let to = 0
  return Array.from({ length: rounds }, (_, round) =>
    once.map((p) => {
      const line = p.line + round * times.get(p.start)!
      const from = to
      to += p.notes.length
      return { ...p, line, round, from, to, notes: p.notes.map((n) => ({ ...n, line: own(n.ev.id, line) })) }
    }),
  ).flat()
}
/** Which verse it is when a part comes for the `time`th time, counted from 0. A line that is repeated within a verse is none of its own. */
const verseOf = (start: number, time: number, within: string[]): number =>
  Array.from({ length: time + 1 }, (_, i) => i).filter((i) => !within.includes(`${start}.${i}`)).length
/** The verses to which the stretches of a melody belong, counted from 1 */
export function versesIn(list: Stretch[], within: string[]): number[] {
  return list.map((p) => {
    const once = list.filter((q) => q.start === p.start && !q.round).length
    return p.round * verseOf(p.start, once - 1, within) + verseOf(p.start, p.line % once, within)
  })
}
/** The song once through */
export const passes = (s: Score, l: Loc): Stretch[] => rollOut(s, l, 0, 0)
/** The lines on which words are printed, by event: a second ending that has only the words of the second verse needs no empty line. */
export function printedLines(s: Score, l: Loc): Map<string, number[]> {
  const list = passes(s, l)
  const lines = new Map<string, Set<number>>()
  const count = Math.max(0, ...singable(s, l).map((n) => n.ev.lyrics?.length ?? 0))
  for (const start of new Set(list.map((p) => p.start)))
    for (let v = 0; v < count; v++) {
      const notes = notesOf(list, start, v)
      if (notes.some((n) => n.ev.lyrics?.[n.line]?.text)) for (const n of notes) lines.set(n.ev.id, (lines.get(n.ev.id) ?? new Set()).add(n.line))
    }
  const out = new Map<string, number[]>()
  for (const n of list.flatMap((p) => p.notes)) {
    const { lyrics } = n.ev
    if (!lyrics || lyrics.length < 2 || out.has(n.ev.id)) continue
    let free = 0
    const row = lyrics.map((x, v) => (x?.text || lines.get(n.ev.id)?.has(v) ? v - free : v - free++))
    out.set(n.ev.id, row)
  }
  return out
}
/** The notes for a line of words. Further verses than are played go to the end of the last time. */
const notesOf = (list: Stretch[], start: number, line: number): Time[] => {
  const same = list.filter((p) => p.start === start)
  return same.find((p) => p.line === line)?.notes ?? same[same.length - 1]?.notes.map((n) => ({ ...n, line })) ?? []
}
/** Where the lines of words begin that stand below each other, for each part of the song that has some, and of which verse they are */
function beginnings(s: Score, l: Loc): { n: Time; line: number; no: number }[][] {
  const list = passes(s, l)
  return [...new Set(list.map((p) => p.start))].map((start) => {
    const same = list.filter((p) => p.start === start)
    const lines = Math.max(...same.flatMap((p) => p.notes.map((n) => n.ev.lyrics?.length ?? 0)))
    const all = Array.from({ length: lines }, (_, line) => line).flatMap((line) => {
      const n = notesOf(same, start, line).find((x) => !s.measures[x.pos.m].volta && x.ev.lyrics?.[x.line]?.text)
      return n ? [{ n, line }] : []
    })
    // a repeat with the same words is no verse of its own, also when it has another ending
    const verse = (line: number) => verseOf(start, line % same.length, s.within ?? [])
    const verses = Math.max(1, ...all.map((x) => verse(x.line)))
    return all.map((x) => ({ ...x, no: Math.floor(x.line / same.length) * verses + verse(x.line) })).filter((x, i, list) => x.no !== list[i - 1]?.no)
  })
}
/** How many verses stand under the notes */
export const versesUnder = (s: Score, l: Loc): number => Math.max(1, ...beginnings(s, l).flatMap((x) => x.map((y) => y.no)))
/** The numbers of the verses that need one, by event and line: where at least two verses begin together */
export function numbered(s: Score, l: Loc): Map<string, number> {
  const all = beginnings(s, l)
  // some files have the number in the text
  if (all.flat().some(({ n }) => /^\W*\d/.test(n.ev.lyrics![n.line]!.text))) return new Map()
  return new Map(all.flatMap((x) => (x.length > 1 ? x.map(({ n, no }): [string, number] => [`${n.ev.id}.${n.line}`, no]) : [])))
}
