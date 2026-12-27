// @vitest-environment node
import { expect, test } from 'vitest'
import { articId, setTab } from '../src/model/tab'
import { tinyScore } from '../src/model/tiny'
import { engrave } from '../src/render/engrave'

test('tablature alone has articulations at the ends of the stems', async () => {
  const s = tinyScore({ title: '', voices: ['E4:4 F4:4 G4:4 A4:4 | r:1'] })
  const bars = s.parts[0].measures
  bars[1].staves[0][1] = tinyScore({ title: '', voices: ['C3:1'] }).parts[0].measures[0].staves[0][0]
  const [a, b, c, d] = bars[0].staves[0][0]
  const low = bars[1].staves[0][1][0]
  a.artics = ['stacc']
  b.artics = ['acc', 'stacc']
  c.artics = ['fermata']
  low.artics = ['ten']
  const sign = async (id: string) => new RegExp(`<g id="${articId(id)}"[^>]*>([\\s\\S]*?)</g>`).exec((await engrave(s)).pages[0])?.[1]
  setTab(s.parts[0], 'guitar')
  expect(await sign(a.id)).toBeUndefined()
  setTab(s.parts[0], 'guitar', true)
  expect((await sign(a.id))!.match(/<path/g)).toHaveLength(1)
  const two = (await sign(b.id))!
  expect(two.match(/<path/g)).toHaveLength(2)
  // the dot is next to the stem, the word that kept the place is gone
  const ys = [...two.matchAll(/d="M-?[\d.]+ (-?[\d.]+)/g)].map((m) => +m[1])
  expect(ys[0]).toBeGreaterThan(ys[1])
  expect(two).not.toContain('<text')
  expect(await sign(c.id)).toBeUndefined()
  expect(await sign(d.id)).toBeUndefined()
  // the second voice has its stems below the lines
  const y = (x: string) => +/d="M-?[\d.]+ (-?[\d.]+)/.exec(x)![1]
  expect(y((await sign(low.id))!)).toBeGreaterThan(ys[0])
})
