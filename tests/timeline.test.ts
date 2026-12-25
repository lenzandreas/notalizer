import { expect, it } from 'vitest'
import { writeAt, toggleTie, makeTuplet } from '../src/model/edit'
import { newScore, note } from '../src/model/score'
import { buildTimeline, playOrder } from '../src/model/timeline'
import type { MeasureInfo } from '../src/model/types'
import { PPQ } from '../src/model/types'

const order = (n: number, set: Record<number, Partial<MeasureInfo>>) => {
  const s = newScore({ measures: n })
  for (const [k, v] of Object.entries(set)) Object.assign(s.measures[+k], v)
  return playOrder(s).join(' ')
}
it('unrolls repeats, endings and jumps', () => {
  expect(order(3, { 1: { repeatEnd: 2 } })).toBe('0 1 0 1 2')
  expect(order(4, { 1: { repeatStart: true }, 2: { repeatEnd: 3 } })).toBe('0 1 2 1 2 1 2 3')
  expect(order(5, { 1: { repeatStart: true }, 2: { volta: [1], repeatEnd: 2 }, 3: { volta: [2] } })).toBe('0 1 2 1 3 4')
  expect(order(6, { 1: { volta: [1, 2] }, 2: { volta: [1, 2], repeatEnd: 3 }, 3: { volta: [3] } })).toBe('0 1 2 0 1 2 0 3 4 5')
  expect(order(4, { 1: { jump: 'fine' }, 3: { jump: 'dcFine' } })).toBe('0 1 2 3 0 1')
  expect(order(6, { 1: { jump: 'segno' }, 2: { jump: 'toCoda' }, 3: { jump: 'dsCoda' }, 4: { jump: 'coda' } })).toBe('0 1 2 3 1 2 4 5')
  expect(order(4, { 1: { volta: [1], repeatEnd: 2 }, 2: { volta: [2], jump: 'dc' } })).toBe('0 1 0 2 0 2 3')
})
it('times notes, ties and triplets', () => {
  const s = newScore({ measures: 2, tempo: 60 })
  s.settings.chordPlayback = 'off'
  const L = { part: 0, staff: 0, voice: 0 }
  const C = { step: 'C', alter: 0, octave: 4 } as const
  writeAt(s, L, 0, 3 * PPQ, { base: 2, dots: 0 }, { notes: [note(C)] })
  const { id } = writeAt(s, L, 0, 0, { base: 4, dots: 0 }, { notes: [note(C)] })
  let tl = buildTimeline(s)
  expect(tl.duration).toBeCloseTo(8)
  expect(tl.notes.length).toBe(2)
  expect(tl.notes[1].t).toBeCloseTo(3)
  expect(tl.notes[1].dur).toBeCloseTo(1.96, 1)
  makeTuplet(s, id, 3)
  writeAt(s, L, 0, PPQ / 3, { base: 8, dots: 0 }, { notes: [note(C)] }, s.parts[0].measures[0].staves[0][0][0].tuplet)
  tl = buildTimeline(s)
  expect(tl.notes[1].t).toBeCloseTo(1 / 3)
  toggleTie(s, [id])
  expect(buildTimeline(s).notes.length).toBe(2)
})
