/** The song in the order it is sung: which notes come when, and which line of words belongs to them then. */
import { singable, type Slot } from './lyrics'
import { measureLen } from './score'
import { playOrder } from './timeline'
import type { Loc, Score, Syllable } from './types'

/** A stretch of the song, once through. When it comes again, it has the next line of words. */
export interface Pass {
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
/** Everything that is sung, in playing order; from a note on, if one is given. */
export function passes(s: Score, l: Loc, from?: string): Pass[] {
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
    const [p, next] = [all[i], all[i + 1]]
    if (!next) return
    const own = next.notes
    next.notes = [...notes, ...own]
    // unless that line goes on there
    if (p.line !== next.line && !own.some((n) => n.ev.lyrics?.[p.line]?.text)) for (const n of notes) n.moved ??= { from: p.line, to: next.line }
  })
  const sung = all.filter((p) => p.notes.length)
  if (!from) return sung
  const at = sung.findIndex((p) => p.notes.some((n) => n.ev.id === from))
  if (at < 0) return []
  const first = sung[at]
  return [{ ...first, notes: first.notes.slice(first.notes.findIndex((n) => n.ev.id === from)) }, ...sung.slice(at + 1)]
}
/** What stands under a note for a line of words */
export function wordOn(n: Slot, line: number): Syllable | null {
  const all = n.ev.lyrics
  const { from, to } = n.moved ?? { from: -1, to: -1 }
  if ((line === from || line === to) && !all?.[to]?.text) return line === to ? (all?.[from] ?? null) : null
  return all?.[line] ?? null
}
/** The lines on which words are printed, by event: a second ending that has only the words of the second verse needs no empty line. */
export function printedLines(s: Score, l: Loc): Map<string, number[]> {
  const list = passes(s, l)
  const lines = new Map<string, Set<number>>()
  const count = Math.max(0, ...singable(s, l).map((n) => n.ev.lyrics?.length ?? 0))
  for (const start of new Set(list.map((p) => p.start)))
    for (let v = 0; v < count; v++) for (const n of notesOf(list, start, v)) lines.set(n.ev.id, (lines.get(n.ev.id) ?? new Set()).add(v))
  const out = new Map<string, number[]>()
  for (const n of list.flatMap((p) => p.notes)) {
    const { lyrics } = n.ev
    if (!lyrics || lyrics.length < 2 || out.has(n.ev.id)) continue
    let free = 0
    const row = lyrics.map((x, v) => (x?.text || lines.get(n.ev.id)?.has(v) ? v - free : v - free++))
    if (n.moved && lyrics[n.moved.from]?.text && wordOn(n, n.moved.to) === lyrics[n.moved.from]) row[n.moved.from] = row[n.moved.to] ?? n.moved.to
    out.set(n.ev.id, row)
  }
  return out
}
/** The notes for a line of words. Further verses than are played go to the end of the last time. */
export const notesOf = (list: Pass[], start: number, line: number): Slot[] => {
  const same = list.filter((p) => p.start === start)
  return (same.find((p) => p.line === line) ?? same[same.length - 1])?.notes ?? []
}
/** Whether a bar is sung with a line of words; endings are for some of the verses only. */
export function sungWith(s: Score, m: number, line: number): boolean {
  const v = s.measures[m].volta
  if (!v || v.includes(line + 1)) return true
  let [a, b] = [m, m]
  while (s.measures[a - 1]?.volta) a--
  while (s.measures[b + 1]?.volta) b++
  const last = Math.max(...s.measures.slice(a, b + 1).flatMap((x) => x.volta!))
  return line >= last && v.includes(last)
}
/** The notes one after the other for a line of words, without the endings of other verses unless there are words of this line */
export const lineNotes = (s: Score, l: Loc, line: number): Slot[] => {
  const all = singable(s, l)
  const used = new Set(all.filter((x) => x.ev.lyrics?.[line]).map((x) => x.pos.m))
  return all.filter((x) => used.has(x.pos.m) || sungWith(s, x.pos.m, line))
}
/** The verses that need a number, as event and line: where at least two lines of words begin together */
export function numbered(s: Score, l: Loc): Set<string> {
  const out = new Set<string>()
  const list = passes(s, l)
  for (const start of new Set(list.map((p) => p.start))) {
    const first: string[] = []
    const same = list.filter((p) => p.start === start)
    const lines = Math.max(...same.flatMap((p) => p.notes.map((n) => n.ev.lyrics?.length ?? 0)))
    for (let v = 0; v < lines; v++) {
      const n = notesOf(same, start, v).find((x) => !s.measures[x.pos.m].volta && x.ev.lyrics?.[v]?.text)
      if (n) first.push(`${n.ev.id}.${v}`)
      // some files have the number in the text
      if (n && /^\W*\d/.test(n.ev.lyrics![v]!.text)) return new Set()
    }
    if (first.length > 1) first.forEach((x) => out.add(x))
  }
  return out
}
