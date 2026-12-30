import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { abcWords, fromMei } from '../src/io/foreign'
import { fromMusicXml } from '../src/io/musicxml-read'
import { fromMuseScore } from '../src/io/musescore'
import { toMei } from '../src/io/mei'
import { toMusicXml } from '../src/io/musicxml-write'
import { validate } from '../src/model/score'
import type { Score } from '../src/model/types'
import { dump, richScore, withoutBreaks } from './helpers'

const bars = (x: Score) =>
  dump(withoutBreaks(x)).split('\n').filter((l) => /^\d+: /.test(l)).map((l) => l.replace(/\["[^\]]*\]/g, '').replace(/"[^"]*"/g, '').replace(/\d+\[.*?\]/g, '').replace(/acc|fermata|mf|,|g[A-G]\d|break|join/g, '').replace(/ +/g, ' '))

it('reads MEI', () => {
  const s = richScore()
  s.parts = s.parts.slice(0, 1)
  const b = fromMei(toMei(s))
  expect(validate(b)).toEqual([])
  expect(bars(b)).toEqual(bars(s))
  expect(b.after).toBe(s.after)
})
it('reads the words after the music', () => {
  const s = richScore()
  s.title = ''
  const xml = toMusicXml(s)
  expect(fromMusicXml(xml)).toMatchObject({ title: '', after: s.after })
  // MuseScore takes text that has a place for a part of the heading
  expect(xml).toMatch(/<credit><credit-type>lyrics<\/credit-type><credit-words xml:space="preserve">2\. /)
  // in files of other programs it need not say what it is
  const other = xml.replace('<credit-type>lyrics</credit-type>', '').replace('<part-list>', '<credit><credit-words font-size="20">2 Hearts</credit-words></credit><part-list>')
  expect(fromMusicXml(other)).toMatchObject({ title: '2 Hearts', after: s.after })
  expect(abcWords('%abc\nX:1\nT:A\nK:C\nCDEF|\nw:a b c d\nW: 2. more words\r\nW:go on\nW:\nW: 3. last\n\nX:2\nK:C\nC|\nW: no')).toBe('2. more words\ngo on\n\n3. last')
})
it.runIf(existsSync('/usr/bin/musescore3'))('reads MuseScore files', () => {
  const s = richScore()
  const dir = mkdtempSync(join(tmpdir(), 'nz-'))
  writeFileSync(join(dir, 'a.musicxml'), toMusicXml(s))
  execFileSync('musescore3', ['-o', join(dir, 'b.mscx'), join(dir, 'a.musicxml')], { env: { ...process.env, QT_QPA_PLATFORM: 'offscreen' }, stdio: 'pipe' })
  const b = fromMuseScore(readFileSync(join(dir, 'b.mscx'), 'utf8'))
  expect(validate(b)).toEqual([])
  expect(bars(b)).toEqual(bars(s))
  expect(b.parts[0].measures[1].chords.length).toBe(1)
  expect(b.measures[0].key?.fifths).toBe(1)
})

it('the title comes from the work when the file itself has none', () => {
  const s = fromMei(`<mei xmlns="http://www.music-encoding.org/ns/mei"><meiHead><fileDesc><titleStmt><title/></titleStmt></fileDesc><workList><work><title>Speed the Test</title><composer>Anon</composer></work></workList></meiHead><music><body><mdiv><score><scoreDef keysig="2s" meter.count="4" meter.unit="4"><staffGrp><staffDef n="1" lines="5" clef.shape="G" clef.line="2"/></staffGrp></scoreDef><section><measure n="1"><staff n="1"><layer n="1"><note dur="1" pname="d" oct="4"/></layer></staff></measure></section></score></mdiv></body></music></mei>`)
  expect([s.title, s.composer, s.measures.length]).toEqual(['Speed the Test', 'Anon', 1])
})
