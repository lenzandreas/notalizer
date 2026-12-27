import { expect, test } from 'vitest'
import { deleteMeasures, insertMeasures, transposeScore } from '../src/model/edit'
import { amazingGrace } from '../src/model/demos'
import { newScore } from '../src/model/score'
import { placeOf, type PageArt } from '../src/omr/page'
import { alike, barAt, runs } from '../src/ui/places'

/** Eight bars, four in a line, the second line lower on the page */
function scanned() {
  const s = newScore()
  while (s.measures.length < 8) insertMeasures(s, s.measures.length, 1)
  if (s.measures.length > 8) deleteMeasures(s, 8, s.measures.length - 1)
  const places = Object.fromEntries(s.measures.map((q, m) => [q.id, { page: 0, x0: 0.1 + (m % 4) * 0.2, x1: 0.3 + (m % 4) * 0.2, y0: m < 4 ? 0.2 : 0.5, y1: m < 4 ? 0.3 : 0.6 }]))
  return { s, places }
}
test('bars next to each other are joined line by line', () => {
  const { s, places } = scanned()
  const r = runs(s, places, 2, 5)
  expect(r).toHaveLength(2)
  expect(r[0]).toMatchObject({ x0: 0.5, y0: 0.2 })
  expect(r[0].x1).toBeCloseTo(0.9)
  expect(r[1].x1).toBeCloseTo(0.5)
  expect(runs(s, places, -1, -2)).toEqual([])
})
test('a point leads to its bar, also from between the lines', () => {
  const { s, places } = scanned()
  expect(barAt(s, places, 0, 0.35, 0.25)).toBe(1)
  expect(barAt(s, places, 0, 0.35, 0.36)).toBe(1)
  expect(barAt(s, places, 0, 0.35, 0.47)).toBe(5)
  expect(barAt(s, places, 0, 0.05, 0.25)).toBeUndefined()
  expect(barAt(s, places, 1, 0.35, 0.25)).toBeUndefined()
})
test('places stay with their bars when others come and go', () => {
  const { s, places } = scanned()
  insertMeasures(s, 1, 1)
  expect(runs(s, places, 1, 1)).toEqual([])
  expect(barAt(s, places, 0, 0.35, 0.25)).toBe(2)
  deleteMeasures(s, 0, 1)
  expect(barAt(s, places, 0, 0.35, 0.25)).toBe(0)
  expect(barAt(s, places, 0, 0.15, 0.25)).toBeUndefined()
})
test('a score is recognised after corrections and in another key', () => {
  const s = amazingGrace()
  expect(alike(s, s)).toBe(1)
  const d = structuredClone(s)
  d.parts[0].measures.slice(0, 5).forEach((m) => m.staves[0][0].forEach((e) => e.notes.forEach((n) => (n.step = 'C'))))
  expect(alike(s, d)).toBeGreaterThan(0.55)
  const up = structuredClone(s)
  transposeScore(up, 3)
  expect(alike(s, up)).toBe(1)
})
test('a box on the level page is found on the crooked one', () => {
  const art: PageArt = { width: 600, height: 800, h: [], v: [], slants: [], blobs: [], words: [] }
  const b = { x0: 60, x1: 120, y0: 80, y1: 160 }
  const flat = placeOf(art, 2, b)
  expect(flat).toEqual({ page: 2, x0: 0.1, x1: 0.2, y0: 0.1, y1: 0.2 })
  // everything a tenth lower at the right edge
  const [cols, rows] = [3, 5]
  const at = Float32Array.from(Array.from({ length: cols * rows }, (_, i) => [(i % cols) / 2, Math.floor(i / cols) / 4 + ((i % cols) / 2) * 0.1]).flat())
  const p = placeOf({ ...art, origin: { cols, rows, at } }, 0, b)
  expect(p.y0).toBeCloseTo(0.11)
  expect(p.y1).toBeCloseTo(0.22)
  expect(p.x1).toBeCloseTo(0.2)
})
