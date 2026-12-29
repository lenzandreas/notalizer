import { produce } from 'immer'
import { describe, expect, it } from 'vitest'
import { chordLabel, parseChord } from '../src/model/chords'
import { barVoices, clearBars, copyBars, pasteBars } from '../src/model/blocks'
import * as E from '../src/model/edit'
import { midiOf, pitchLabel, spellMidi } from '../src/model/pitch'
import { findEvent, instrument, iterVoice, newScore, note, staffList, validate, voiceOf } from '../src/model/score'
import { PPQ, type Base, type Pitch, type Score } from '../src/model/types'
import { dump, richScore, setLyric } from './helpers'

const P = (step: Pitch['step'], octave = 4, alter = 0): Pitch => ({ step, octave, alter })
const L = (part = 0, staff = 0, voice = 0) => ({ part, staff, voice })
const w = (s: Score, l: ReturnType<typeof L>, m: number, beat: number, base: Base, p: Pitch, dots = 0) => E.writeAt(s, l, m, beat * PPQ, { base, dots }, { notes: [note(p)] }).id
const show = (s: Score, m: number, l = L()) =>
  voiceOf(s, l, m).map((e) => (e.full ? 'R' : (e.notes.map((n) => pitchLabel(n) + (n.tie ? '~' : '')).join('+') || 'r') + ':' + e.dur.base + '.'.repeat(e.dur.dots) + (e.tuplet ? 't' : ''))).join(' ')
const noDoubles = (s: Score) => {
  const ids = s.parts.flatMap((p) => p.measures.flatMap((m) => m.staves.flat(2).flatMap((e) => [e.id, ...e.notes.map((n) => n.id), ...(e.graces ?? []).flatMap((g) => [g.id, ...g.notes.map((n) => n.id)])])))
  expect(new Set(ids).size).toBe(ids.length)
}

describe('whole bars', () => {
  it('carries every staff, voice, chord name and slur to another place', () => {
    const s = richScore()
    E.toggleTie(s, [voiceOf(s, L(1, 1), 2).at(-1)!.id]) // it leads out of the copied bars
    const rows = staffList(s).length
    const src = { from: 1, to: 2, top: 0, bottom: rows - 1 }
    const { bars, left } = pasteBars(s, 10, 0, copyBars(s, src))
    expect([bars, left]).toEqual([{ from: 10, to: 11, top: 0, bottom: rows - 1 }, 0])
    expect(validate(s)).toEqual([])
    noDoubles(s)
    // compare the two places as scores of their own
    const cut = (from: number) => {
      const c = JSON.parse(JSON.stringify(s)) as Score
      c.measures = c.measures.slice(from, from + 2).map((_, i) => ({ id: 'm' + i }))
      c.parts.forEach((p) => {
        p.measures = p.measures.slice(from, from + 2)
        const ids = new Set(p.measures.flatMap((m) => m.staves.flat(2).map((e) => e.id)))
        p.spans = p.spans.filter((x) => ids.has(x.start) && ids.has(x.end))
      })
      return dump(c)
    }
    expect(cut(10)).toBe(cut(1))
    expect(cut(10)).toContain('slur')
  })
  it('clears all voices and leaves no slur or tie behind', () => {
    const s = newScore({ measures: 3, instruments: [instrument('Piano')] })
    const a = w(s, L(), 0, 3, 2, P('C', 5))
    w(s, L(0, 0, 1), 1, 0, 4, P('E'))
    w(s, L(0, 1), 1, 0, 4, P('C', 3))
    E.toggleSpan(s, [a, voiceOf(s, L(), 1)[0].id], 'slur')
    expect(show(s, 0)).toBe('r:2 r:4 C5~:4')
    E.putChord(s, 0, 1, 0, parseChord('Am')!)
    clearBars(s, { from: 1, to: 1, top: 0, bottom: 0 })
    expect([show(s, 0), show(s, 1), show(s, 1, L(0, 0, 1)), show(s, 1, L(0, 1))]).toEqual(['r:2 r:4 C5:4', 'R', '', 'C3:4 r:4 r:2'])
    expect(s.parts[0].spans).toEqual([])
    expect(s.parts[0].measures[1].chords.length).toBe(1)
  })
  it('keeps the sound in a part written in another transposition', () => {
    const s = newScore({ measures: 1, instruments: [instrument('Violin'), instrument('Alto Sax')] })
    const id = w(s, L(), 0, 0, 4, P('C', 5))
    E.addGrace(s, id)
    E.putChord(s, 0, 0, 0, parseChord('C')!)
    pasteBars(s, 0, 1, copyBars(s, { from: 0, to: 0, top: 0, bottom: 0 }))
    const e = voiceOf(s, L(1), 0)[0]
    expect(midiOf(e.notes[0]) + s.parts[1].transpose.chrom).toBe(72)
    expect(midiOf(e.graces![0].notes[0]) + s.parts[1].transpose.chrom).toBe(74)
    expect(chordLabel(s.parts[1].measures[0].chords[0])).toBe('A')
  })
  it('re-bars where the metre differs and adds bars at the end', () => {
    const s = newScore({ measures: 3 })
    'CDEFGABC'.split('').forEach((c, i) => w(s, L(), Math.floor(i / 4), i % 4, 4, P(c as 'C')))
    E.putChord(s, 0, 1, 0, parseChord('G')!)
    const b = copyBars(s, { from: 0, to: 1, top: 0, bottom: 0 })
    E.setMeter(s, 2, { beats: 3, unit: 4 })
    const r = pasteBars(s, 2, 0, b)
    expect(validate(s)).toEqual([])
    expect([2, 3, 4].map((m) => show(s, m))).toEqual(['C4:4 D4:4 E4:4', 'F4:4 G4:4 A4:4', 'B4:4 C4:4 r:4'])
    expect(r.bars).toMatchObject({ from: 2, to: 4 })
    expect(s.parts[0].measures[3].chords.map((c) => [c.tick / PPQ, chordLabel(c)])).toEqual([[1, 'G']])
  })
  it('says how many staves did not fit', () => {
    const s = newScore({ measures: 2, instruments: [instrument('Voice'), instrument('Piano')] })
    const b = copyBars(s, { from: 0, to: 0, top: 0, bottom: 2 })
    expect(pasteBars(s, 1, 1, b)).toEqual({ bars: { from: 1, to: 1, top: 1, bottom: 2 }, left: 1 })
  })
  it('moves large selections quickly', () => {
    const s0 = newScore({ measures: 200, instruments: ['Voice', 'Piano', 'Violin', 'Bass Guitar'].map(instrument) })
    staffList(s0).forEach((r) => {
      for (let m = 0; m < 200; m++) for (let b = 0; b < 8; b++) w(s0, { ...r, voice: 0 }, m, b / 2, 8, P('C', 4))
    })
    const ids = barVoices(s0, { from: 0, to: 199, top: 0, bottom: 4 }).flat().map((e) => e.id)
    expect(ids.length).toBe(8000)
    const t = performance.now()
    const s = produce(s0, (d) => E.movePitch(d, ids, undefined, 1, 'octave'))
    expect(performance.now() - t).toBeLessThan(3000)
    expect(voiceOf(s, L(3), 199)[7].notes[0].octave).toBe(5)
  }, 30_000)
})

describe('new pitches in the same rhythm', () => {
  it('goes from note to note, over rests and through ties', () => {
    const s = newScore({ measures: 2 })
    const first = w(s, L(), 0, 0, 4, P('C'), 1)
    w(s, L(), 0, 3, 2, P('E'))
    setLyric(s, first, 0, { text: 'la', syl: 'single' })
    E.toggleArtic(s, [first], 'acc')
    let r = E.repitch(s, first, [P('G')])!
    expect(r).toMatchObject({ m: 0, tick: 1.5 * PPQ })
    const next = E.noteFrom(s, L(), r.m, r.tick)!
    expect(next.pos).toMatchObject({ m: 0, tick: 3 * PPQ })
    r = E.repitch(s, next.ev.id, [P('B'), P('D')])!
    expect([show(s, 0), show(s, 1)]).toEqual(['G4:4. r:8 r:4 D4~+B4~:4', 'D4+B4:4 r:4 r:2'])
    expect(r).toMatchObject({ m: 1, tick: PPQ })
    expect(E.noteFrom(s, L(), r.m, r.tick)).toBeUndefined()
    expect(findEvent(s, first)!.ev).toMatchObject({ lyrics: [{ text: 'la' }], artics: ['acc'] })
    // a rest takes the whole tied note
    E.repitch(s, voiceOf(s, L(), 1)[0].id, [])
    expect([show(s, 0), show(s, 1)]).toEqual(['G4:4. r:8 r:2', 'R'])
    expect(validate(s)).toEqual([])
  })
  it('stops behind the last note of the score', () => {
    const s = newScore({ measures: 1 })
    const r = E.repitch(s, w(s, L(), 0, 0, 1, P('C')), [P('D')])!
    expect(r).toMatchObject({ m: 0, tick: 4 * PPQ })
    expect(E.noteFrom(s, L(), r.m, r.tick)).toBeUndefined()
  })
})

describe('grace notes', () => {
  it('are added, changed and removed by themselves', () => {
    const s = newScore({ measures: 1, fifths: 1 })
    const id = w(s, L(), 0, 0, 4, P('E'))
    const g = E.addGrace(s, id)!
    const ev = () => findEvent(s, id)!.ev
    const names = () => ev().graces?.map((x) => x.notes.map(pitchLabel).join('+') + x.base + (x.slash ? '/' : ''))
    expect(names()).toEqual(['F♯48/'])
    expect(findEvent(s, g)!.ev.id).toBe(id)
    E.movePitch(s, [id], g, 1, 'dia')
    expect([names(), pitchLabel(ev().notes[0])]).toEqual([['G48/'], 'E4'])
    E.movePitch(s, [id], undefined, 1, 'semi')
    expect([names(), pitchLabel(ev().notes[0])]).toEqual([['G48/'], 'F4'])
    E.movePitch(s, [id], undefined, 1, 'octave')
    expect(names()).toEqual(['G58/'])
    const h = E.addGrace(s, id)!
    expect(names()).toEqual(['G516', 'G516'])
    E.setAlter(s, [id], h, -1)
    E.removeNote(s, g)
    expect(names()).toEqual(['G♭516'])
    E.removeNote(s, h)
    expect(ev().graces).toBeUndefined()
    expect(ev().notes.length).toBe(1)
  })
  it('get names of their own when copied', () => {
    const s = newScore({ measures: 2 })
    const id = w(s, L(), 0, 0, 4, P('E'))
    E.addGrace(s, id)
    E.pasteClip(s, voiceOf(s, L(), 1)[0].id, E.copyEvents(s, [id])!)
    E.duplicateMeasures(s, 0, 0)
    noDoubles(s)
  })
})

it.each([1, 2, 3, 4])('random work with bars, pitches and grace notes keeps every measure complete (seed %i)', (seed) => {
  let r = seed * 6151
  const rnd = (n: number) => ((r = (r * 1103515245 + 12345) & 0x7fffffff), (r >> 8) % n)
  let s = newScore({ measures: 5, instruments: [instrument('Voice'), instrument('Piano'), instrument('Trumpet in B♭')] })
  let block: ReturnType<typeof copyBars> | undefined
  for (let k = 0; k < 300; k++) {
    const rows = staffList(s)
    const l = { ...rows[rnd(rows.length)], voice: rnd(4) === 0 ? 1 : 0 }
    const evs = [...iterVoice(s, l)]
    const pick = evs[rnd(evs.length || 1)]
    const [a, b] = [rnd(s.measures.length), rnd(rows.length)]
    const bars = { from: a, to: Math.min(s.measures.length - 1, a + rnd(3)), top: b, bottom: Math.min(rows.length - 1, b + rnd(3)) }
    const op = rnd(12)
    s = produce(s, (d) => {
      if (op < 4) E.writeAt(d, l, pick?.pos.m ?? rnd(d.measures.length), pick?.pos.tick ?? 0, { base: ([1, 2, 4, 8, 16] as Base[])[rnd(5)], dots: rnd(3) ? 0 : 1 }, { notes: [note(spellMidi(55 + rnd(24), 0))] })
      else if (op === 4) block = JSON.parse(JSON.stringify(copyBars(d, bars)))
      else if (op === 5 && block && d.measures.length < 30) pasteBars(d, a, b, block)
      else if (op === 6) clearBars(d, bars, !!rnd(2))
      else if (op === 7 && pick) E.repitch(d, pick.ev.id, rnd(4) ? [spellMidi(60 + rnd(12), 0)] : [])
      else if (op === 8 && pick) E.addGrace(d, pick.ev.id)
      else if (op === 9 && rnd(3) === 0) E.setMeter(d, rnd(d.measures.length), [{ beats: 3, unit: 4 }, { beats: 4, unit: 4 }, { beats: 6, unit: 8 }][rnd(3)])
      else if (op === 10 && pick) E.makeTuplet(d, pick.ev.id, [3, 5, 2][rnd(3)])
      else if (op === 11 && pick) E.toggleTie(d, [pick.ev.id])
    })
    const errs = validate(s)
    if (errs.length) throw new Error(`op ${op} step ${k}: ${errs.slice(0, 3).join('; ')}`)
    noDoubles(s)
  }
})
