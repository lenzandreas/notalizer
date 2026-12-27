import { expect, test } from 'vitest'
import { PPQ } from '../src/model/types'
import { printed, type PageArt } from '../src/omr/page'
import { levelPage } from '../src/omr/raster'
import { likelyMeter, makeMeasureVoice, type Written } from '../src/omr/rhythm'

/** A page with staves, each given by the height of its first line at the left; `dark` is how strong the lines are. */
function page(tops: number[], { slope = 0, dark = 1, s = 18 } = {}) {
  const [width, height] = [1600, 1200]
  const data = new Uint8Array(width * height).fill(250)
  const dot = (x: number, y: number, v: number) => (data[Math.round(y) * width + x] = 250 - 230 * v)
  const line = (x0: number, x1: number, y: number, v = dark) => {
    for (let x = x0; x < x1; x++) for (const d of [0, 1]) dot(x, y + (x - width / 2) * slope + d, v)
  }
  for (const y of tops) for (let k = 0; k < 5; k++) line(120, 1480, y + k * s)
  return { width, height, data, line }
}
test('staves are found and made level', () => {
  const tops = [200, 500, 800]
  for (const look of [{}, { slope: 0.02 }, { slope: -0.012, dark: 0.25 }]) {
    const r = levelPage(page(tops, look))!
    expect(r.s).toBeCloseTo(18, 0)
    expect(r.staves).toHaveLength(3)
    for (const st of r.staves) {
      expect(Math.abs(st.x0 - 120)).toBeLessThan(18)
      expect(Math.abs(st.x1 - 1480)).toBeLessThan(18)
      st.lines.slice(1).forEach((y, i) => expect(Math.abs(y - st.lines[i] - 18)).toBeLessThan(1.5))
    }
    // and points on them are found again in the crooked picture
    r.staves.forEach((st, i) => {
      for (const x of [200, 800, 1400]) {
        const [px, py] = r.origin(x, st.lines[4])
        expect(Math.abs(py - (tops[i] + 72 + (px - 800) * (look.slope ?? 0)))).toBeLessThan(3)
      }
    })
  }
})
test('ledger lines above each other are not a staff', () => {
  const p = page([400, 800])
  for (let x = 200; x < 1400; x += 110) for (let k = 1; k < 6; k++) p.line(x, x + 50, 400 - k * 18)
  expect(levelPage(p)!.staves).toHaveLength(2)
})
test('a page without music has no staves', () => {
  expect(levelPage(page([]))).toBeUndefined()
})
test('a scan is brought to the size of a printed page', () => {
  const art: PageArt = { width: 2400, height: 3400, space: 20, raster: true, h: [{ x0: 100, x1: 2300, y0: 400, y1: 400, w: 2 }], v: [], slants: [], blobs: [], words: [{ text: 'la', x0: 200, x1: 240, y: 600, size: 40, bold: false, italic: false }] }
  const p = printed(art)
  expect(p).toMatchObject({ width: 600, height: 850, h: [{ x0: 25, x1: 575, y0: 100, w: 0.5 }], words: [{ text: 'la', x0: 50, y: 150, size: 10 }] })
  // only once
  expect(printed(p)).toBe(p)
})

const beam = () => ({ x0: 0, x1: 0, y0: 0, y1: 0, w: 0 })
/** Notes of one voice; those in brackets share a beam */
const bar = (...list: (number | number[])[]): Written[] => {
  let x = 0
  const note = (base: number, b?: Written['beam']) => ({ x: (x += 30), xc: x + 5, x1: x + 10, base, dots: 0, heads: [{}], y: 0, up: true, beam: b }) as Written
  return list.flatMap((q) => {
    const b = beam()
    return Array.isArray(q) ? q.map((v) => note(v, b)) : [note(q)]
  })
}
test('triplets without a number are recognised', () => {
  const fits = (g: Written[], len = PPQ * 4) => makeMeasureVoice(g, len).ok
  expect(fits(bar([8, 8, 8], [8, 8, 8], [8, 8, 8], [8, 8, 8]))).toBe(true)
  expect(fits(bar([16, 16, 16, 16, 16, 16], 4, 2))).toBe(true)
  expect(fits(bar(2, 8, 8, 8, 4))).toBe(true)
  expect(fits(bar(2, 2, 4))).toBe(false)
})
test('the metre follows from the bars if the page does not tell it', () => {
  const many = (f: () => Written[]) => likelyMeter(Array.from({ length: 6 }, f))
  expect(many(() => bar(4, 4, 4))).toEqual({ beats: 3, unit: 4 })
  expect(many(() => bar([8, 8, 8], [8, 8, 8]))).toEqual({ beats: 6, unit: 8 })
  expect(many(() => bar(4, [8, 8]))).toEqual({ beats: 2, unit: 4 })
  // four quarters are taken for granted
  expect(many(() => bar(4, 4, 2))).toBeUndefined()
})
