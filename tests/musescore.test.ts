import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { expect, it } from 'vitest'
import { fromMuseScore } from '../src/io/musescore'
import { toMscz, toMuseScore } from '../src/io/musescore-write'
import { fromMusicXml } from '../src/io/musicxml-read'
import { validate } from '../src/model/score'
import { compare } from './omr/compare'
import { richScore } from './helpers'

const all = { pitches: 1, notes: 1, chords: 1, lyrics: 1, bars: 1 }
/** A bar of version 3 with the given content, after a bar with one whole note */
const file = (bars: string, version = '3.02') =>
  `<museScore version="${version}"><Score><Part><Staff id="1"/><Instrument><longName>Voice</longName></Instrument></Part><Staff id="1">${bars}</Staff></Score></museScore>`
const chord = (pitch: number, tpc: number, more = '', dur = 'quarter') => `<Chord><durationType>${dur}</durationType>${more}<Note><pitch>${pitch}</pitch><tpc>${tpc}</tpc></Note></Chord>`
const melody = (s: ReturnType<typeof fromMuseScore>) => s.parts[0].measures.map((m) => m.staves[0][0].map((e) => (e.notes.length ? e.notes.map((n) => n.step + n.octave).join('+') : 'r') + ':' + (e.full ? 'bar' : e.dur.base + '.'.repeat(e.dur.dots))).join(' '))

it('writes MuseScore files that open again without loss', () => {
  const s = richScore()
  const b = fromMuseScore(strFromU8(unzipSync(toMscz(s))['score.mscx']))
  expect(validate(b)).toEqual([])
  expect(compare(s, b)).toEqual(all)
  expect([b.title, b.composer, b.lyricist]).toEqual([s.title, s.composer, s.lyricist])
  expect(b.measures.map((m) => [m.volta, m.jump, m.section, m.barline, m.repeatEnd])).toEqual(s.measures.map((m) => [m.volta, m.jump, m.section, m.barline, m.repeatEnd]))
  expect(b.parts.map((p) => p.spans.map((x) => x.kind).sort())).toEqual(s.parts.map((p) => p.spans.map((x) => x.kind).sort()))
})
it.runIf(existsSync('/usr/bin/musescore3'))('MuseScore itself reads the same music from them', () => {
  const s = richScore()
  const dir = mkdtempSync(join(tmpdir(), 'nz-'))
  writeFileSync(join(dir, 'a.mscz'), toMscz(s))
  execFileSync('musescore3', ['-o', join(dir, 'b.musicxml'), join(dir, 'a.mscz')], { env: { ...process.env, QT_QPA_PLATFORM: 'offscreen' }, stdio: 'pipe' })
  expect(compare(s, fromMusicXml(readFileSync(join(dir, 'b.musicxml'), 'utf8')))).toEqual(all)
})
it('small notes after a note take no time', () => {
  const s = fromMuseScore(file(`<Measure><voice><TimeSig><sigN>2</sigN><sigD>4</sigD></TimeSig>${chord(62, 16, '<grace16after/>', '16th')}${chord(60, 14)}${chord(64, 18)}</voice></Measure>`))
  expect(melody(s)).toEqual(['C4:4 E4:4'])
  expect(s.parts[0].measures[0].staves[0][0][1].graces?.[0].notes[0].step).toBe('D')
})
it('tremolo pairs, ottavas and chords between the notes', () => {
  const trem = `<Measure><voice><TimeSig><sigN>2</sigN><sigD>4</sigD></TimeSig>${chord(60, 14, '<duration>1/4</duration><Tremolo><subtype>c32</subtype></Tremolo>', 'half')}${chord(67, 15, '<duration>1/4</duration>', 'half')}</voice></Measure>`
  const up = `<Measure><voice><Spanner type="Ottava"><Ottava><subtype>8va</subtype></Ottava><next><location><fractions>1/4</fractions></location></next></Spanner><Harmony><root>14</root></Harmony><location><fractions>1/4</fractions></location><Harmony><root>15</root><name>7</name></Harmony><location><fractions>-1/4</fractions></location>${chord(72, 14)}${chord(74, 16)}</voice></Measure>`
  const s = fromMuseScore(file(trem + up))
  expect(melody(s)).toEqual(['C4:4 G4:4', 'C6:4 D5:4'])
  expect(s.parts[0].measures[1].chords.map((c) => [c.root.step + c.kind, c.tick / 10080])).toEqual([['C', 0], ['G7', 1]])
})
it('reads the older format of MuseScore 2', () => {
  const s = fromMuseScore(
    file(
      `<Measure number="1"><TimeSig><sigN>2</sigN><sigD>4</sigD></TimeSig><Volta id="7"><endings>1</endings></Volta><Tuplet id="1"><normalNotes>2</normalNotes><actualNotes>3</actualNotes></Tuplet>${[60, 62, 64].map((p, i) => chord(p, [14, 16, 18][i], '<Tuplet>1</Tuplet>', 'eighth')).join('')}<Chord><durationType>quarter</durationType><Slur type="start" id="3"/><Note><Tie id="5"/><pitch>65</pitch><tpc>13</tpc></Note></Chord>` +
        `<tick>0</tick><Chord><track>1</track><durationType>half</durationType><Note><pitch>48</pitch><tpc>14</tpc></Note></Chord></Measure>` +
        `<Measure number="2"><endSpanner id="7"/><Chord><durationType>half</durationType><Slur type="stop" id="3"/><Note><endSpanner id="5"/><pitch>65</pitch><tpc>13</tpc></Note></Chord></Measure>`,
      '2.06',
    ),
  )
  expect(validate(s)).toEqual([])
  expect(melody(s)).toEqual(['C4:8 D4:8 E4:8 F4:4', 'F4:2'])
  const bar = s.parts[0].measures[0].staves[0]
  expect(bar[0].map((e) => e.tuplet?.num)).toEqual([3, 3, 3, undefined])
  expect(bar[0][3].notes[0].tie).toBe(true)
  expect(bar[1][0].notes[0]).toMatchObject({ step: 'C', octave: 3 })
  expect(s.parts[0].spans.map((x) => x.kind)).toEqual(['slur'])
  expect(s.measures.map((m) => m.volta)).toEqual([[1], undefined])
})
