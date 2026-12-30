import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { fromMei } from '../src/io/foreign'
import { fromMuseScore } from '../src/io/musescore'
import { toMei } from '../src/io/mei'
import { toMusicXml } from '../src/io/musicxml-write'
import { validate } from '../src/model/score'
import type { Score } from '../src/model/types'
import { dump, richScore } from './helpers'

const bars = (x: Score) =>
  dump(x).split('\n').filter((l) => /^\d+: /.test(l)).map((l) => l.replace(/\["[^\]]*\]/g, '').replace(/"[^"]*"/g, '').replace(/\d+\[.*?\]/g, '').replace(/acc|fermata|mf|,|g[A-G]\d|break|join/g, '').replace(/ +/g, ' '))

it('reads MEI', () => {
  const s = richScore()
  s.parts = s.parts.slice(0, 1)
  // the notation has no new lines and headings between words
  for (const e of s.parts[0].measures.flatMap((m) => m.staves.flat(2))) for (const x of e.lyrics ?? []) delete x?.before
  const b = fromMei(toMei(s))
  expect(validate(b)).toEqual([])
  expect(bars(b)).toEqual(bars(s))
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
