/** Sizes on the page, and fitting a score on fewer pages. */
import { describe, expect, test } from 'vitest'
import { fromMusicXml } from '../src/io/musicxml-read'
import { toMusicXml } from '../src/io/musicxml-write'
import { toMuseScore } from '../src/io/musescore-write'
import { tinyScore } from '../src/model/tiny'
import type { Score, ScoreSettings } from '../src/model/types'
import { engrave } from '../src/render/engrave'
import { fitPages, sizesOf, tighter, USUAL } from '../src/render/fit'

const BARS = ['[C] C4:8 E4:8 G4:4 A4:8 G4:8 E4:4', '[Am] A4:4 C5:8 B4:8 A4:4 E4:4', '[F] E4:8 G4:8 A4:8 C5:8 B4:4 A4:4', '[G7] G4:2 D4:4 F4:4']
const WORDS = 'When the morn-ing breaks a-cross the riv-er and the sum-mer light is com-ing home I will wan-der through the qui-et val-ley sing-ing eve-ry song'
function song(bars: number, verses: number, set: Partial<ScoreSettings> = {}): Score {
  const music = Array.from({ length: bars }, (_, i) => BARS[i % 4]).join(' | ')
  const lyrics = Array.from({ length: verses }, (_, i) => Array(20).fill(`${'la '.repeat(i)}${WORDS}`).join(' '))
  const s = tinyScore({ title: 'Song', voices: [music], lyrics })
  Object.assign(s.settings, { verses, ...set })
  return s
}
const count = async (s: Score) => (await engrave(s)).pages.length
const barsOn = (page: string) => new Set([...page.matchAll(/id="st-(\d+)-/g)].map((m) => m[1])).size
/** How far down the lowest text or line of a page is, as a share of the height of the page */
function lowest(page: string) {
  const high = Number(/viewBox="0 0 \d+ (\d+)"/.exec(/<svg [^>]*class="definition-scale"[^>]*>/.exec(page)![0])![1])
  const top = Number(/class="page-margin" transform="translate\(-?\d+, (\d+)\)"/.exec(page)![1])
  const body = page.slice(page.indexOf('class="page-margin"'))
  const ys = [...body.matchAll(/ y="(-?\d+)"|M-?\d+ (-?\d+) L/g)].map((m) => Number(m[1] ?? m[2]))
  return (top + Math.max(...ys)) / high
}

describe('sizes', () => {
  test('smaller words, margins and spaces leave room for more bars', async () => {
    const first = async (set: Partial<ScoreSettings>) => barsOn((await engrave(song(48, 1, set))).pages[0])
    const usual = await first({})
    expect(await first({ margin: 5, staffSize: 100 })).toBeGreaterThan(usual)
    expect(await first({ lineSpace: 25 })).toBeGreaterThan(usual)
    expect(await first({ lyricsSize: 65 })).toBeGreaterThan(usual)
    expect(await first({ lineSpace: 200 })).toBeLessThan(usual)
  })
  test('the margin is what was asked for, in mm', async () => {
    for (const margin of [5, 12, 25]) {
      const page = (await engrave(song(4, 1, { margin }))).pages[0]
      const [, wide] = /class="definition-scale"[^>]*viewBox="0 0 (\d+)/.exec(page) ?? /viewBox="0 0 (\d+) \d+"[^>]*class="definition-scale"/.exec(page)!
      expect((Number(/class="page-margin" transform="translate\((\d+)/.exec(page)![1]) / Number(wide)) * 210).toBeCloseTo(margin, 0)
    }
  })
  test('the words after the music have the size of those under the notes', async () => {
    const s = { ...song(8, 1, { lyricsSize: 80 }), after: 'The second verse stands below' }
    const page = (await engrave(s)).pages[0]
    expect(page).toMatch(/class="stanzas"[^]*font-size="324px"/)
    expect(page.split('class="stanzas"')[0]).toContain('font-size="302px"')
  })
  test('nothing stands below the paper, also with page breaks', async () => {
    for (const set of [{}, { margin: 5 }, { margin: 5, lineSpace: 0 }, { margin: 5, lineSpace: 200 }, { margin: 25, lyricsSize: 140 }]) {
      const s = song(64, 3, set)
      s.measures[40].break = 'page'
      for (const page of (await engrave(s)).pages) expect(lowest(page), JSON.stringify(set)).toBeLessThan(1)
    }
  })
  test('files keep them', () => {
    const s = song(4, 1, { margin: 7, lyricsSize: 85, lineSpace: 25 })
    expect(sizesOf(fromMusicXml(toMusicXml(s)).settings)).toEqual(sizesOf(s.settings))
    expect(toMuseScore(s)).toContain('<pageOddTopMargin>0.276</pageOddTopMargin>')
    expect(toMuseScore(s)).toContain('<lyricsOddFontSize>8.5</lyricsOddFontSize>')
  })
})

describe('verses after the music', () => {
  /** Verses of seven lines each, the third of them as given; the page has room for ten or eleven lines */
  const after = (third: string[], bars = 24): Score => ({
    ...song(bars, 1),
    after: third.map((x, v) => `${v + 2}. ${Array.from({ length: 7 }, (_, i) => (i === 2 ? x : `we wander home ${v}${i}`)).join('\n')}`).join('\n\n'),
  })
  const texts = (page: string) =>
    [...page.split('class="stanzas"')[1].matchAll(/<text x="(\d+)" y="(\d+)"[^>]*>([^<]*)</g)].map(([, x, y, t]) => ({ x: +x, y: +y, t }))
  const isNumber = (x: { t: string }) => /^\d\.$/.test(x.t)
  const columns = (page: string) => new Set(texts(page).filter(isNumber).map((x) => x.x)).size
  const long = 'and we will wander through the valley and sing until the morning'
  test.each([
    ['lines of different length share the page', [long, 'short'], 2, 14],
    ['three short verses', ['one', 'two', 'three'], 3, 21],
    ['lines that are too long are broken', [long, long], 2, 16],
  ])('stand next to each other where that saves a page: %s', async (_, third, n, lines) => {
    const s = after(third)
    const { pages } = await engrave(s)
    expect(pages.length).toBe(1)
    expect(columns(pages[0])).toBe(n)
    expect(lowest(pages[0])).toBeLessThan(0.97)
    const said = texts(pages[0]).filter((x) => !isNumber(x))
    expect(said.length).toBe(lines)
    expect(said.map((x) => x.t).join(' ')).toBe(s.after!.replace(/\d\. /g, '').replace(/\n+/g, ' '))
  })
  test('stay below each other where there is room', async () => {
    const { pages } = await engrave(after([long, long], 12))
    expect(pages.length).toBe(1)
    expect(columns(pages[0])).toBe(1)
  })
})

describe('fitting on pages', () => {
  test('takes the largest sizes that fit', async () => {
    const s = song(48, 1)
    expect(await count(s)).toBe(2)
    const r = await fitPages(s, 1, count)
    expect(r.pages).toBe(1)
    expect(r.sizes!.staffSize).toBeGreaterThan(70)
    expect(await count({ ...s, settings: { ...s.settings, ...r.sizes } })).toBe(1)
    // what was tried has not changed the score
    expect(sizesOf(s.settings)).toEqual(USUAL)
  })
  test('leaves alone what fits, and says what is needed if nothing helps', async () => {
    expect(await fitPages(song(8, 1), 1, count)).toEqual({ sizes: USUAL, pages: 1 })
    const long = await fitPages(song(200, 1), 1, count)
    expect(long.sizes).toBeUndefined()
    expect(long.pages).toBeGreaterThan(1)
  })
  test('white space goes before the notes become smaller, and nothing grows', () => {
    expect(tighter(USUAL, 6)).toEqual({ ...USUAL, margin: 7, lineSpace: 25 })
    const small = { staffSize: 60, margin: 5, lyricsSize: 70, lineSpace: 0 }
    expect(tighter(small, 16)).toEqual(small)
  })
})
