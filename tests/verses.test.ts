import { describe, expect, it } from 'vitest'
import { toMei } from '../src/io/mei'
import { fromMuseScore } from '../src/io/musescore'
import { toMuseScore } from '../src/io/musescore-write'
import { fromMusicXml } from '../src/io/musicxml-read'
import { toMusicXml } from '../src/io/musicxml-write'
import { toChordPro } from '../src/io/text'
import { readWords, singable, sung, versesOf } from '../src/model/lyrics'
import { numbered, passes } from '../src/model/passes'
import { validate } from '../src/model/score'
import { tinyScore } from '../src/model/tiny'
import type { Loc, Score } from '../src/model/types'
import { deal, layWords, nextSung, shiftWords, verseToNotes, verseToText } from '../src/model/verses'
import { engrave } from '../src/render/engrave'

const l: Loc = { part: 0, staff: 0, voice: 0 }
/** The words under the bars a … b, `_` where there are none */
const under = (s: Score, line: number, a = 0, b = 99) => singable(s, l).filter((x) => x.pos.m >= a && x.pos.m <= b).map((x) => x.ev.lyrics?.[line]?.text ?? '_').join(' ')
const paste = (s: Score, text: string, max = 3) => {
  const w = readWords(text)
  const list = passes(s, l)
  const chunks = deal(s, list, w.stanzas.map((x) => x.map((t) => ({ text: t, words: sung([t]) }))), { ...w, under: max })
  return { left: layWords(s, list, chunks), to: chunks.map((c) => (typeof c.to === 'string' ? c.to : `${c.to.start}.${c.to.line}`)) }
}
const four = 'C4:4 D4:4 E4:4 F4:4'
/** Two bars, two endings, and two bars after them */
const houses = () => {
  const s = tinyScore({ title: 'T', voices: [`${four} | ${four} | G4:2 G4:2 | A4:2 A4:2 | ${four} | C5:4 B4:4 A4:2`] })
  Object.assign(s.measures[0], { repeatStart: true, section: 'Verse' })
  Object.assign(s.measures[2], { volta: [1], repeatEnd: 2 })
  Object.assign(s.measures[3], { volta: [2] })
  s.measures[4].section = 'Chorus'
  return s
}
const V1 = 'one two three four\nfive six seven eight\nnine ten'
const V2 = 'un deux trois quatre\ncinq six sept huit\nneuf dix'
const C = 'la le li lo\nda de do'

describe('playing order', () => {
  it('gives each time through its line and its ending', () => {
    expect(passes(houses(), l).map((p) => [p.start, p.line, p.bars.join()])).toEqual([[0, 0, '0,1,2'], [0, 1, '0,1,3'], [4, 0, '4,5']])
  })
  it('puts a text into repeats, endings and the chorus', () => {
    const s = houses()
    expect(paste(s, [V1, V2, C].join('\n\n'))).toEqual({ left: 0, to: ['0.0', '0.1', '4.0'] })
    expect([under(s, 0), under(s, 1)]).toEqual(['one two three four five six seven eight nine ten _ _ la le li lo da de do', 'un deux trois quatre cinq six sept huit _ _ neuf dix _ _ _ _ _ _ _'])
    expect(validate(s)).toEqual([])
  })
  it('places words that do not quite fit rather than none', () => {
    const more = [V1, V2, C, 'ein zwei drei vier\nacht neun zehn'].map((x) => x.replace('\n', ' and so on\n'))
    expect(paste(houses(), more.join('\n\n')).to).toEqual(['0.0', '0.1', '4.0', expect.anything()])
  })
  it('divides a text without empty lines', () => {
    expect(paste(houses(), [V1, V2, C].join('\n')).to).toEqual(['0.0', '0.1', '4.0'])
  })
  it('writes a verse that comes again once, with both endings', () => {
    const s = houses()
    paste(s, [V1, V1.replace('nine ten', 'last time')].join('\n\n'))
    expect([under(s, 0, 0, 3), under(s, 1, 0, 3)]).toEqual(['one two three four five six seven eight nine ten _ _', '_ _ _ _ _ _ _ _ _ _ last time'])
  })
  it('knows a chorus by its heading and does not write it twice', () => {
    const s = houses()
    delete s.measures[0].repeatStart
    delete s.measures[2].volta
    delete s.measures[2].repeatEnd
    delete s.measures[3].volta
    const r = paste(s, `[Verse 1]\n${V1} e lf\n\n[Chorus]\n${C}\n\n[Verse 2]\n${V2} on ze\n\n[Chorus]\n\n[Verse 3]\n${V1} zwölf\n\n[Chorus]\n${C}`, 2)
    expect(r.to).toEqual(['0.0', '4.0', '0.1', 'same', 'text', 'same'])
    expect(under(s, 0, 4)).toBe('la le li lo da de do')
    expect(under(s, 1, 4)).toBe('_ _ _ _ _ _ _')
    expect(s.verses).toHaveLength(1)
  })
  it('leaves the words before a repeat to the verse they lead into', () => {
    const s = tinyScore({ title: 'T', pickup: 10080, voices: ['G3:4 | C4:4 D4:4 E4:4 F4:4 | G4:2. G3:4'] })
    Object.assign(s.measures[1], { repeatStart: true })
    Object.assign(s.measures[2], { repeatEnd: 2 })
    paste(s, 'the first time we sing\n\nand then once more now')
    expect([under(s, 0), under(s, 1)]).toEqual(['the first time we sing _ _', '_ then once more now _ and'])
  })
  it('leads the field from ending to ending', () => {
    const s = houses()
    const ids = singable(s, l).map((x) => x.ev.id)
    expect(nextSung(s, l, ids[9], 0, 1)).toEqual({ ev: ids[0], line: 1 })
    expect(nextSung(s, l, ids[7], 1, 1)).toEqual({ ev: ids[10], line: 1 })
    expect(nextSung(s, l, ids[11], 1, 1)).toEqual({ ev: ids[12], line: 0 })
    expect(nextSung(s, l, ids[0], 1, -1)).toEqual({ ev: ids[9], line: 0 })
    expect(nextSung(s, l, ids[7], 2, 1)).toEqual({ ev: ids[10], line: 2 })
    expect(nextSung(s, l, ids[18], 0, 1)).toBeUndefined()
  })
})
describe('pushing words back', () => {
  it('stops at the next free note and keeps out of other endings', () => {
    const s = houses()
    paste(s, [V1, V2, C].join('\n\n'))
    const ids = singable(s, l).map((x) => x.ev.id)
    // the chorus is full as well, so its last word goes
    expect(shiftWords(s, l, ids[8], 0, 1)).toEqual({ lost: 'do' })
    expect(under(s, 0)).toBe('one two three four five six seven eight _ nine _ _ ten la le li lo da de')
    expect(shiftWords(s, l, ids[4], 0, 1)).toEqual({})
    expect(under(s, 0, 0, 3)).toBe('one two three four _ five six seven eight nine _ _')
  })
})
describe('many verses', () => {
  const tune = () => tinyScore({ title: 'T', voices: [`${four} | G4:1`] })
  const text = ['a b c d e', 'f g h i j', 'k l m n o', 'p q r s t', 'u v w x y'].map((x, i) => `${i + 1}. ${x}`).join('\n')
  it('go under the notes up to a number, and after the music from there', () => {
    const s = tune()
    expect(paste(s, text, 2).to).toEqual(['0.0', '0.1', 'text', 'text', 'text'])
    expect(s.verses).toEqual(['k l m n o', 'p q r s t', 'u v w x y'])
    expect(numbered(s, l).size).toBe(2)
    expect(toMei(s)).toContain('<label>2.</label>')
    expect(verseToNotes(s)).toBe(0)
    expect([under(s, 2), s.verses!.length]).toEqual(['k l m n o', 2])
    verseToText(s)
    verseToText(s)
    expect([versesOf(s, l), s.verses]).toEqual([1, ['f g h i j', 'k l m n o', 'p q r s t', 'u v w x y']])
    // one line alone needs no number
    expect(numbered(s, l).size).toBe(0)
  })
  it('are kept in files', () => {
    const s = tune()
    paste(s, text, 2)
    s.verses![0] = 'k l & m\nn o'
    expect(fromMusicXml(toMusicXml(s)).verses).toEqual(s.verses)
    expect(fromMuseScore(toMuseScore(s)).verses).toEqual(s.verses)
    expect(toChordPro(s)).toContain('{start_of_verse: 3}\nk l & m\nn o\n{end_of_verse}')
  })
  it('are printed, on further pages if need be', async () => {
    const s = tune()
    paste(s, text, 2)
    s.copyright = 'Foot'
    const one = await engrave(s)
    expect(one.pages).toHaveLength(1)
    expect(one.pages[0]).toMatch(/class="stanzas"[\s\S]*>3\.<[\s\S]*k l m n o/)
    s.verses = Array.from({ length: 60 }, (_, i) => `verse ${i}\nwith two lines that are rather long, so long that they need a column of their own\nand a third`)
    const all = await engrave(s)
    expect(all.pages.length).toBeGreaterThan(2)
    const body = all.pages.join()
    for (let i = 0; i < 60; i++) expect(body).toContain(`>verse ${i}<`)
    for (const p of all.pages) {
      const [, high] = /class="definition-scale"[^>]*viewBox="0 0 \d+ (\d+)"/.exec(p)!
      expect(Math.max(...[...p.matchAll(/ y="(\d+)"/g)].map((m) => +m[1]))).toBeLessThan(+high - 2000)
    }
    expect((await engrave(s, { continuous: true, width: 1500 })).pages).toHaveLength(1)
  })
})
