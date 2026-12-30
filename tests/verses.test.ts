import { describe, expect, it } from 'vitest'
import { toMei } from '../src/io/mei'
import { fromMuseScore } from '../src/io/musescore'
import { toMuseScore } from '../src/io/musescore-write'
import { fromMusicXml } from '../src/io/musicxml-read'
import { toMusicXml } from '../src/io/musicxml-write'
import { toChordPro } from '../src/io/text'
import { singable } from '../src/model/lyrics'
import { numbered, passes } from '../src/model/passes'
import { validate } from '../src/model/score'
import { tinyScore } from '../src/model/tiny'
import type { Loc, Score } from '../src/model/types'
import { asSung } from '../src/model/song-import'
import { asPrinted, countVerses } from '../src/model/song-print'
import { openText, writeText } from '../src/model/song-text'
import { furtherVerses, nextSung, versesOf } from '../src/model/verses'
import { engrave } from '../src/render/engrave'

const l: Loc = { part: 0, staff: 0, voice: 0 }
/** The words under the bars a … b, `_` where there are none */
const under = (s: Score, line: number, a = 0, b = 99) => singable(s, l).filter((x) => x.pos.m >= a && x.pos.m <= b).map((x) => x.ev.lyrics?.[line]?.text ?? '_').join(' ')
const paste = (s: Score, text: string, lines?: number) => {
  writeText(s, l, text, { other: 'en', pasted: true })
  s.settings.verses = lines
  return openText(s, l)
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
const V1 = 'ba be bi bo\nca ce ci co\nfa fe'
const V2 = 'da de di do\nga ge gi go\nma me'
const C = 'la le li lo\nna ne no'

describe('playing order', () => {
  it('gives each time through its line and its ending', () => {
    expect(passes(houses(), l).map((p) => [p.start, p.line, p.bars.join()])).toEqual([[0, 0, '0,1,2'], [0, 1, '0,1,3'], [4, 0, '4,5']])
  })
  it('puts a text into repeats, endings and the chorus, with and without empty lines', () => {
    for (const gap of ['\n', '\n\n']) {
      const s = houses()
      expect(paste(s, [V1, V2, C].join(gap))).toMatchObject({ lost: '', red: [] })
      expect([under(s, 0), under(s, 1)]).toEqual(['ba be bi bo ca ce ci co fa fe _ _ la le li lo na ne no', 'da de di do ga ge gi go _ _ ma me _ _ _ _ _ _ _'])
      expect(validate(s)).toEqual([])
    }
  })
  it('leaves the words before a repeat to the verse they lead into', () => {
    const s = tinyScore({ title: 'T', pickup: 10080, voices: ['G3:4 | C4:4 D4:4 E4:4 F4:4 | G4:2. G3:4'] })
    Object.assign(s.measures[1], { repeatStart: true })
    Object.assign(s.measures[2], { repeatEnd: 2 })
    paste(s, 'the first _ time we sing\n\nand then once more now')
    expect([under(s, 0), under(s, 1)]).toEqual(['the first _ time we sing _', '_ then once more now _ and'])
  })
  it('leads the field from ending to ending', () => {
    const s = houses()
    const ids = singable(s, l).map((x) => x.ev.id)
    expect(nextSung(s, l, ids[9], 0, 1)).toEqual({ ev: ids[0], line: 1 })
    expect(nextSung(s, l, ids[7], 1, 1)).toEqual({ ev: ids[10], line: 1 })
    expect(nextSung(s, l, ids[11], 1, 1)).toEqual({ ev: ids[12], line: 0 })
    expect(nextSung(s, l, ids[0], 1, -1)).toEqual({ ev: ids[9], line: 0 })
    expect(nextSung(s, l, ids[7], 2, 1)).toEqual({ ev: ids[8], line: 2 })
    expect(nextSung(s, l, ids[18], 0, 1)).toBeUndefined()
  })
})
describe('many verses', () => {
  const tune = () => tinyScore({ title: 'T', voices: [`${four} | G4:1`] })
  const text = ['a b c d e', 'f g h i j', 'k l m n o', 'p q r s t', 'u v w x y'].map((x, i) => `${i + 1}. ${x}`).join('\n')
  it('go under the notes up to a number, and after the music from there', () => {
    const s = tune()
    paste(s, text, 2)
    const p = asPrinted(s)
    expect([versesOf(s, l), versesOf(p, l), p.verses]).toEqual([5, 2, ['k l m n o', 'p q r s t', 'u v w x y']])
    expect(numbered(p, l).size).toBe(2)
    expect(toMei(s)).toContain('<label>2.</label>')
    s.settings.verses = 1
    // one line alone needs no number
    expect([asPrinted(s).verses!.length, numbered(asPrinted(s), l).size]).toEqual([4, 0])
  })
  it('are kept in files', () => {
    const s = tune()
    paste(s, text.replace('k l m n', 'k l m&\nn'), 2)
    const want = ['k l m&\nn o', 'p q r s t', 'u v w x y']
    for (const back of [fromMusicXml(toMusicXml(s)), fromMuseScore(toMuseScore(s))]) {
      expect(back.verses).toEqual(want)
      expect(asPrinted(asSung(back)).verses).toEqual(want)
    }
    expect(toChordPro(s)).toContain('{start_of_verse: 3}\nk l m&\nn o\n{end_of_verse}')
  })
  it('are gone from a reopened song when they are deleted', () => {
    const s = tune()
    s.settings.verses = 1
    writeText(s, l, text, { other: 'en', pasted: true })
    expect(asPrinted(s).verses?.length).toBeGreaterThan(0)
    for (const back of [asSung(fromMusicXml(toMusicXml(s))), asSung({ ...structuredClone(s), verses: ['old'] })]) {
      expect(back.verses).toBeUndefined()
      expect(asPrinted(back).verses).toEqual(asPrinted(s).verses)
      writeText(back, l, 'a b c', { other: 'en' })
      expect(asPrinted(back).verses).toBeUndefined()
    }
  })
  it('are printed, on further pages if need be', async () => {
    const s = tune()
    paste(s, text, 2)
    s.copyright = 'Foot'
    const one = await engrave(s)
    expect(one.pages).toHaveLength(1)
    expect(one.pages[0]).toMatch(/class="stanzas"[\s\S]*>3\.<[\s\S]*k l m n o/)
    Object.assign(s, asPrinted(s))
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
describe('verses after the music', () => {
  /** A repeat with the same words and two endings, as in Der Katzentatzentanz */
  const cat = () => {
    const s = tinyScore({ title: 'T', meter: { beats: 2, unit: 4 }, voices: ['D4:8 D4:8 G4:8 G4:8 | A4:8 F4:8 A4:8 C5:8 | G4:4 G4:8 G4:8 | B4:8 G4:8 B4:8 G4:8 | C5:4 G4:8 G4:8 | B4:8 G4:8 E4:8 D4:8 | C4:2'] })
    Object.assign(s.measures[1], { repeatStart: true })
    Object.assign(s.measures[3], { volta: [1] })
    Object.assign(s.measures[4], { volta: [1], repeatEnd: 2 })
    Object.assign(s.measures[5], { volta: [2] })
    Object.assign(s.measures[6], { volta: [2] })
    return s
  }
  const line = (who: string, how: string) => `Mit dem ${who} tanz ich nicht, ist mir viel zu ${how}`
  const verse = (a: string, who: string, how: string) => `${a} ${line(who, how)}\n${line(who, how)}`
  const song = `${verse('Tat-ze', 'I-gel', 'sta-che-lig')}\n\n${verse('Pfo-te', 'Hams-ter', 'pum-me-lig')}`
  const labels = (s: Score) => [...toMei(s).matchAll(/<label>([^<]*)<\/label><syl[^>]*>([^<]*)/g)].map((x) => `${x[1]} ${x[2]}`)
  const after = (s: Score) => furtherVerses(asPrinted(s)).map((v) => `${v.no}. ${v.lines.join(' / ')}`)
  it('have a line that is sung twice both times, and are counted without repeats that have the same words', () => {
    const want = [`2. Pfote ${line('Hamster', 'pummelig')} / ${line('Hamster', 'pummelig')}`]
    for (const n of [undefined, 1]) {
      const s = cat()
      paste(s, song, n)
      expect([after(s), labels(s)]).toEqual([want, []])
      // another ending stays under its notes
      expect(under(asPrinted(s), 1, 5)).toBe('viel zu sta che lig')
      for (const back of [fromMusicXml(toMusicXml(s)), fromMuseScore(toMuseScore(s))]) expect(after(asSung(back))).toEqual(want)
    }
    const s = cat()
    paste(s, song, 2)
    expect([after(s), labels(s)]).toEqual([[], ['1. Tat', '2. Pfo', '1. I', '2. Hams']])
  })
  describe('with a line that is repeated within them', () => {
    const line = (x: string) => [1, 2, 3, 4].map((n) => x + n).join(' ')
    const verse = (...x: string[]) => x.map(line).join('\n')
    /** |: A :| B, and with `again` once more from the beginning */
    const tune = (again = false) => {
      const s = tinyScore({ title: 'T', voices: [`${four} | ${four}`] })
      Object.assign(s.measures[0], { repeatStart: true, repeatEnd: 2 })
      if (again) s.measures[1].jump = 'dc'
      return s
    }
    const two = `${verse('a', 'k', 'b')}\n\n${verse('d', 'y', 'e')}`
    it('stand after the music, and count verses instead of lines', () => {
      const s = tune()
      paste(s, two)
      expect([after(s), labels(s), countVerses(s, l)]).toEqual([['2. d1 d2 d3 d4 / y1 y2 y3 y4 / e1 e2 e3 e4'], [], { all: 2, under: 1 }])
      expect([under(asPrinted(s), 0), under(asPrinted(s), 1, 0, 0)]).toEqual([`${line('a')} ${line('b')}`, line('k')])
      const back = asSung(fromMusicXml(toMusicXml(s)))
      expect([after(back), labels(back)]).toEqual([after(s), []])
    })
    it('stand under the notes if someone wants that, with a number for each verse', () => {
      const s = tune()
      paste(s, two, 2)
      expect([after(s), labels(s)]).toEqual([[], ['1. a1', '2. d1', '1. b1', '2. e1']])
    })
    it('are printed as they are in the text', () => {
      const s = tune()
      paste(s, `${verse('a', 'a', 'b')}\n\n${verse('d', 'd', 'e')}`)
      expect(after(s)).toEqual(['2. d1 d2 d3 d4 / d1 d2 d3 d4 / e1 e2 e3 e4'])
    })
    it('are told from verses that are repeated as a whole by the empty line', () => {
      const s = tune()
      paste(s, [line('a'), line('k'), line('b')].join('\n\n'))
      expect([after(s), labels(s), countVerses(s, l)]).toEqual([[], ['1. a1', '2. k1'], { all: 2, under: 2 }])
    })
    it('are the same when the song is played again by a jump, then without repeats', () => {
      const s = tune(true)
      paste(s, `${verse('a', 'k', 'b')}\n\n${verse('d', 'e')}`)
      expect(after(s)).toEqual(['2. d1 d2 d3 d4 / e1 e2 e3 e4'])
    })
  })
  it('are counted on from verses in a repeat', () => {
    const s = houses()
    paste(s, [V1, V2, C, V1.replaceAll('b', 'h'), V2.replaceAll('d', 'j'), C].join('\n\n'), 2)
    expect(after(s).map((x) => x.slice(0, 5))).toEqual(['3. ha', '4. ja'])
    expect(labels(s)).toEqual(['1. ba', '2. da'])
  })
  it('need not have the chorus again, nor as many syllables', () => {
    const tune = () => {
      const s = tinyScore({ title: 'T', voices: [`${four} | G4:4 A4:4 G4:2 | ${four} | D4:4 E4:4 C4:2 | A4:2 B4:4 A4:4 | C5:2 G4:2 | ${four}`] })
      s.measures[4].section = 'Chorus'
      return s
    }
    const v = (x: string) => `${x}a ${x}e ${x}i ${x}o ${x}u ${x}y ${x}a,\n${x}e ${x}i ${x}o ${x}a ${x}u ${x}e ${x}y.`
    const chorus = 'la le li lo lu,\nla le li lo.'
    const want = ['d', 'f'].map((x, i) => `${i + 2}. ${v(x).replace('\n', ' / ')}`)
    const [full, less] = [[v('b'), chorus, v('d'), chorus, v('f'), chorus].join('\n\n'), [v('b'), chorus, v('d'), v('f')].join('\n\n')]
    const s = tune()
    paste(s, full, 1)
    expect(after(s)).toEqual(want)
    // left out by hand, so that the words run on across the end of the melody
    writeText(s, l, less, { other: 'en' })
    expect(after(s)).toEqual(want)
    const other = tune()
    paste(other, less, 1)
    expect(after(other)).toEqual(want)
    paste(other, less.replace('de di do da', 'da'), 1)
    expect(after(other)).toEqual([want[0].replace('de di do da', 'da'), want[1]])
  })
})
