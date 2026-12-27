// @vitest-environment node
import fs from 'node:fs'
import path from 'node:path'
import { expect, it } from 'vitest'
import { amazingGrace } from '../src/model/demos'
import { alike } from '../src/ui/places'
import { makeMeasureVoice, type Written } from '../src/omr/rhythm'
import { facts } from './omr/compare'
import { readDrawing } from './omr/read'

// Two public-domain scores that MuseScore users have made, from the PDMX collection (zenodo.org/records/15571083, CC BY 4.0)
const at = (f: string) => path.join(import.meta.dirname, 'omr/fixtures', f)
const share = (want: string[], got: string[]) => {
  const left = [...got]
  const hit = want.filter((x) => {
    const i = left.indexOf(x)
    if (i >= 0) left.splice(i, 1)
    return i >= 0
  }).length
  return (2 * hit) / (want.length + got.length)
}
it('reads a fiddle tune with chord names completely', async () => {
  const want = JSON.parse(fs.readFileSync(at('reel.json'), 'utf8')) as Record<string, string[]>
  const { score } = await readDrawing(at('reel.pdf'))
  const got = facts(score)
  expect(share(want.pitches, got.pitches)).toBe(1)
  expect(share(want.chords, got.chords)).toBeGreaterThan(0.95)
})
it('reads a hymn in two voices per staff with three verses', async () => {
  const want = JSON.parse(fs.readFileSync(at('hymn.json'), 'utf8')) as Record<string, string[]>
  const { score } = await readDrawing(at('hymn.pdf'))
  // another piece with as many bars is not taken for this one
  const other = amazingGrace()
  expect(other.measures).toHaveLength(score.measures.length)
  expect(alike(score, other)).toBeLessThan(0.25)
  const got = facts(score)
  expect(share(want.pitches, got.pitches)).toBeGreaterThan(0.95)
  expect(share(want.lyrics, got.lyrics.map((l) => l.split('|')[2]))).toBeGreaterThan(0.9)
})
it('tells voices apart by time when all stems point down', () => {
  const g = (x: number, y: number, base: Written['base'], dots = 0, heads = 1): Written => ({ x, xc: x + 4, x1: x + 8, y, base, dots, heads: Array(heads).fill({}), up: false })
  // a dotted half note above; below it a dotted eighth rest, a sixteenth and two quarters, then one quarter for both
  const bar = [g(0, 0, 2, 1), g(0, 30, 8, 1, 0), g(30, 30, 16), g(50, 30, 4), g(80, 30, 4), g(110, 0, 4), g(110, 30, 4)]
  const r = makeMeasureVoice(bar, 4 * 10080)
  expect(r.ok).toBe(true)
  expect(bar.map((q) => q.at! / 10080)).toEqual([0, 0, 0.75, 1, 2, 3, 3])
})
