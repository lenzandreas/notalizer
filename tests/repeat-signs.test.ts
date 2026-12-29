// @vitest-environment node
/** Where the signs of repeats stand when a line ends there. */
import { expect, test } from 'vitest'
import { tinyScore } from '../src/model/tiny'
import type { MeasureInfo, Score } from '../src/model/types'
import { draw, engrave, redraw } from '../src/render/engrave'
import { patched, whole } from '../src/render/sheet'

/** Eight bars on two lines */
function song(info: Record<number, Partial<MeasureInfo>>): Score {
  const s = tinyScore({ title: 'R', voices: [Array(8).fill('C4:4 D4:4 E4:4 F4:4').join(' | ')] })
  s.measures[4].break = 'system'
  for (const [m, x] of Object.entries(info)) Object.assign(s.measures[+m], x)
  return s
}
/** For each line of the page, where from left to right the pairs of repeat dots are, as shares of the line */
function dots(page: string): number[][] {
  return page.split('class="system"').slice(1).map((line) => {
    const [, a] = /<path [^>]*d="M(\d+) /.exec(line)!
    const ends = [...line.matchAll(/ d="M(\d+) (-?\d+) L(\d+) \2"/g)].map((x) => +x[3])
    const xs = [...line.matchAll(/href="#E044" transform="translate\((\d+)/g)].map((x) => +x[1])
    return [...new Set(xs)].map((x) => (x - +a) / (Math.max(...ends) - +a)).sort((p, q) => p - q)
  })
}

test('a repeat that starts with a line has its sign there, not at the end of the line before', async () => {
  const [one, two] = dots((await engrave(song({ 4: { repeatStart: true }, 7: { repeatEnd: 2 } }))).pages[0])
  expect(one).toEqual([])
  expect(two).toHaveLength(2)
  expect(two[0]).toBeLessThan(0.15)
  expect(two[1]).toBeGreaterThan(0.95)
})
test('where one repeat ends and the next starts, each line has its own sign', async () => {
  const [one, two] = dots((await engrave(song({ 0: { repeatStart: true }, 3: { repeatEnd: 2 }, 4: { repeatStart: true }, 7: { repeatEnd: 2 } }))).pages[0])
  expect(one).toHaveLength(2)
  expect(one[1]).toBeGreaterThan(0.95)
  expect(two).toHaveLength(2)
  expect(two[0]).toBeLessThan(0.15)
})
test('within a line the sign stands between the bars', async () => {
  const [one] = dots((await engrave(song({ 2: { repeatStart: true }, 3: { repeatEnd: 2 } }))).pages[0])
  expect(one).toHaveLength(2)
  expect(one[0]).toBeGreaterThan(0.4)
})
test('it stays there while notes of the line change', async () => {
  const s = song({ 4: { repeatStart: true }, 7: { repeatEnd: 2 } })
  const old = await draw(s, {})
  const d = structuredClone(s)
  d.parts[0].measures[4].staves[0][0][0].notes[0].octave = 5
  const now = patched(old, (await redraw(d, {}))!)
  expect(dots(whole(now.sheets[0]))).toEqual(dots((await engrave(d)).pages[0]))
})
