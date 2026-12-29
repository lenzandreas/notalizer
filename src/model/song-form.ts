/** Keeps the words on their notes when repeats, endings, sections or note values change. */
import type { Slot } from './lyrics'
import { rollOut } from './passes'
import { said, type Cell } from './song-row'
import type { Ev, Loc, Score } from './types'
import { versesOf, voiceWithWords } from './verses'

interface Times {
  ev: Ev
  /** The lines of words in the order in which the note is sung */
  lines: number[]
  /** How often it is sung each time through the song */
  once: number
}
function timesOf(s: Score, l: Loc, lines: number): Map<string, Times> {
  const out = new Map<string, Times>()
  const add = (n: Slot, line: number, round: number) => {
    const x = out.get(n.ev.id) ?? { ev: n.ev, lines: [], once: 0 }
    x.lines.push(line)
    if (!round) x.once++
    out.set(n.ev.id, x)
  }
  for (const p of rollOut(s, l, 0, lines)) for (const n of p.notes) add(n, n.line, p.round)
  return out
}
/** Puts them there */
export function putWords(s: Score, words: Map<string, Cell[]>): void {
  for (const p of s.parts) for (const m of p.measures) for (const ev of m.staves.flat(2)) if (words.has(ev.id)) ev.lyrics = words.get(ev.id)
}
/**
 * A change of the form can number the lines of words under a note anew, as for an upbeat that leads into another part now. Then
 * its words move to the lines on which they are sung at the same time as before.
 * @returns the words of these notes, by event
 */
export function wordsMoved(before: Score, now: Score): Map<string, Cell[]> {
  const out = new Map<string, Cell[]>()
  // whoever changes words has put them where they belong
  if (!before.sung || !now.sung || before.words !== now.words) return out
  const [a, b] = [voiceWithWords(before), voiceWithWords(now)]
  if (!a || !b || before.parts[a.part].id !== now.parts[b.part].id || a.staff !== b.staff || a.voice !== b.voice) return out
  const lines = versesOf(before, a)
  const old = timesOf(before, a, lines)
  for (const [id, { ev, lines: to, once }] of timesOf(now, b, lines * 2)) {
    const was = old.get(id)
    const words = ev.lyrics
    // a note that is sung less often keeps its lines; the words that are left over are shown as such
    if (!was || !words?.some(said) || once < was.once) continue
    const own = was.lines.map((v) => words[v] ?? null)
    // the only words can be on a line that is not sung, see song-row.ts
    const stray = words.flatMap((x, v) => (said(x) && !was.lines.includes(v) ? [x] : []))
    if (!own.some(said)) own[0] = stray.shift() ?? null
    if (stray.length || own.every((x, k) => !said(x) || words[to[k]] === x) || own.some((x, k) => said(x) && to[k] === undefined)) continue
    const row: Cell[] = []
    own.forEach((x, k) => said(x) && (row[to[k]] = x))
    out.set(id, Array.from(row, (x) => x ?? null))
  }
  return out
}
