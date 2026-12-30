import { describe, expect, it } from 'vitest'
import { toMei } from '../src/io/mei'
import { fromMuseScore } from '../src/io/musescore'
import { toMuseScore } from '../src/io/musescore-write'
import { fromMusicXml } from '../src/io/musicxml-read'
import { toMusicXml } from '../src/io/musicxml-write'
import { toChordPro } from '../src/io/text'
import { singable } from '../src/model/lyrics'
import { renewed, type Older } from '../src/model/older'
import { rollOut } from '../src/model/passes'
import { validate } from '../src/model/score'
import { tinyScore } from '../src/model/tiny'
import type { Loc, Score } from '../src/model/types'
import { openText, setVerses, writeText } from '../src/model/song-text'
import { nextSung, versesAfter } from '../src/model/verses'
import { engrave } from '../src/render/engrave'

const l: Loc = { part: 0, staff: 0, voice: 0 }
/** The words under the bars a … b, `_` where there are none */
const under = (s: Score, line: number, a = 0, b = 99) => singable(s, l).filter((x) => x.pos.m >= a && x.pos.m <= b).map((x) => x.ev.lyrics?.[line]?.text || '_').join(' ')
const paste = (s: Score, text: string, verses?: number) => {
  s.settings.verses = verses
  writeText(s, l, text, { other: 'en', pasted: true })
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
    expect(rollOut(houses(), l, 1).map((p) => [p.start, p.line, p.bars.join()])).toEqual([[0, 0, '0,1,2'], [0, 1, '0,1,3'], [4, 0, '4,5']])
  })
  it('puts a text into repeats, endings and the chorus, with and without empty lines', () => {
    for (const gap of ['\n', '\n\n']) {
      const s = houses()
      expect(paste(s, [V1, V2, C].join(gap))).toMatchObject({ red: [] })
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
/** The words with a number */
const labels = (s: Score) => [...toMei(s).matchAll(/<label>([^<]*)<\/label><syl[^>]*>([^<]*)/g)].map((x) => `${x[1]} ${x[2]}`)
/** The text after the music, each verse in one line */
const after = (s: Score) => versesAfter(s).map((v) => `${v.no}. ${v.lines.join(' / ')}`)
describe('many verses', () => {
  const tune = () => tinyScore({ title: 'T', voices: [`${four} | G4:1`] })
  const text = ['a b c d e', 'f g h i j', 'k l m n o', 'p q r s t', 'u v w x y'].map((x, i) => `${i + 1}. ${x}`).join('\n')
  it('go under the notes up to a number, and after the music from there', () => {
    const s = tune()
    paste(s, text, 2)
    expect([labels(s), s.after]).toEqual([['1. a', '2. f'], text.split('\n').slice(2).join('\n')])
    // the number that someone wrote stays in the text
    expect(openText(s, l).text).toBe(text.split('\n').slice(0, 2).join('\n'))
    const bare = tune()
    paste(bare, text.replace(/\d\. /g, ''), 2)
    expect(labels(bare)).toEqual(['1. a', '2. f'])
    // one line alone needs no number
    setVerses(bare, l, 1)
    expect([labels(bare), bare.after?.split('\n')[0]]).toEqual([[], '2. f g h i j'])
  })
  it('are kept in files', () => {
    const s = tune()
    paste(s, text.replaceAll('\n', '\n\n').replace('k l m n', '[Bridge]\nk l m&\nn'), 2)
    expect(s.after).toMatch(/^3\. ?\[Bridge\]|^\[Bridge\]|^3\./)
    for (const back of [fromMusicXml(toMusicXml(s)), fromMuseScore(toMuseScore(s))]) expect(back.after).toEqual(s.after)
    const back = fromMusicXml(toMusicXml(s))
    expect([openText(back, l).text, back.settings.verses]).toEqual([openText(s, l).text, 2])
    expect(toChordPro(s)).toContain('{start_of_verse: 4}\np q r s t\n{end_of_verse}')
  })
  it('are printed, on further pages if need be', async () => {
    const s = tune()
    paste(s, text.replaceAll('\n', '\n\n'), 2)
    s.copyright = 'Foot'
    const one = await engrave(s)
    expect(one.pages).toHaveLength(1)
    expect(one.pages[0]).toMatch(/class="stanzas"[\s\S]*>3\.<[\s\S]*k l m n o/)
    s.after = Array.from({ length: 60 }, (_, i) => `${i}. verse ${i}\nwith two lines that are rather long, so long that they need a column of their own\nand a third`).join('\n\n')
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
  it('have a line that is sung twice both times, and are counted without repeats that have the same words', () => {
    const want = `2. Pfote ${line('Hamster', 'pummelig')}\n${line('Hamster', 'pummelig')}`
    const s = cat()
    paste(s, song, 2)
    expect([s.after, labels(s)]).toEqual([undefined, ['1. Tat', '2. Pfo', '1. I', '2. Hams']])
    // another ending stays under its notes
    expect(under(s, 1, 5)).toBe('viel zu sta che lig')
    setVerses(s, l, 1)
    expect([s.after, labels(s)]).toEqual([want, []])
    for (const back of [fromMusicXml(toMusicXml(s)), fromMuseScore(toMuseScore(s))]) expect(back.after).toEqual(want)
    paste(s, song.split('\n\n')[0], 1)
    expect(s.after).toBe(want)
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
    it('stand after the music as they were written', () => {
      const s = tune()
      paste(s, two)
      expect([s.after, labels(s)]).toEqual([verse('d', 'y', 'e'), []])
      expect([under(s, 0), under(s, 1, 0, 0)]).toEqual([`${line('a')} ${line('b')}`, line('k')])
      const back = fromMusicXml(toMusicXml(s))
      expect([back.after, labels(back)]).toEqual([s.after, []])
    })
    it('stand under the notes if someone wants that, with a number for each verse', () => {
      const s = tune()
      paste(s, two, 2)
      expect([s.after, labels(s)]).toEqual([undefined, ['1. a1', '2. d1', '1. b1', '2. e1']])
      setVerses(s, l, 1)
      expect(after(s)).toEqual(['2. d1 d2 d3 d4 / y1 y2 y3 y4 / e1 e2 e3 e4'])
      setVerses(s, l, 2)
      expect([s.after, openText(s, l).text]).toEqual([undefined, two.replace('d1', '2. d1')])
    })
    it('are told from verses that are repeated as a whole by the empty line', () => {
      const s = tune()
      paste(s, [line('a'), line('k'), line('b')].join('\n\n'))
      expect([s.after, labels(s)]).toEqual([undefined, ['1. a1', '2. k1']])
    })
  })
  it('are counted on from verses in a repeat', () => {
    const s = houses()
    paste(s, [V1, V2, C, V1.replaceAll('b', 'h'), V2.replaceAll('d', 'j'), C].join('\n\n'), 2)
    expect(labels(s)).toEqual(['1. ba', '2. da', '3. ha', '4. ja'])
    setVerses(s, l, 1)
    expect(after(s).map((x) => x.slice(0, 5))).toEqual(['3. ha', '4. ja'])
    expect(labels(s)).toEqual(['1. ba', '2. da'])
  })
})
describe('songs of earlier versions', () => {
  const lyric = (s: Score, bar: number, line: number, words: string) =>
    words.split(' ').forEach((text, i) => ((s.parts[0].measures[bar].staves[0][0][i].lyrics ??= [])[line] = { text, syl: 'single' }))
  it('from a file have the first verses on the notes, and all words a second time', () => {
    const s: Older = tinyScore({ title: 'T', voices: [`${four} | ${four}`] })
    lyric(s, 0, 0, 'a b c d')
    lyric(s, 1, 0, 'e f g h')
    Object.assign(s, { words: '[Verse]\na b c d\ne f g h\n\ni j k l\nm n o p', verses: ['i j k l\nm n o p', '[Bridge]\nx'] })
    const now: Older = renewed(s)
    expect([openText(now, l).text, now.after, now.words, now.verses]).toEqual(['[Verse]\na b c d\ne f g h', '2. i j k l\nm n o p\n\n[Bridge]\nx', undefined, undefined])
    expect(renewed(now)).toBe(now)
  })
  it('in the browser have every time through on the notes', () => {
    const s: Older = houses()
    s.sung = true
    for (const v of [0, 1]) for (const [bar, x] of ['a b c d', 'e f g h'].entries()) lyric(s, bar, v, x)
    lyric(s, 2, 0, 'i j')
    s.parts[0].measures[3].staves[0][0].forEach((e, i) => (e.lyrics = [null, { text: 'kl'[i], syl: 'single' }]))
    lyric(s, 4, 0, 'm n o p')
    s.words = 'a b c d\ne f g h\ni j\n\na b c d\ne f g h\nk l\n\n[Chorus]\nm n o p\n\u2063\nq r'
    const now = renewed(s)
    expect(openText(now, l).text).toBe(s.words.split('\n\u2063')[0])
    expect([under(now, 0, 0, 3), under(now, 1, 0, 3), now.after]).toEqual(['a b c d e f g h i j _ _', '_ _ _ _ _ _ _ _ _ _ k l', 'q r'])
  })
  it('without notes keep their words', () => {
    expect(renewed({ ...tinyScore({ title: 'T', voices: ['R'] }), words: 'one two' } as Older).after).toBe('one two')
  })
})
