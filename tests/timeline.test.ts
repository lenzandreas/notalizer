import { describe, expect, it } from 'vitest'
import { putChord, writeAt, toggleSpan, toggleTie, makeTuplet } from '../src/model/edit'
import { instrument, newScore, note } from '../src/model/score'
import { buildTimeline, playOrder } from '../src/model/timeline'
import type { MeasureInfo, Score } from '../src/model/types'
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
  // each ending says only that there is another one
  expect(order(5, { 1: { volta: [1], repeatEnd: 2 }, 2: { volta: [2], repeatEnd: 2 }, 3: { volta: [3] } })).toBe('0 1 0 2 0 3 4')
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
describe('dynamics', () => {
  const quarters = (instruments = ['Voice'], measures = 2) => {
    const s = newScore({ measures, instruments: instruments.map(instrument) })
    s.settings.chordPlayback = 'off'
    s.parts.forEach((p, part) => p.clefs.forEach((_, staff) => {
      for (let i = 0; i < 4 * measures; i++) writeAt(s, { part, staff, voice: 0 }, i >> 2, (i % 4) * PPQ, { base: 4, dots: 0 }, { notes: [note({ step: 'C', alter: 0, octave: 5 - 2 * staff })] })
    }))
    return s
  }
  const evs = (s: Score, part = 0, staff = 0) => s.parts[part].measures.flatMap((m) => m.staves[staff][0])
  const loud = (s: Score, part = 0, midi = 72) => buildTimeline(s).notes.filter((n) => n.part === part && n.midi === midi).map((n) => Math.round(n.vel * 100))

  it('count for all staves of a part, but not for other parts', () => {
    const s = quarters(['Piano', 'Voice'])
    evs(s)[2].dyn = 'p'
    expect(loud(s, 0, 48)).toEqual([70, 70, 47, 47, 47, 47, 47, 47])
    expect(loud(s, 1)).toEqual(Array(8).fill(70))
    // each hand has its own
    evs(s, 0, 1)[2].dyn = 'f'
    expect(loud(s).slice(2, 4)).toEqual([47, 47])
    expect(loud(s, 0, 48).slice(2, 4)).toEqual([82, 82])
  })
  it('hairpins lead to the next dynamic, or a step further', () => {
    const s = quarters()
    const e = evs(s)
    e[0].dyn = 'p'
    toggleSpan(s, [e[0].id, e[4].id], 'cresc')
    expect(loud(s)).toEqual([47, 50, 52, 55, 58, 58, 58, 58])
    e[5].dyn = 'ff'
    expect(loud(s)).toEqual([47, 58, 70, 81, 92, 92, 92, 92])
    s.measures[1].repeatEnd = 2
    expect(loud(s).slice(8)).toEqual(loud(s).slice(0, 8))
    toggleSpan(s, [e[5].id, e[7].id], 'dim')
    // the repeat begins with a p
    expect(loud(s).slice(5, 8)).toEqual([92, 70, 47])
    expect(loud(s).slice(13)).toEqual([92, 87, 82])
  })
})
it('swings chords between the beats with the melody', () => {
  const s = newScore({ measures: 1, tempo: 60 })
  const c = { root: { step: 'C', alter: 0 }, kind: '' } as const
  putChord(s, 0, 0, 0, c)
  putChord(s, 0, 0, 1.5 * PPQ, c)
  writeAt(s, { part: 0, staff: 0, voice: 0 }, 0, 1.5 * PPQ, { base: 8, dots: 0 }, { notes: [note({ step: 'C', alter: 0, octave: 4 })] })
  Object.assign(s.settings, { swing: 2 / 3, chordPlayback: 'sustain' })
  const { notes } = buildTimeline(s)
  const starts = (part: number) => [...new Set(notes.filter((n) => (n.part < 0) === part < 0).map((n) => n.t))]
  expect(starts(0)[0]).toBeCloseTo(1 + 2 / 3)
  expect(starts(-1).some((t) => Math.abs(t - 1 - 2 / 3) < 1e-6)).toBe(true)
})
