// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { fromMuseScore } from '../src/io/musescore'
import { toMuseScore } from '../src/io/musescore-write'
import { toMei } from '../src/io/mei'
import { fromMusicXml } from '../src/io/musicxml-read'
import { toMusicXml } from '../src/io/musicxml-write'
import { clearBars, copyBars, pasteBars, slashBars } from '../src/model/blocks'
import * as E from '../src/model/edit'
import { note, validate, voiceOf } from '../src/model/score'
import { drawn, hiddenIds, slashAt, slashBeats } from '../src/model/slash'
import { buildTimeline } from '../src/model/timeline'
import { tinyScore } from '../src/model/tiny'
import { PPQ, type Meter, type Score } from '../src/model/types'

const L = { part: 0, staff: 0, voice: 0 }
const bars = (from: number, to = from) => ({ from, to, top: 0, bottom: 0 })
const song = () =>
  tinyScore({ title: 'S', tempo: 60, voices: ['[C] C4:4 D4:4 E4:4 F4:4 | [F] G4:2 A4:4. B4:8~ | [G7] B4:4 r:4 C5:2~ | [C] C5:4 G4:4 E4:2'] })
const styles = (s: Score) => s.measures.map((_, m) => slashAt(s, 0, 0, m)?.[0] ?? '-').join('')
const melody = (s: Score) => JSON.stringify(s.parts[0].measures.map((pm) => pm.staves[0][0].map((e) => [e.dur, e.full, e.notes.map((n) => [n.step, n.octave, n.tie])])))

describe('slashes', () => {
  it('stand on the beats of every metre', () => {
    const at = (meter: Meter, pickup?: number) => {
      const s = tinyScore({ title: '', meter, voices: ['R | R'], ...(pickup && { pickup }) })
      const b = slashBeats(s, 0)
      expect(b.reduce((a, x) => a + x.len, 0)).toBe(pickup ?? (meter.beats * PPQ * 4) / meter.unit)
      return b.map((x) => x.dur.base + '.'.repeat(x.dur.dots)).join(' ')
    }
    expect(at({ beats: 4, unit: 4 })).toBe('4 4 4 4')
    expect(at({ beats: 2, unit: 2 })).toBe('4 4 4 4')
    expect(at({ beats: 6, unit: 8 })).toBe('4. 4.')
    expect(at({ beats: 3, unit: 8 })).toBe('8 8 8')
    expect(at({ beats: 4, unit: 4 }, PPQ * 1.5)).toBe('8 4')
  })
  it('replace the notes on the page and leave them in the score', () => {
    const s = song()
    const before = melody(s)
    slashBars(s, bars(1), 'beats')
    slashBars(s, bars(2), 'rhythm')
    expect(melody(s)).toBe(before)
    const mei = new DOMParser().parseFromString(toMei(s), 'text/xml')
    const m = [...mei.getElementsByTagName('measure')]
    const heads = (i: number) => [...m[i].getElementsByTagName('note')].map((n) => n.getAttribute('head.shape') ?? 'n').join()
    expect(heads(0)).toBe('n,n,n,n')
    expect(heads(1)).toBe('slash,slash,slash,slash')
    expect([...m[1].getElementsByTagName('chord')].every((c) => c.getAttribute('stem.visible') === 'false')).toBe(true)
    expect(heads(2)).toBe('slash,slash')
    expect(m[2].getElementsByTagName('rest')).toHaveLength(1)
    // no tie leads out of or into the slashes, and the chord names stay
    expect(mei.getElementsByTagName('tie')).toHaveLength(0)
    expect(mei.getElementsByTagName('harm')).toHaveLength(4)
    slashBars(s, bars(1, 2), undefined)
    expect(s.parts[0].measures.some((pm) => 'slash' in pm)).toBe(false)
    expect(new DOMParser().parseFromString(toMei(s), 'text/xml').getElementsByTagName('tie')).toHaveLength(2)
    expect(drawn(s)).toBe(s)
  })
  it('leave no hyphen that leads to hidden words', () => {
    const s = tinyScore({ title: '', voices: ['C4:2 D4:2 | E4:1 | F4:1'], lyrics: ['oh won-der-ful'] })
    slashBars(s, bars(1), 'beats')
    const of = (x: Score) => x.parts[0].measures[0].staves[0][0].map((e) => e.lyrics?.[0]?.syl)
    expect([of(drawn(s)), of(s)]).toEqual([['single', 'single'], ['single', 'begin']])
  })
  it('are written over by notes, and only by them', () => {
    const s = song()
    slashBars(s, bars(0, 1), 'beats')
    slashBars(s, bars(2), 'rhythm')
    expect(hiddenIds(s).size).toBe(7)
    E.writeAt(s, L, 1, 0, { base: 4, dots: 0 }, { notes: [note({ step: 'C', alter: 0, octave: 5 })] })
    E.writeAt(s, L, 2, 0, { base: 8, dots: 0 }, { notes: [note({ step: 'C', alter: 0, octave: 5 })] })
    expect(styles(s)).toBe('b-r-')
    // new pitches are given to notes that can be seen
    expect(E.noteFrom(s, L, 2, 0)?.pos.m).toBe(3)
    expect(validate(s)).toEqual([])
  })
  it('go along when bars are copied, moved and counted anew', () => {
    const s = song()
    slashBars(s, bars(1), 'beats')
    slashBars(s, bars(2), 'rhythm')
    E.duplicateMeasures(s, 1, 2)
    expect(styles(s)).toBe('-brbr-')
    pasteBars(s, 0, 0, copyBars(s, bars(1, 2)))
    expect(styles(s)).toBe('brrbr-')
    pasteBars(s, 1, 0, copyBars(s, bars(5)))
    expect(styles(s)).toBe('b-rbr-')
    clearBars(s, bars(0))
    expect(styles(s)).toBe('--rbr-')
    E.insertMeasures(s, 3, 1)
    expect(styles(s)).toBe('--r-br-')
    const t = song()
    slashBars(t, bars(2, 3), 'beats')
    E.setMeter(t, 0, { beats: 2, unit: 4 })
    expect(styles(t)).toBe('----bbbb')
    E.setMeter(t, 0, { beats: 4, unit: 4 })
    expect(styles(t)).toBe('--bb')
    E.scaleDurations(t, 2)
    expect(styles(t)).toBe('----bbbb')
    expect(validate(t)).toEqual([])
  })
  it('silence the notes; a rhythm is played by the chords', () => {
    const s = song()
    const plain = buildTimeline(s)
    slashBars(s, bars(1), 'beats')
    slashBars(s, bars(2), 'rhythm')
    const tl = buildTimeline(s)
    const own = (t0: number, t1: number) => tl.notes.filter((n) => n.part === 0 && n.t >= t0 && n.t < t1).length
    expect([own(0, 4), own(4, 8), own(8, 12), own(12, 16)]).toEqual([4, 0, 0, 3])
    const hits = (tl: typeof plain, t0: number, t1: number) => [...new Set(tl.notes.filter((n) => n.part < 0 && n.t >= t0 - 1e-3 && n.t < t1 - 0.05).map((n) => Math.round((n.t - t0) * 4) / 4))]
    // on the beats as before, then a quarter, a rest and a half note tied over the bar line
    expect(hits(tl, 4, 8)).toEqual(hits(plain, 4, 8))
    expect(hits(tl, 8, 12)).toEqual([0, 2])
    expect(hits(tl, 12, 16)).toEqual(hits(plain, 12, 16))
    const rest = tl.notes.filter((n) => n.part < 0 && n.t < 9.99 && n.t + n.dur > 9.01)
    expect(rest).toEqual([])
    // a short note tied over the bar line brings the next chord early
    const push = tinyScore({ title: '', tempo: 60, voices: ['[C] C4:2. r:8 C4:8~ | [F] C4:4 r:2.'] })
    slashBars(push, bars(0, 1), 'rhythm')
    const early = buildTimeline(push).notes.filter((n) => n.part < 0 && Math.abs(n.t - 3.5) < 0.06).map((n) => n.midi % 12)
    expect([...new Set(early)].sort((a, b) => a - b)).toEqual([0, 5, 9])
  })
  it('come back from files', () => {
    const s = song()
    slashBars(s, bars(0, 1), 'beats')
    slashBars(s, bars(2), 'rhythm')
    const x = fromMusicXml(toMusicXml(s))
    expect(styles(x)).toBe('bbr-')
    expect(melody(x)).toBe(melody(s))
    // other programs may only write the heads
    const heads = fromMusicXml(toMusicXml(s).replace(/<measure-style>.*?<\/measure-style>/g, ''))
    expect(styles(heads)).toBe('--r-')
    const m = fromMuseScore(toMuseScore(s))
    expect(styles(m)).toBe('bbr-')
    expect(voiceOf(m, L, 0)).toHaveLength(4)
    expect(voiceOf(m, L, 2).map((e) => e.dur.base)).toEqual([4, 4, 2])
    expect(validate(m)).toEqual([])
  })
  it('in one staff of several', () => {
    const s = tinyScore({ title: '', instruments: ['Piano'], voices: ['C4:1 | C4:1 | C4:1'] })
    expect(s.parts[0].clefs).toHaveLength(2)
    slashBars(s, { from: 1, to: 1, top: 1, bottom: 1 }, 'beats')
    const x = fromMusicXml(toMusicXml(s))
    expect([0, 1].map((st) => [0, 1, 2].map((m) => slashAt(x, 0, st, m)))).toEqual([[undefined, undefined, undefined], [undefined, 'beats', undefined]])
  })
})
