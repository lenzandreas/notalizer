// @vitest-environment node
import fs from 'node:fs'
import path from 'node:path'
import { gunzipSync } from 'node:zlib'
import { expect, test } from 'vitest'
import type { Score } from '../src/model/types'
import { compare } from './omr/compare'
import { readDrawing, readScan, textReader } from './omr/read'

const at = (f: string) => path.join(import.meta.dirname, 'omr/fixtures', f)
const want = () => JSON.parse(fs.readFileSync(at('grace.json'), 'utf8')) as Score

test('a PDF printed by MuseScore is read without mistakes', async () => {
  const { score, doubtful } = await readDrawing(at('grace.ms.pdf'))
  expect(compare(want(), score)).toEqual({ pitches: 1, notes: 1, chords: 1, lyrics: 1, bars: 1 })
  expect(score.title).toBe('Amazing Grace')
  expect(doubtful).toEqual([])
})
test('a PDF printed by LilyPond gives the right notes', async () => {
  const c = compare(want(), (await readDrawing(at('grace.ly.pdf'))).score)
  expect(c).toMatchObject({ pitches: 1, notes: 1, bars: 1 })
  // the converter to LilyPond moves some syllables
  expect(c.lyrics).toBeGreaterThan(0.9)
})
test('a scan gives notes, chords and lyrics', async () => {
  const raw = gunzipSync(fs.readFileSync(at('grace-scan.pgm.gz')))
  const [, w, h] = /^P5\s+(\d+)\s+(\d+)\s+255\s/.exec(raw.subarray(0, 40).toString('latin1'))!.map(Number)
  const text = await textReader()
  const { score } = await readScan([{ width: w, height: h, data: new Uint8Array(raw.subarray(raw.length - w * h)) }], text)
  await text.close()
  const c = compare(want(), score)
  expect(c).toMatchObject({ pitches: 1, notes: 1, bars: 1 })
  expect(c.chords).toBeGreaterThan(0.9)
  expect(c.lyrics).toBeGreaterThan(0.9)
  expect(score.title).toBe('Amazing Grace')
})
