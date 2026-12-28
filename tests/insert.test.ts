import { expect, it } from 'vitest'
import { putChord, shiftVoice, toggleSpan, writeAt } from '../src/model/edit'
import { parseChord } from '../src/model/chords'
import { note, validate } from '../src/model/score'
import { tinyScore } from '../src/model/tiny'
import type { Score } from '../src/model/types'

const l = { part: 0, staff: 0, voice: 0 }
const Q = 10080
const show = (s: Score, voice = 0) => s.parts[0].measures.map((m) => (m.staves[0][voice] ?? []).map((e) => (e.full ? 'R' : `${e.notes.map((n) => n.step + (n.tie ? '~' : '')).join('+') || 'r'}${e.dur.base}${'.'.repeat(e.dur.dots)}${e.tuplet ? 't' : ''}`)).join(' ')).join(' | ')
const tune = (v: string) => tinyScore({ title: '', voices: [v] })

it('pushes the later notes over the bar lines', () => {
  const s = tune('C4:4 D4:4 E4:4 F4:4 | G4:2 A4:2 | R')
  putChord(s, 0, 1, 0, parseChord('G7')!)
  const ids = s.parts[0].measures.flatMap((m) => m.staves[0][0].map((e) => e.id))
  toggleSpan(s, [ids[4], ids[5]], 'slur')
  expect(shiftVoice(s, l, 0, Q, Q)).toBe(true)
  writeAt(s, l, 0, Q, { base: 4, dots: 0 }, { notes: [note({ step: 'B', alter: 0, octave: 4 })] })
  expect(show(s)).toBe('C4 B4 D4 E4 | F4 G2 A~4 | A4 r4 r2')
  expect(validate(s)).toEqual([])
  // chord names stay in their bars, slurs with their notes
  expect(s.parts[0].measures[1].chords).toHaveLength(1)
  expect(s.parts[0].spans.map((x) => [x.start, x.end])).toEqual([[ids[4], ids[5]]].map(([a]) => [a, expect.any(String)]))
  // and back
  expect(shiftVoice(s, l, 0, Q, -Q)).toBe(true)
  expect(show(s)).toBe('C4 D4 E4 F4 | G2 A2 | R')
  expect(validate(s)).toEqual([])
})
it('adds bars when the last one is full, and leaves other voices alone', () => {
  const s = tune('C4:4 D4:4 E4:4 F4:4')
  writeAt(s, { ...l, voice: 1 }, 0, Q, { base: 8, dots: 1 }, { notes: [note({ step: 'C', alter: 0, octave: 3 })] })
  const other = show(s, 1)
  shiftVoice(s, l, 0, 0, Q)
  expect(show(s)).toBe('r4 C4 D4 E4 | F4 r4 r2')
  expect(show(s, 1).split(' | ')[0]).toBe(other)
  expect(s.measures).toHaveLength(2)
  expect(s.measures.map((m) => m.barline)).toEqual([undefined, 'final'])
  expect(validate(s)).toEqual([])
})
it('keeps triplets whole where it can', () => {
  const s = tune('C4:4 { D4:8 E4:8 F4:8 } G4:2 | R')
  expect(shiftVoice(s, l, 0, Q + Q / 3, Q)).toBe(false)
  expect(shiftVoice(s, l, 0, Q, Q)).toBe(true)
  expect(show(s)).toBe('C4 r4 D8t E8t F8t G~4 | G4 r4 r2')
  expect(validate(s)).toEqual([])
})
