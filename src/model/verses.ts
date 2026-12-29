/** Songs with several verses: which note comes next, and which verses stand after the music. */
import { MAX_VERSES, rollOut, versesUnder } from './passes'
import { iterVoice } from './score'
import type { Loc, Score } from './types'

/** Number of verses under a voice */
export const versesOf = (s: Score, l: Loc): number => Math.max(0, ...[...iterVoice(s, l)].map(({ ev }) => ev.lyrics?.length ?? 0))
/** The voice that has the words */
export function voiceWithWords(s: Score): Loc | undefined {
  for (let part = 0; part < s.parts.length; part++)
    for (let staff = 0; staff < s.parts[part].clefs.length; staff++)
      for (let voice = 0; voice < 2; voice++) {
        const l = { part, staff, voice }
        for (const { ev } of iterVoice(s, l)) if (ev.lyrics?.some(Boolean)) return l
      }
}
/** The next note to sing after one with its line of words, as the melody is rolled out, or the one before */
export function nextSung(s: Score, l: Loc, ev: string, line: number, dir: 1 | -1, skip: (id: string) => boolean = () => false): { ev: string; line: number } | undefined {
  // after the last note the song ends, unless further verses are written
  const list = rollOut(s, l, 0, Math.max(line + 1, versesOf(s, l)))
  const last = Math.max(...list.map((p) => (p.notes.some((n) => (n.ev.id === ev && n.line === line) || n.ev.lyrics?.[n.line]) ? p.round : 0)))
  const path = list.filter((p) => p.round <= last).flatMap((p) => p.notes.map((n) => ({ ev: n.ev.id, line: n.line })))
  let i = path.findIndex((x) => x.ev === ev && x.line === line)
  if (i < 0) {
    // a tied note without a word: its neighbour in the bar
    const all = [...iterVoice(s, l)].map((x) => x.ev.id)
    const sung = new Set(path.map((x) => x.ev))
    let k = all.indexOf(ev)
    if (k < 0) return
    do k += dir
    while (all[k] && (!sung.has(all[k]) || skip(all[k])))
    return all[k] ? { ev: all[k], line: sungLine(s, l, all[k], line) } : undefined
  }
  do i += dir
  while (path[i] && skip(path[i].ev))
  return path[i]
}
/** The line of words that a note is sung with: the given one if there is such a time through, otherwise the first one */
export function sungLine(s: Score, l: Loc, ev: string, line: number): number {
  const own = linesAt(s, l, ev, line + 1)
  return own.includes(line) ? line : (own[0] ?? line)
}
const linesAt = (s: Score, l: Loc, ev: string, lines: number): number[] =>
  rollOut(s, l, 0, lines).flatMap((p) => p.notes.flatMap((n) => (n.ev.id === ev ? [n.line] : [])))
/** The next or previous line of words with which a note is sung */
export function otherLine(s: Score, l: Loc, ev: string, line: number, dir: 1 | -1): number {
  const own = linesAt(s, l, ev, MAX_VERSES).sort((a, b) => a - b)
  return (dir > 0 ? own.find((x) => x > line) : own.findLast((x) => x < line)) ?? line
}
/** The line of words that belongs to a note: that of its ending, otherwise the first */
export const lineAt = (s: Score, m: number): number => (s.measures[m].volta?.[0] ?? 1) - 1
/** The verses after the music with their numbers */
export function furtherVerses(s: Score): { no: number; lines: string[] }[] {
  const l = s.verses?.length ? voiceWithWords(s) : undefined
  const before = l ? versesUnder(s, l) : 0
  return (s.verses ?? []).map((v, i) => ({ no: before + i + 1, lines: v.split('\n').filter((x) => x.trim()) })).filter((v) => v.lines.length)
}
