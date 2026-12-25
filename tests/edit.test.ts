import { produce } from 'immer'
import { describe, expect, it } from 'vitest'
import { durTicks, splitTicks } from '../src/model/duration'
import * as E from '../src/model/edit'
import { midiOf, pitchLabel, spellMidi, transposition } from '../src/model/pitch'
import { INSTRUMENTS, instrument, iterVoice, findEvent, newScore, note, validate, voiceOf } from '../src/model/score'
import type { Base, Pitch, Score } from '../src/model/types'
import { PPQ } from '../src/model/types'

const L = { part: 0, staff: 0, voice: 0 }
const P = (step: Pitch['step'], octave = 4, alter = 0): Pitch => ({ step, octave, alter })
const show = (s: Score, m: number, l = L) =>
  voiceOf(s, l, m)
    .map((e) => (e.full ? 'R' : (e.notes.map((n) => pitchLabel(n) + (n.tie ? '~' : '')).join('+') || 'r') + ':' + e.dur.base + '.'.repeat(e.dur.dots) + (e.tuplet ? 't' : '')))
    .join(' ')
const w = (s: Score, m: number, beat: number, base: Base, p?: Pitch, dots = 0) => E.writeAt(s, L, m, beat * PPQ, { base, dots }, { notes: p ? [note(p)] : [] })

describe('writing', () => {
  it('fills the gap with rests and overwrites', () => {
    const s = newScore({ measures: 2 })
    w(s, 0, 1, 4, P('C'))
    expect(show(s, 0)).toBe('r:4 C4:4 r:2')
    w(s, 0, 0, 2, P('G'))
    expect(show(s, 0)).toBe('G4:2 r:2')
    w(s, 0, 1, 8, P('A'))
    expect(show(s, 0)).toBe('G4:4 A4:8 r:8 r:2')
  })
  it('ties across the barline and appends measures', () => {
    const s = newScore({ measures: 1 })
    w(s, 0, 3, 2, P('E'))
    expect(show(s, 0)).toBe('r:2 r:4 E4~:4')
    expect(show(s, 1)).toBe('E4:4 r:4 r:2')
    expect(s.measures[1].barline).toBe('final')
  })
  it('makes and edits triplets', () => {
    const s = newScore({ measures: 1 })
    const { id } = w(s, 0, 0, 4, P('C'))
    E.makeTuplet(s, id, 3)
    expect(show(s, 0)).toBe('C4:8t r:8t r:8t r:4 r:2')
    const v = voiceOf(s, L, 0)
    E.writeAt(s, L, 0, PPQ / 3, { base: 8, dots: 0 }, { notes: [note(P('D'))] }, v[1].tuplet)
    expect(show(s, 0)).toBe('C4:8t D4:8t r:8t r:4 r:2')
    w(s, 0, 0.5, 8, P('G'))
    expect(validate(s)).toEqual([])
  })
  it('re-bars when the meter changes and back', () => {
    const s = newScore({ measures: 3 })
    ;'CDEFGABCDEFG'.split('').forEach((c, i) => w(s, Math.floor(i / 4), i % 4, 4, P(c as 'C')))
    E.setMeter(s, 0, { beats: 3, unit: 4 })
    expect(validate(s)).toEqual([])
    expect(s.measures.length).toBe(4)
    expect(show(s, 1)).toBe('F4:4 G4:4 A4:4')
    E.setMeter(s, 0, { beats: 4, unit: 4 })
    expect(show(s, 1)).toBe('G4:4 A4:4 B4:4 C4:4')
  })
  it('shifts and rescales music', () => {
    const s = newScore({ measures: 2 })
    'CDEF'.split('').forEach((c, i) => w(s, 0, i, 4, P(c as 'C')))
    E.shiftMusic(s, PPQ)
    expect(show(s, 0)).toBe('r:4 C4:4 D4:4 E4:4')
    E.shiftMusic(s, -PPQ)
    E.scaleDurations(s, 2)
    expect(show(s, 0)).toBe('C4:2 D4:2')
    E.scaleDurations(s, 0.5)
    expect(show(s, 0)).toBe('C4:4 D4:4 E4:4 F4:4')
    expect(validate(s)).toEqual([])
  })
})

describe('pitch', () => {
  it('spells and transposes', () => {
    expect(pitchLabel(spellMidi(70, -1))).toBe('B♭4')
    expect(pitchLabel(spellMidi(66, 1))).toBe('F♯4')
    expect(transposition(2, 0)).toEqual({ dia: 1, chrom: 2, fifths: 2 })
    expect(transposition(-1, 0)).toMatchObject({ chrom: -1, fifths: 5 })
    for (let f = -6; f <= 6; f++) for (let k = -12; k <= 12; k++) {
      const s = newScore({ fifths: f, measures: 1 })
      w(s, 0, 0, 4, spellMidi(61, f))
      E.transposeScore(s, k)
      expect(midiOf(voiceOf(s, L, 0)[0].notes[0])).toBe(61 + k)
    }
  })
  it('keeps the sound when the instrument changes', () => {
    const s = newScore({ measures: 1 })
    w(s, 0, 0, 4, P('C', 5))
    E.changeInstrument(s, 0, instrument('Alto Sax'))
    const n = voiceOf(s, L, 0)[0].notes[0]
    expect(pitchLabel(n)).toBe('A5')
    expect(midiOf(n) + s.parts[0].transpose.chrom).toBe(72)
  })
})

it('splits durations exactly', () => {
  for (const meter of [{ beats: 4, unit: 4 }, { beats: 6, unit: 8 }, { beats: 3, unit: 4 }, { beats: 7, unit: 8 }])
    for (let a = 0; a < 16; a++) for (let l = 1; l < 20; l++) for (const o of [{}, { strict: true }, { rest: true }]) {
      const ds = splitTicks((a * PPQ) / 4, (l * PPQ) / 4, meter, o)
      expect(ds.reduce((x, d) => x + durTicks(d), 0)).toBe((l * PPQ) / 4)
    }
})

describe('fuzz', () => {
  it.each([1, 2, 3, 4, 5, 6])('random edits keep every measure complete (seed %i)', (seed) => {
    let r = seed * 7919
    const rnd = (n: number) => ((r = (r * 1103515245 + 12345) & 0x7fffffff), (r >> 8) % n)
    let s = newScore({ measures: 4, instruments: [INSTRUMENTS[0], instrument('Piano')] })
    let clip: E.Clip | undefined
    for (let k = 0; k < 400; k++) {
      const part = rnd(2)
      const l = { part, staff: rnd(s.parts[part].clefs.length), voice: rnd(5) === 0 ? 1 : 0 }
      const evs = [...iterVoice(s, l)]
      const pick = evs.length ? evs[rnd(evs.length)] : undefined
      const before = s
      const op = rnd(17)
      s = produce(s, (d) => {
        const ids = pick ? E_range(d, pick.ev.id, evs[Math.min(evs.length - 1, evs.indexOf(pick) + rnd(5))].ev.id) : []
        if (op < 5) E.writeAt(d, l, pick?.pos.m ?? rnd(d.measures.length), pick?.pos.tick ?? 0, { base: ([1, 2, 4, 8, 16] as Base[])[rnd(5)], dots: rnd(3) === 0 ? 1 : 0 }, { notes: [note(spellMidi(55 + rnd(24), 0))] })
        else if (!pick) return
        else if (op === 5) E.makeTuplet(d, pick.ev.id, [3, 5, 2][rnd(3)])
        else if (op === 6) E.clearEvents(d, ids)
        else if (op === 7) clip = E.copyEvents(d, ids)
        else if (op === 8 && clip) E.pasteClip(d, pick.ev.id, clip)
        else if (op === 9) E.setDuration(d, pick.ev.id, { base: ([2, 4, 8, 16] as Base[])[rnd(4)], dots: rnd(2) })
        else if (op === 10) E.movePitch(d, ids, undefined, rnd(2) ? 1 : -1, 'semi')
        else if (op === 11) E.toggleTie(d, ids)
        else if (op === 12 && d.measures.length < 24) E.duplicateMeasures(d, 0, rnd(2))
        else if (op === 13 && d.measures.length > 5) E.deleteMeasures(d, 1, 2)
        else if (op === 14 && rnd(4) === 0) E.setMeter(d, 0, [{ beats: 3, unit: 4 }, { beats: 4, unit: 4 }, { beats: 6, unit: 8 }][rnd(3)])
        else if (op === 15) E.addNote(d, pick.ev.id, spellMidi(60 + rnd(12), 0))
        else if (op === 16 && rnd(4) === 0) E.shiftMusic(d, (rnd(2) ? 1 : -1) * PPQ)
      })
      const errs = validate(s)
      if (errs.length) throw new Error(`op ${op} step ${k}: ${errs.slice(0, 3).join('; ')}\n${pick ? show(before, pick.pos.m, l) + '\n' + show(s, pick.pos.m, l) : ''}`)
    }
  })
})
const E_range = (s: Score, a: string, b: string) => {
  const A = findEvent(s, a)!
  const out: string[] = []
  let on = false
  for (const x of iterVoice(s, A.pos)) {
    if (x.ev.id === a) on = true
    if (on) out.push(x.ev.id)
    if (x.ev.id === b) break
  }
  return out
}
