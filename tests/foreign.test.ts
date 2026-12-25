import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { fromMei, fromMuseScore } from '../src/io/foreign'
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
