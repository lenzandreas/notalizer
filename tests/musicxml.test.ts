import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { fromMusicXml } from '../src/io/musicxml-read'
import { toMusicXml } from '../src/io/musicxml-write'
import { validate } from '../src/model/score'
import { tinyScore } from '../src/model/tiny'
import { dump, richScore, withoutBreaks } from './helpers'

it('round-trips everything through MusicXML', () => {
  const s = richScore()
  expect(validate(s)).toEqual([])
  const back = fromMusicXml(toMusicXml(s))
  expect(validate(back)).toEqual([])
  expect(dump(back)).toBe(dump(s))
})
it('keeps what is muted and which bars are marked', () => {
  const s = richScore()
  s.parts[0].mute = true
  s.parts[1].solo = true
  s.measures[0].check = 'later'
  s.measures[2].check = 'rhythm'
  const back = fromMusicXml(toMusicXml(s))
  expect(back.parts.map((p) => [p.mute, p.solo])).toEqual(s.parts.map((p) => [p.mute, p.solo]))
  expect(back.measures.map((m) => m.check)).toEqual(s.measures.map((m) => m.check))
})
it('rejects files that are not scores', () => {
  expect(() => fromMusicXml('<html/>')).toThrow(/not a MusicXML/)
  expect(() => fromMusicXml('nonsense')).toThrow(/not valid XML/)
})
// cross-check with an independent program when it is installed
it.runIf(existsSync('/usr/bin/musescore3'))('survives a trip through MuseScore', () => {
  const s = withoutBreaks(richScore())
  const dir = mkdtempSync(join(tmpdir(), 'nz-'))
  writeFileSync(join(dir, 'a.musicxml'), toMusicXml(s))
  execFileSync('musescore3', ['-o', join(dir, 'b.musicxml'), join(dir, 'a.musicxml')], { env: { ...process.env, QT_QPA_PLATFORM: 'offscreen' }, stdio: 'pipe' })
  const back = fromMusicXml(readFileSync(join(dir, 'b.musicxml'), 'utf8'))
  expect(validate(back)).toEqual([])
  const notes = (x: typeof s) => dump(x).split('\n').filter((l) => /^\d+: /.test(l)).map((l) => l.replace(/^\d+: \S* /, '').replace(/\d+\[.*?\]/g, '').replace(/"[^"]*"(?!\/)/g, (m) => (m.includes('/') ? m : '')).replace(/break|join/g, '').trim())
  expect(notes(back)).toEqual(notes(s))
  // the verses after the music do not get into the heading
  expect([back.title, back.composer, back.lyricist]).toEqual([s.title, s.composer, s.lyricist])
})
it('writes the accidentals that are printed', () => {
  const s = tinyScore({ title: '', instruments: ['Voice'], voices: ['F#4:4 F#4:4 F4:4 F5:4 | F#4:1~ | F#4:2 F#4:2 | F4:1'] })
  const got = [...toMusicXml(s).matchAll(/<measure |<note>.*?<\/note>/gs)].map(([x]) => (x.startsWith('<m') ? '|' : (/<accidental>(\w+)/.exec(x)?.[1] ?? '-'))).join(' ')
  expect(got).toBe('| sharp - natural - | sharp | - sharp | -')
})
