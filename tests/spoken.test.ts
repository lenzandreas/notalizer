import { beforeAll, describe, expect, it } from 'vitest'
import { channelFor } from '../src/audio/channels'
import { fromMidi, toMidi } from '../src/io/midi'
import { fromMei } from '../src/io/foreign'
import { toMei } from '../src/io/mei'
import { fromMuseScore } from '../src/io/musescore'
import { toMuseScore } from '../src/io/musescore-write'
import { fromMusicXml } from '../src/io/musicxml-read'
import { toMusicXml } from '../src/io/musicxml-write'
import { accidentals } from '../src/model/accidentals'
import { addNote, changeInstrument, movePitch, repitch, setAlter, toggleSpoken, transposeScore } from '../src/model/edit'
import { instrument } from '../src/model/score'
import { putSlash } from '../src/model/slash'
import { setTab, tabOf } from '../src/model/tab'
import { buildTimeline } from '../src/model/timeline'
import { tinyScore } from '../src/model/tiny'
import type { Score } from '../src/model/types'
import { engrave } from '../src/render/engrave'

const evs = (s: Score, part = 0) => s.parts[part].measures.flatMap((m) => m.staves[0][0])
const marks = (s: Score, part = 0) => evs(s, part).map((e) => e.notes.map((n) => `${n.step}${n.octave}${n.spoken ? 'x' : ''}`).join('+') || 'r')
const song = () => tinyScore({ title: 'Test', voices: ['C5:4 D5:4 E5:4 F5:4 | G4:2 A4:2'] })
/** The second, third and fifth note are spoken */
const talk = () => {
  const s = song()
  toggleSpoken(s, [1, 2, 4].map((i) => evs(s)[i].id))
  return s
}
const LINE = ['C5', 'D5x', 'E5x', 'F5', 'G4x', 'A4']

describe('spoken notes', () => {
  it('are switched on together, and off when all are', () => {
    const s = talk()
    expect(marks(s)).toEqual(LINE)
    const ids = [0, 1].map((i) => evs(s)[i].id)
    toggleSpoken(s, ids)
    expect(marks(s).slice(0, 2)).toEqual(['C5x', 'D5x'])
    toggleSpoken(s, ids)
    expect(marks(s).slice(0, 2)).toEqual(['C5', 'D5'])
    expect('spoken' in evs(s)[0].notes[0]).toBe(false)
  })
  it('include what is tied to them', () => {
    const s = tinyScore({ title: 'Test', voices: ['C5:2 G4:2~ | G4:1~ | G4:2 A4:2'] })
    if (!evs(s)[1].notes[0].tie) for (const i of [1, 2]) evs(s)[i].notes[0].tie = true
    toggleSpoken(s, [evs(s)[2].id])
    expect(marks(s)).toEqual(['C5', 'G4x', 'G4x', 'G4x', 'A4'])
    expect(buildTimeline(s).notes.filter((n) => n.spoken)).toHaveLength(1)
  })
  it('leave drums alone', () => {
    const s = song()
    s.parts[0].percussion = true
    toggleSpoken(s, evs(s).map((e) => e.id))
    expect(marks(s).join()).not.toContain('x')
  })
  it('stay in their place when the song is transposed', () => {
    const s = talk()
    transposeScore(s, 2)
    const now = marks(s)
    expect([now[1], now[2], now[4]]).toEqual(['D5x', 'E5x', 'G4x'])
    expect(now[0]).toBe('D5')
    const t = talk()
    changeInstrument(t, 0, instrument('Clarinet in B♭'))
    expect(marks(t)[1]).toBe('D5x')
    expect(marks(t)[0]).toBe('D5')
  })
  it('have no accidentals and none that count for others', () => {
    const s = talk()
    const [, d, e] = evs(s)
    setAlter(s, [d.id], undefined, 1)
    expect(d.notes[0].alter).toBe(0)
    d.notes[0].alter = 1
    e.notes[0] = { ...e.notes[0], step: 'D', spoken: undefined }
    expect(accidentals(s, 0, 0, 0).size).toBe(0)
  })
  it('move by steps of the staff', () => {
    const s = talk()
    movePitch(s, [evs(s)[1].id], undefined, 1, 'semi')
    expect(marks(s)[1]).toBe('E5x')
  })
  it('stay spoken with new pitches and more notes', () => {
    const s = talk()
    repitch(s, evs(s)[1].id, [{ step: 'B', alter: 0, octave: 4 }])
    addNote(s, evs(s)[2].id, { step: 'G', alter: 0, octave: 5 })
    expect(marks(s).slice(1, 3)).toEqual(['B4x', 'E5x+G5x'])
  })
  it('are clicks in time, one for a chord, as loud as the part', () => {
    const s = talk()
    addNote(s, evs(s)[2].id, { step: 'G', alter: 0, octave: 5 })
    s.parts[0].volume = 0.5
    const tl = buildTimeline(s)
    const clicks = tl.notes.filter((n) => n.spoken)
    expect(clicks.map((n) => n.id)).toEqual([1, 2, 4].map((i) => evs(s)[i].id))
    expect(new Set(clicks.map((n) => n.midi)).size).toBe(1)
    expect(clicks.every((n) => channelFor(s, n) === 9)).toBe(true)
    expect(clicks[0].vel).toBeCloseTo(tl.notes.find((n) => n.id === evs(s)[3].id)!.vel * 0.5, 1)
    // in MIDI files they are drums as well
    const back = fromMidi(toMidi(s))
    expect(back.parts.some((p) => p.percussion)).toBe(true)
    expect(back.parts.find((p) => !p.percussion)!.measures.flatMap((m) => m.staves[0][0]).filter((e) => e.notes.length)).toHaveLength(3)
  })
  it('have no fret', () => {
    const s = talk()
    setTab(s.parts[0], 'guitar')
    const { frets } = tabOf(s, 0)!
    expect(evs(s).map((e) => frets.has(e.notes[0].id))).toEqual([true, false, false, true, false, true])
  })
})

describe('spoken notes in files', () => {
  it('come back from MusicXML and MuseScore', () => {
    for (const tab of [false, true]) {
      const s = talk()
      if (tab) setTab(s.parts[0], 'guitar')
      expect(marks(fromMusicXml(toMusicXml(s)))).toEqual(LINE)
      expect(marks(fromMuseScore(toMuseScore(s)))).toEqual(LINE)
    }
  })
  it('come back from MEI', () => expect(marks(fromMei(toMei(talk())))).toEqual(LINE))
  it('are remembered below slashes', () => {
    const s = talk()
    putSlash(s.parts[0].measures[0], 0, 'rhythm')
    expect(marks(fromMusicXml(toMusicXml(s)))).toEqual(LINE)
  })
  it('come from other programs', () => {
    const xml = toMusicXml(talk()).replace(/<\?notalizer[^>]*\?>/g, '').replace(/<miscellaneous>.*?<\/miscellaneous>/s, '')
    expect(marks(fromMusicXml(xml))).toEqual(LINE)
  })
  it('are not the muted notes of a tablature', () => {
    const s = song()
    setTab(s.parts[0], 'guitar')
    const xml = toMusicXml(s).replace(/<miscellaneous>.*?<\/miscellaneous>/s, '').replace(/(<type>quarter<\/type>)(?=.*?<staff>)/gs, '$1<notehead>x</notehead>')
    expect(xml).toContain('<notehead>x</notehead>')
    expect(marks(fromMusicXml(xml)).join()).not.toContain('x')
  })
})

describe('spoken notes on paper', () => {
  let svg = ''
  beforeAll(async () => {
    const s = tinyScore({ title: 'Test', voices: ['C5:1 | G4:2 A4:2 | C5:4 D5:4 E5:4 F5:4'] })
    toggleSpoken(s, evs(s).map((e) => e.id))
    svg = (await engrave(s)).pages[0]
  })
  it('have heads by which long ones are told from short ones', () => {
    // whole, half and black
    for (const glyph of ['E0B5', 'E0B6', 'E0A9']) expect(svg).toContain(glyph)
  })
})
