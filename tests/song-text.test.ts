import { describe, expect, it } from 'vitest'
import { fromMusicXml } from '../src/io/musicxml-read'
import { toMusicXml } from '../src/io/musicxml-write'
import { setLyric } from '../src/model/edit'
import { singable } from '../src/model/lyrics'
import { chunksOf, moved, openText, wayOf, withHyphens, withText, type Move, type SongText } from '../src/model/song-text'
import { tinyScore } from '../src/model/tiny'
import type { Loc, Score } from '../src/model/types'
import { keyOf } from '../src/model/verses'

const l: Loc = { part: 0, staff: 0, voice: 0 }
const row = (s: Score, line = 0, a = 0, b = 99) => singable(s, l).filter((x) => x.pos.m >= a && x.pos.m <= b).map((x) => x.ev.lyrics?.[line]?.text ?? '_').join(' ')
const id = (s: Score, i: number) => singable(s, l)[i].ev.id
const way = (text: string, was: SongText, under = 3) => wayOf(text, was, { split: 'auto', follow: 'auto', under, other: 'en' })
/** What typing in the field does */
const type = (s: Score, text: string, under = 3) => {
  const was = openText(s, l)
  const w = way(text, was, under)
  return withText(s, l, text, was, chunksOf(s, l, text, was, w), w)
}
const goals = (s: Score) => openText(s, l).blocks.map((b) => keyOf(b.to))
const four = 'C4:4 D4:4 E4:4 F4:4'
const tune = (bars = 2) => tinyScore({ title: 'T', voices: [Array(bars).fill(four).join(' | ')] })
/** A verse with two endings, played twice, and a chorus */
const houses = () => {
  const s = tinyScore({ title: 'T', voices: [`${four} | ${four} | G4:2 G4:2 | A4:2 A4:2 | ${four} | C5:4 B4:4 A4:2`] })
  Object.assign(s.measures[0], { repeatStart: true, section: 'Verse' })
  Object.assign(s.measures[2], { volta: [1], repeatEnd: 2 })
  Object.assign(s.measures[3], { volta: [2] })
  s.measures[4].section = 'Chorus'
  return s
}
const V1 = 'one two three four\nfive six seven eight\nnine ten'
const V2 = 'ba be bi bo\nca ce ci co\nfa fe'
const C = 'la le li lo\nda de do'
const SONG = `[Verse 1]\n${V1}\n\n[Verse 2]\n${V2}\n\n[Chorus]\n${C}`

describe('the text of a song', () => {
  it('is kept as it was typed, also in files', () => {
    const s = type(houses(), SONG)
    expect(openText(s, l).text).toBe(SONG)
    expect(goals(s)).toEqual(['0.0', '0.1', '4.0'])
    const back = fromMusicXml(toMusicXml(s))
    expect(openText(back, l).text).toBe(SONG)
  })
  it('changes only the words that were changed', () => {
    let s = structuredClone(type(tune(), 'one two three four\nfive six'))
    // a word moved by hand
    setLyric(s, id(s, 5), 0, null)
    setLyric(s, id(s, 7), 0, { text: 'six', syl: 'single' })
    s = type(s, 'one too three four\nfive six')
    expect(row(s)).toBe('one too three four five _ _ six')
    // more syllables take the free notes that follow
    s = type(s, 'one too three four\nmany six')
    expect(row(s)).toBe('one too three four man y _ six')
    s = type(s, 'one and too three four\nmany six')
    expect(row(s)).toBe('one and too three four man y six')
    s = type(s, 'one too three four\nmany six')
    expect(row(s)).toBe('one _ too three four man y six')
  })
  it('takes over what was changed on the notes', () => {
    const s = structuredClone(type(houses(), SONG))
    setLyric(s, id(s, 1), 0, { text: 'zwei', syl: 'single' })
    expect(openText(s, l).text).toBe(SONG.replace('one two', 'one zwei'))
    setLyric(s, id(s, 2), 0, null)
    expect(openText(s, l).text).toBe(SONG.replace('one two three', 'one zwei'))
  })
  it('is read from the notes if there is none', () => {
    const s = structuredClone(type(houses(), SONG))
    delete s.words
    const o = openText(s, l)
    expect(o.blocks.map((b) => [b.title, keyOf(b.to), b.raw.join(' ')])).toEqual([
      ['[Verse]', '0.0', V1.replace(/\n/g, ' ')],
      ['[Verse]', '0.1', V2.replace(/\n/g, ' ')],
      ['[Chorus]', '4.0', C.replace(/\n/g, ' ')],
    ])
    // and written back nothing changes
    expect([0, 1].map((v) => row(type(s, o.text), v))).toEqual([0, 1].map((v) => row(s, v)))
  })
  it('shows both endings of a verse that comes again, which is written once', () => {
    const s = type(houses(), `${V1}\n\n${V1.replace('nine ten', 'last time')}`)
    expect(row(s, 1, 0, 3)).toBe('_ _ _ _ _ _ _ _ _ _ last time')
    expect(goals(s)).toEqual(['0.0', '0.1'])
    // now the second time differs
    const t = type(s, `${V1}\n\n${V1.replace('nine ten', 'last time').replace('two', 'zwei')}`)
    expect([row(t, 0, 0, 3), row(t, 1, 0, 3)]).toEqual(['one two three four five six seven eight nine ten _ _', 'one zwei three four five six seven eight _ _ last time'])
  })
  it('takes a verse out, and the next one moves up', () => {
    const s = type(tune(1), 'a b c d\n\ne f g h\n\ni j k l\n\nm n o p')
    expect([goals(s), s.verses]).toEqual([['0.0', '0.1', '0.2', 'text'], ['m n o p']])
    const t = type(s, 'a b c d\n\ni j k l\n\nm n o p')
    expect([row(t), row(t, 1), row(t, 2), t.verses]).toEqual(['a b c d', 'i j k l', '_ _ _ _', ['m n o p']])
    const u = type(t, 'a b c d\n\ni j k l\n\nm n o p q\n\nr s t u')
    expect([goals(u), u.verses]).toEqual([['0.0', '0.1', 'text', 'text'], ['m n o p q', 'r s t u']])
    const none = type(u, '')
    expect([row(none), row(none, 1), row(none, 2), none.verses, none.words]).toEqual(['_ _ _ _', '_ _ _ _', '_ _ _ _', undefined, undefined])
  })
  it('swaps two verses', () => {
    const s = type(tune(1), 'a b c d\n\ne f g h')
    const t = type(s, 'e f g h\n\na b c d')
    expect([row(t), row(t, 1)]).toEqual(['e f g h', 'a b c d'])
  })
  it('writes a chorus once, whichever time it is changed', () => {
    const song = (a: string, b: string) => `[Verse 1]\n${V1}\n\n[Chorus]\n${a}\n\n[Verse 2]\n${V2}\n\n[Chorus]\n${b}`
    const plain = houses()
    for (const m of [0, 2, 3]) for (const k of ['repeatStart', 'repeatEnd', 'volta'] as const) delete plain.measures[m][k]
    let s = type(plain, song(C, C))
    expect(goals(s)).toEqual(['0.0', '4.0', '0.1', 'same'])
    const D = C.replace('la', 'sha')
    s = type(s, song(D, C))
    expect([row(s, 0, 4), openText(s, l).text]).toEqual(['sha le li lo da de do', song(D, D)])
    s = type(s, song(D, C))
    expect([row(s, 0, 4), openText(s, l).text]).toEqual(['la le li lo da de do', song(C, C)])
  })
  it('keeps words that have no note until there is one', () => {
    let s = type(tune(1), 'one two three four\nfive six')
    let o = openText(s, l)
    expect([row(s), o.text, [...o.over]]).toEqual(['one two three four', 'one two three four\nfive six', [['0.0', 2]]])
    // more notes later
    const more = tune(2)
    singable(s, l).forEach((x, i) => setLyric(more, id(more, i), 0, x.ev.lyrics![0]!))
    more.words = s.words
    o = openText(more, l)
    expect([o.text, o.room]).toEqual(['one two three four\nfive six', true])
    s = type(more, 'one two three four\nfive six')
    expect(row(s)).toBe('one two three four five six _ _')
  })
  it('waits for the first notes', () => {
    const s = tinyScore({ title: 'T', voices: ['R'] })
    s.words = 'one two'
    expect(openText(s, l)).toMatchObject({ text: 'one two', blocks: [{ to: 'none' }] })
  })
  it('shows syllables and hides them again', () => {
    const text = 'Amazing well-known grace_ how\nwonderful'
    const s = type(tune(4), text)
    const was = openText(s, l)
    const w = way(text, was)
    const on = withHyphens(s, l, was, true, w)
    expect(on).toBe('A-ma-zing well‐known grace_ how\nwon-der-ful')
    const t = type(s, on)
    expect(row(t)).toBe(row(s))
    const shown = openText(t, l)
    expect([shown.text, shown.hyphens]).toEqual([on, true])
    expect(withHyphens(t, l, shown, false, w)).toBe(text)
    // split in another way
    expect(row(type(t, on.replace('won-der-ful', 'wonder-ful')))).toContain('wonder ful')
  })
  it('divides a stanza that belongs to two places', () => {
    const verse = V1.replace('seven', 'sev')
    const s = type(houses(), [verse, V2, C].join('\n'))
    expect(goals(s)).toEqual(['0.0', '0.1', '4.0'])
    expect(openText(s, l).text).toBe([verse, V2, C].join('\n\n'))
  })
  it('moves stanzas from place to place', () => {
    const move = (s: Score, i: number, to: Move) => {
      const was = openText(s, l)
      const w = way(was.text, was)
      const chunks = chunksOf(s, l, was.text, was, w)
      return withText(s, l, was.text, was, moved(chunks, chunks[i], to), w)
    }
    const s = type(tune(1), 'a b c d\n\ne f g h\n\ni j k l')
    const rows = (x: Score) => [0, 1, 2].map((v) => row(x, v))
    // the third one moves up
    const t = move(s, 1, 'text')
    expect([rows(t), t.verses]).toEqual([['a b c d', 'i j k l', '_ _ _ _'], ['e f g h']])
    // and makes room again, as in the text
    expect(rows(move(t, 1, { start: 0 }))).toEqual(['a b c d', 'e f g h', 'i j k l'])
    const none = move(s, 0, 'none')
    expect([rows(none), goals(none)]).toEqual([['e f g h', 'i j k l', '_ _ _ _'], ['none', '0.0', '0.1']])
    const two = type(tune(2), 'a b c d\n\ne f g h')
    expect(goals(two)).toEqual(['0.0', '0.0'])
    const apart = move(two, 1, { start: 0 })
    expect(goals(apart)).toEqual(['0.0', '0.1'])
    expect(row(move(apart, 1, { join: 0 }))).toBe('a b c d e f g h')
  })
})
