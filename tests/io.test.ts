import { expect, it } from 'vitest'
import { fromMidi, toMidi } from '../src/io/midi'
import { toChordPro } from '../src/io/text'
import { amazingGrace } from '../src/model/demos'
import { setPickup, writeAt } from '../src/model/edit'
import { buildScore, estimateKey } from '../src/model/quantize'
import { toMusicXml } from '../src/io/musicxml-write'
import { fromMusicXml } from '../src/io/musicxml-read'
import { instrument, newScore, note, validate, voiceOf } from '../src/model/score'
import { PPQ } from '../src/model/types'
import { dump, richScore } from './helpers'

it('round-trips a melody through MIDI', () => {
  const s = amazingGrace()
  setPickup(s, undefined)
  s.settings.chordPlayback = 'off'
  const b = fromMidi(toMidi(s))
  expect(validate(b)).toEqual([])
  const strip = (x: typeof s) => dump(x).split('\n').filter((l) => /^\d+: /.test(l)).map((l) => l.replace(/\["[^\]]*\]/g, '').replace(/\d+\[[^\]]*\]/g, ''))
  expect(strip(b).slice(0, -1)).toEqual(strip(s).slice(0, -1)) // the last bar is short in the original
  expect(b.measures[0]).toMatchObject({ meter: { beats: 3, unit: 4 }, key: { fifths: 1 }, tempo: 84 })
})
it('imports a multi-part MIDI file', () => {
  const b = fromMidi(toMidi(richScore()))
  expect(validate(b)).toEqual([])
  expect(b.parts.map((p) => !!p.percussion)).toContain(true)
})
it('rejects garbage', () => {
  expect(() => fromMidi(new Uint8Array([1, 2, 3, 4, 5]))).toThrow(/not a MIDI/)
})
it('quantises human timing including triplets', () => {
  let r = 5
  const j = () => ((r = (r * 16807) % 2147483647), ((r % 1000) / 1000 - 0.5) * PPQ * 0.1)
  const on = [0, 1, 1.5, 2, 2 + 1 / 3, 2 + 2 / 3, 3, 3.25, 3.5, 4]
  const notes = on.map((t, i) => ({ start: t * PPQ + (t ? j() : 0), len: ((on[i + 1] ?? 5) - t) * PPQ * 0.9, midi: 60 + i }))
  const s = buildScore({ tracks: [{ name: 'M', program: 73, notes }], key: { fifths: 0 } })
  expect(voiceOf(s, { part: 0, staff: 0, voice: 0 }, 0).map((e) => e.dur.base + (e.tuplet ? 't' : '')).join(' ')).toBe('4 8 8 8t 8t 8t 16 16 8')
})
it('estimates keys', () => {
  const h = (pcs: number[]) => Array.from({ length: 12 }, (_, i) => pcs.filter((p) => p === i).length)
  expect(estimateKey(h([7, 7, 7, 9, 11, 11, 0, 2, 2, 2, 4, 6]))).toEqual({ fifths: 1, minor: false })
  expect(estimateKey(h([9, 9, 9, 9, 11, 0, 0, 2, 4, 4, 4, 5, 8]))).toEqual({ fifths: 0, minor: true })
})
it('writes ChordPro', () => {
  const t = toChordPro(amazingGrace())
  expect(t).toContain('{key: G}')
  expect(t).toContain('A[G]mazing [G7]grace! How [C]sweet the [G]sound,')
})

it('names every key in ChordPro', () => {
  for (const [fifths, minor, name] of [[5, true, 'G#m'], [7, true, 'A#m'], [-7, true, 'Abm'], [0, true, 'Am'], [-7, false, 'Cb'], [7, false, 'C#']] as const)
    expect(toChordPro(newScore({ fifths, minor }))).toContain(`{key: ${name}}`)
})
it('reads tempo in quarters, whatever the beat of the meter is', () => {
  const xml = toMusicXml(newScore({ measures: 1, meter: { beats: 6, unit: 8 }, tempo: 80 }))
  const bare = xml.replace(/<direction [^>]*><direction-type><metronome>.*?<\/direction>/s, '<sound tempo="120"/>')
  expect(bare).not.toContain('metronome')
  expect(fromMusicXml(bare).measures[0].tempo).toBe(80)
})
it('gives every part a MIDI channel of its own', () => {
  const s = newScore({ measures: 1, instruments: Array.from({ length: 18 }, () => instrument('Flute')) })
  s.parts.forEach((p, i) => writeAt(s, { part: i, staff: 0, voice: 0 }, 0, 0, { base: 1, dots: 0 }, { notes: [note({ step: 'C', alter: 0, octave: 5 })] }) && (p.program = i))
  const data = toMidi(s)
  // port (none is the first) and channel of every track with notes
  const tracks = Buffer.from(data).toString('latin1').split('MTrk').slice(2)
  const at = tracks.map((t) => {
    const port = t.indexOf('\xff\x21\x01')
    return `${port < 0 ? 0 : t.charCodeAt(port + 3)}.${[...t].find((x) => x >= '\xc0' && x < '\xd0')!.charCodeAt(0) & 15}`
  })
  expect(new Set(at).size).toBe(18)
  expect(at.slice(8, 17)).toEqual(['0.8', '0.10', '0.11', '0.12', '0.13', '0.14', '0.15', '1.0', '1.1'])
  expect(fromMidi(data).parts.map((p) => p.program)).toEqual(s.parts.map((p) => p.program))
})
