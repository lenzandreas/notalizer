/** Which notes need a printed accidental. */
import { evTicks } from './duration'
import { keyAlter, writtenFifths } from './pitch'
import { keyAt, measureLen } from './score'
import type { Note, Score } from './types'

/** Ids of the notes in a staff of a bar that need a printed accidental. */
export function accidentals(s: Score, part: number, staff: number, m: number): Set<string> {
  const p = s.parts[part]
  const fifths = p.percussion ? 0 : writtenFifths(keyAt(s, m).fifths, p.transpose)
  const len = measureLen(s, m)
  // notes tied over from the previous bar need no new accidental
  const tied = new Set<string>()
  p.measures[m - 1]?.staves[staff]?.forEach((v, vi) => v[v.length - 1]?.notes.forEach((n) => n.tie && tied.add(`${vi}:${n.step}${n.octave}:${n.alter}`)))
  const show = new Set<string>()
  const list: { t: number; v: number; n: Note; first: boolean }[] = []
  p.measures[m].staves[staff].forEach((v, vi) => {
    let t = 0
    v.forEach((e, i) => {
      e.graces?.forEach((g) => g.notes.forEach((n) => !n.spoken && list.push({ t: t - 1, v: vi, n, first: false })))
      e.notes.forEach((n) => !n.spoken && list.push({ t, v: vi, n, first: i === 0 }))
      t += evTicks(e, len)
    })
  })
  list.sort((a, b) => a.t - b.t)
  const state = new Map<string, number>()
  for (const { v, n, first } of list) {
    if (first && tied.has(`${v}:${n.step}${n.octave}:${n.alter}`)) continue
    const k = n.step + n.octave
    if ((state.get(k) ?? keyAlter(fifths, n.step)) !== n.alter) show.add(n.id)
    state.set(k, n.alter)
  }
  return show
}
