// @vitest-environment node
import { expect, test } from 'vitest'
import * as E from '../src/model/edit'
import { findEvent, instrument } from '../src/model/score'
import { setTab } from '../src/model/tab'
import { tinyScore } from '../src/model/tiny'
import type { Score } from '../src/model/types'
import { draw, engrave, redraw } from '../src/render/engrave'
import { cut, patched, whole } from '../src/render/sheet'
import { richScore } from './helpers'

const BARS = ['[C] C4:8 E4:8 G4:4 A4:8 G4:8 E4:4', '[Am] A4:4 C5:8 B4:8 A4:4 E4:4~', '[F] E4:8 G4:8 A4:8 C#5:8 B4:4 A4:4', '[G7] G4:2 D4:4 F4:4']
const long = (n = 24): Score =>
  tinyScore({ title: 'Long', voices: [Array.from({ length: n }, (_, i) => BARS[i % 4]).join(' | ')], lyrics: [Array(n * 5).fill('la-la').join(' ')] })
const copy = (s: Score, change: (d: Score) => void) => {
  const d = structuredClone(s)
  change(d)
  return d
}
const last = (s: Score, m: number) => s.parts[0].measures[m].staves[0][0].at(-1)!.id

/**
 * A line against the same line in a drawing of everything. It may stand higher or lower there, as what is written over
 * the staff needs room; the engraver rounds to whole units, of which a pixel has about 24.
 */
function compare(quick: string, all: string) {
  const plain = quick.replace(/^<g transform="[^"]*" /, '<g ')
  const number = /-?\d+(\.\d+)?/g
  expect(plain.replace(number, '#')).toBe(all.replace(number, '#'))
  const top = (x: string) => Number(/class="staff"[^>]*>\s*<path [^>]*\bd="M-?\d+ (-?\d+)/.exec(x)![1])
  const by = top(all) - top(plain)
  const there = all.match(number)!
  const wrong = plain.match(number)!.filter((v, i) => ![0, by].some((d) => Math.abs(Number(there[i]) - Number(v) - d) < 1.5))
  expect(wrong).toEqual([])
}
async function same(before: Score, after: Score, o = {}) {
  const old = await draw(before, o)
  const patch = await redraw(after, o)
  expect(patch).toBeDefined()
  const all = await draw(after, o)
  const now = patched(old, patch!)
  for (const { page, block } of patch!.lines) {
    compare(now.sheets[page].blocks[block], all.sheets[page].blocks[block])
    expect(Object.keys(now.sheets[page].signs)).toEqual(expect.arrayContaining(Object.keys(all.sheets[page].signs)))
  }
  return { patch: patch!, now, all }
}

test('a page is the same text each time, and as a whole after it was cut', async () => {
  const s = long()
  const [a, b] = [await engrave(s), await engrave(s)]
  expect(a).toEqual(b)
  const ids = [...a.pages[0].matchAll(/ id="([^"]+)"/g)].map((m) => m[1])
  expect(new Set(ids).size).toBe(ids.length)
  for (const [, id] of a.pages[0].matchAll(/href="#([^"]+)"/g)) expect(ids).toContain(id)
  const page = cut(a.pages[0])
  expect(page.blocks.length).toBeGreaterThan(4)
  const blank = (x: string) => x.replace(/<\?xml[^>]*>/, '').replace(/\s+/g, '')
  expect(blank(whole(page))).toBe(blank(a.pages[0]))
})
test('a changed line is drawn as if everything had been', async () => {
  const s = long()
  const up = (m: number) => copy(s, (d) => E.movePitch(d, [last(d, m)], undefined, 1, 'semi'))
  for (const m of [0, 3, 9, 14, 22]) {
    const { patch, now, all } = await same(s, up(m))
    expect(patch.lines).toHaveLength(1)
    // nothing else has changed, so the full drawing brings nothing new
    now.sheets.forEach((q, i) => q.blocks.forEach((b, k) => patch.lines.some((l) => l.page === i && l.block === k) || expect(b).toBe(all.sheets[i].blocks[k])))
  }
  await same(s, up(9), { continuous: true, width: 900 })
})
test('ties, slurs, endings, words and tablature that cross the ends of a line are drawn', async () => {
  const rich = richScore()
  for (const m of [1, 4, 6, 12]) {
    const id = rich.parts[0].measures[m].staves[0][0].find((e) => e.notes.length)!.id
    await same(rich, copy(rich, (d) => void (findEvent(d, id)!.ev.artics = ['ten', 'marc'])))
  }
  const slurs = long()
  E.toggleSpan(slurs, [last(slurs, 2), last(slurs, 9)], 'slur')
  await same(slurs, copy(slurs, (d) => E.setAlter(d, [last(d, 6)], undefined, 1)))
  const tab = long()
  setTab(tab.parts[0], 'guitar')
  await same(tab, copy(tab, (d) => E.setAlter(d, [last(d, 6)], undefined, 1)))
})
test('several changes one after the other add up', async () => {
  const s = long()
  let now = await draw(s, {})
  let d = s
  for (const m of [2, 3, 10]) {
    d = copy(d, (x) => E.movePitch(x, [last(x, m)], undefined, 1, 'dia'))
    now = patched(now, (await redraw(d, {}))!)
  }
  const all = await draw(d, {})
  now.sheets.forEach((q, i) => q.blocks.forEach((b, k) => b.includes('class="system"') && compare(b, all.sheets[i].blocks[k])))
})
test('everything is drawn when the lines may be others', async () => {
  const s = long()
  await draw(s, {})
  expect(await redraw(copy(s, (d) => E.appendMeasures(d, 1)), {})).toBeUndefined()
  expect(await redraw(copy(s, (d) => void (d.settings.staffSize = 90)), {})).toBeUndefined()
  expect(await redraw(copy(s, (d) => void (d.settings.lyricsSize = 90)), {})).toBeUndefined()
  expect(await redraw(copy(s, (d) => void (d.title = 'Other')), {})).toBeUndefined()
  expect(await redraw(copy(s, (d) => E.addPart(d, instrument('Flute'))), {})).toBeUndefined()
  expect(await redraw(copy(s, (d) => E.movePitch(d, [last(d, 0), last(d, 10), last(d, 20)], undefined, 1, 'semi')), {})).toBeUndefined()
  expect(await redraw(copy(s, (d) => E.movePitch(d, [last(d, 0)], undefined, 1, 'semi')), { continuous: true, width: 900 })).toBeUndefined()
})
