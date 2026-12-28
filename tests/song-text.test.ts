import { describe, expect, it } from 'vitest'
import { fromMusicXml } from '../src/io/musicxml-read'
import { toMusicXml } from '../src/io/musicxml-write'
import { setLyric } from '../src/model/edit'
import { singable, versesOf } from '../src/model/lyrics'
import { passes, printedLines } from '../src/model/passes'
import { validate } from '../src/model/score'
import { dropAt, openText, putAt, refit, setLines, shiftWords, wordAt, writeText } from '../src/model/song-text'
import { tinyScore } from '../src/model/tiny'
import type { Loc, Score } from '../src/model/types'
import { keyOf } from '../src/model/verses'

const l: Loc = { part: 0, staff: 0, voice: 0 }
const way = { other: 'en' as const, under: 3 }
const row = (s: Score, line = 0, a = 0, b = 99) => singable(s, l).filter((x) => x.pos.m >= a && x.pos.m <= b).map((x) => x.ev.lyrics?.[line]?.text ?? '_').join(' ')
const id = (s: Score, i: number) => singable(s, l)[i].ev.id
const text = (s: Score) => openText(s, l).text
/** What the field does with a changed text */
const put = (s: Score, t: string, pasted = false) => {
  const d = structuredClone(s)
  writeText(d, l, t, { ...way, under: s.verses?.length ? Math.max(1, versesOf(s, l)) : 3, pasted })
  expect(validate(d)).toEqual([])
  return d
}
/** Word by word, with a rest after each */
const typed = (s: Score, t: string) => {
  let gap = ''
  for (const w of t.match(/\S+\s*/g)!) {
    s = put(s, text(s).trimEnd() + gap + w)
    gap = /\s*$/.exec(w)![0]
  }
  return s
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
const grace = () => tinyScore({ title: 'T', pickup: 10080, meter: { beats: 3, unit: 4 }, voices: ['D4:4 | G4:2 B4:8 G4:8 | B4:2 A4:4 | G4:2 E4:4 | D4:2 D4:4 | G4:2 B4:8 G4:8 | B4:2 A4:4 | D5:2.'] })
const GRACE = 'Amazing grace, how sweet the sound,\nThat saved a wretch like me!'
const V1 = 'one two three four\nfive six seven eight\nnine ten'
const V2 = 'ba be bi bo\nca ce ci co\nfa fe'
const C = 'la le li lo\nda de do'
const SONG = `[Verse 1]\n${V1}\n\n[Verse 2]\n${V2}\n\n[Chorus]\n${C}`

describe('the text of a song', () => {
  it('shows a syllable or a sign for every note, by the melody', () => {
    const s = put(grace(), GRACE, true)
    expect(text(s)).toBe('A-ma-zing _ grace, how sweet the sound,\nThat saved a _ wretch like me!')
    expect(row(s)).toBe('A ma zing _ grace, how sweet the sound, That saved a _ wretch like me!')
  })
  it('is the same whether it is typed or pasted', () => {
    const twinkle = 'Twinkle twinkle little star,\nHow I wonder what you are.\n\nUp above the world so high,\nLike a diamond in the sky.'
    const x = 'C4:4 C4:4 G4:4 G4:4 | A4:4 A4:4 G4:2 | F4:4 F4:4 E4:4 E4:4 | D4:4 D4:4 C4:2'
    for (const [s, t] of [[grace(), GRACE], [tinyScore({ title: 'T', voices: [`${x} | ${x}`] }), twinkle]] as const) expect(text(typed(s, t))).toBe(text(put(s, t, true)))
  })
  it('is kept in files with its headings and lines', () => {
    const s = put(houses(), SONG, true)
    expect([text(s), goals(s)]).toEqual([SONG, ['0.0', '0.1', '4.0']])
    expect(text(fromMusicXml(toMusicXml(s)))).toBe(SONG)
  })
  it('moves everything along when words come or go', () => {
    const s = put(grace(), GRACE, true)
    const less = put(s, text(s).replace('sweet ', ''))
    expect(row(less)).toBe('A ma zing _ grace, how the sound, That saved a _ wretch like me! _')
    expect(text(put(less, text(less).replace('how', 'how sweet')))).toBe(text(s))
    const more = put(s, `Oh ${text(s)}`)
    expect([row(more), openText(more, l).lost]).toEqual(['Oh A ma zing _ grace, how sweet the sound, That saved a _ wretch like', 'me!'])
    // nothing is gone
    expect(text(more)).toBe(`Oh ${text(s)}`)
    expect(text(put(more, text(more).slice(3)))).toBe(text(s))
  })
  it('has signs and syllables that can be set by hand', () => {
    const s = put(grace(), GRACE, true)
    expect(row(put(s, text(s).replace('_ grace', 'grace')))).toBe('A ma zing grace, how sweet the sound, That saved a _ wretch like me! _')
    expect(row(put(s, text(s).replace('A-ma-zing _', 'A-_-ma-zing')))).toBe('A _ ma zing grace, how sweet the sound, That saved a _ wretch like me!')
    const whole = put(s, text(s).replace('A-ma-zing', 'Amazing').replace('_ ', '_ _ _ '))
    expect(row(whole)).toBe('Amazing _ _ _ grace, how sweet the sound, That saved a _ wretch like me!')
    // and fitted again
    refit(whole, l, way)
    expect(text(whole)).toMatch(/^Amazing( _)* grace, how/)
    expect(row(put(tune(1), '_ a _ b'))).toBe('_ a _ b')
    expect(row(put(tune(1), 'l‿a b_ c'))).toBe('l a b _ c')
  })
  it('takes over what is changed on the notes', () => {
    const s = put(houses(), SONG, true)
    setLyric(s, id(s, 1), 0, { text: 'zwei', syl: 'single' })
    expect(text(s)).toBe(SONG.replace('two', 'zwei'))
    dropAt(s, l, id(s, 2), 0)
    expect([row(s), text(s)]).toEqual(['one zwei four five six seven eight nine ten _ _ _ la le li lo da de do', SONG.replace('two three', 'zwei')])
    putAt(s, l, id(s, 2), 0, [{ text: 'drei', syl: 'single' }], true)
    expect(text(s)).toBe(SONG.replace('two three', 'zwei drei'))
    putAt(s, l, id(s, 2), 0, [null], false)
    expect(text(s)).toBe(SONG.replace('two three', 'zwei _'))
    shiftWords(s, l, id(s, 4), 0, 1)
    expect([text(s), openText(s, l).lost]).toEqual([SONG.replace('two three', 'zwei _').replace('five', '_ five'), 'ten'])
  })
  it('ends and joins words that lose a syllable', () => {
    const s = put(tune(1), 'won-der-ful day')
    dropAt(s, l, id(s, 2), 0)
    expect(text(s)).toBe('won-der day')
    putAt(s, l, id(s, 1), 0, [{ text: 'der', syl: 'begin' }, { text: 'land', syl: 'single' }], false)
    expect(text(s)).toBe('won-der-land')
  })
  it('lets a word go on in the next line', () => {
    const s = put(houses(), 'one two three four five six seven to-\nnight, dear', true)
    expect(text(s)).toBe('one two three four five six seven to-\nnight, dear')
    expect(singable(s, l)[8].ev.lyrics![0]!.syl).toBe('end')
    expect(singable(put(s, `${text(s)} me`), l)[8].ev.lyrics![0]!.syl).toBe('end')
  })
  it('leads verses with other words through a repeat into their own endings', () => {
    const s = put(houses(), 'one two three four five six seven eight nine ten\n\nun deux trois quatre cinq six sept huit neuf dix', true)
    expect([row(s, 0, 0, 3), row(s, 1, 0, 3)]).toEqual(['one two three four five six seven eight nine ten _ _', 'un deux trois quatre cinq six sept huit _ _ neuf dix'])
  })
  it('is read from the notes if there is none', () => {
    const s = put(houses(), SONG, true)
    delete s.words
    expect(goals(s)).toEqual(['0.0', '0.1', '4.0'])
    expect(text(s).replace(/\s+/g, ' ')).toBe(SONG.replace(/ \d\]/g, ']').replace(/\s+/g, ' '))
    // and written back nothing changes
    expect([0, 1].map((v) => row(put(s, text(s)), v))).toEqual([0, 1].map((v) => row(s, v)))
  })
  it('shows both endings of a verse that comes again, which is written once', () => {
    const again = `${V1}\n\n${V1.replace('nine ten', 'last time')}`
    const s = put(houses(), again, true)
    expect([row(s, 1, 0, 3), text(s)]).toEqual(['_ _ _ _ _ _ _ _ _ _ last time', again])
    // now the second time differs
    const t = put(s, again.replace(/two(?=[^]*last)(?![^]*two)/, 'zwei'))
    expect([row(t, 0, 0, 3), row(t, 1, 0, 3)]).toEqual(['one two three four five six seven eight nine ten _ _', 'one zwei three four five six seven eight _ _ last time'])
  })
  it('does not take empty endings for the same words', () => {
    const s = put(houses(), `${V1}\n\n${V2}\n\nda da`, true)
    expect(text(s)).toBe(`${V1}\n\n${V2}\n\nda da`)
  })
  it('takes a verse out, and the next one moves up', () => {
    const s = put(tune(1), 'a b c d\n\ne f g h\n\ni j k l\n\nm n o p', true)
    expect([goals(s), s.verses]).toEqual([['0.0', '0.1', '0.2', 'text'], ['m n o p']])
    const t = put(s, 'a b c d\n\ni j k l\n\nm n o p')
    expect([row(t), row(t, 1), row(t, 2), t.verses]).toEqual(['a b c d', 'i j k l', 'm n o p', undefined])
    const none = put(s, '')
    expect([row(none), row(none, 1), row(none, 2), none.verses, none.words]).toEqual(['_ _ _ _', '_ _ _ _', '_ _ _ _', undefined, undefined])
  })
  it('swaps two verses', () => {
    const t = put(put(tune(1), 'a b c d\n\ne f g h', true), 'e f g h\n\na b c d')
    expect([row(t), row(t, 1)]).toEqual(['e f g h', 'a b c d'])
  })
  it('writes a chorus once, whichever time it is changed', () => {
    const song = (a: string, b: string) => `[Verse 1]\n${V1}\n\n[Chorus]\n${a}\n\n[Verse 2]\n${V2}\n\n[Chorus]\n${b}`
    const plain = houses()
    for (const m of [0, 2, 3]) for (const k of ['repeatStart', 'repeatEnd', 'volta'] as const) delete plain.measures[m][k]
    let s = put(plain, song(C, C), true)
    expect(goals(s)).toEqual(['0.0', '4.0', '0.1', 'same'])
    const D = C.replace('la', 'sha')
    s = put(s, song(D, C))
    expect([row(s, 0, 4), text(s)]).toEqual(['sha le li lo da de do', song(D, D)])
    s = put(s, song(D, C))
    expect([row(s, 0, 4), text(s)]).toEqual(['la le li lo da de do', song(C, C)])
  })
  it('follows headings that name a section', () => {
    const s = tune(4)
    s.measures[0].section = 'A'
    s.measures[2].section = 'B'
    expect(goals(put(s, '[A]\na b c d\n\n[B]\ne f g h\n\n[A]\ni j k l', true))).toEqual(['0.0', '2.0', '0.1'])
  })
  it('keeps words that have no note until there is one', () => {
    const s = put(tune(1), 'one two three four\nfive six', true)
    expect([row(s), text(s), openText(s, l).lost]).toEqual(['one two three four', 'one two three four\nfive six', 'five six'])
    const more = tune(2)
    singable(s, l).forEach((x, i) => setLyric(more, id(more, i), 0, x.ev.lyrics![0]!))
    more.words = s.words
    expect(openText(more, l)).toMatchObject({ text: 'one two three four\nfive six', room: true })
    expect(row(put(more, text(more)))).toBe('one two three four five six _ _')
  })
  it('waits for the first notes', () => {
    const s = tinyScore({ title: 'T', voices: ['R'] })
    s.words = 'one two'
    expect(openText(s, l)).toMatchObject({ text: 'one two', blocks: [{ to: 'none' }] })
    const t = tune()
    t.words = 'wonderful two'
    expect(text(put(t, text(t), true))).toMatch(/^won-der-ful( _)* two$/)
  })
})
describe('the beginning', () => {
  /** Verse and chorus; the chorus has as many notes as the words have syllables */
  const song = (first: string) => {
    const s = tune(10)
    s.measures[0].section = first
    s.measures[2].section = 'Verse'
    s.measures[6].section = 'Chorus'
    return s
  }
  const words = 'a b c d e f g h\ni j k l m n o p'
  const start = (s: Score) => singable(s, l).findIndex((x) => x.ev.lyrics?.some(Boolean))
  it('of the words is that of the song, not where they suit the notes best', () => {
    for (const t of [words, `[Verse 1]\n${words}`, 'a b']) {
      expect(start(put(song('Verse'), t, true))).toBe(0)
      expect(start(typed(song('Verse'), t))).toBe(0)
      // an intro is played
      expect(start(put(song('Intro'), t, true))).toBe(8)
    }
    expect(start(put(song('Verse'), `[Chorus]\n${words}`, true))).toBe(24)
  })
  it('is found again for a song whose words stand too late', () => {
    const s = song('Verse')
    'won- der- ful day and more'.split(' ').forEach((x, i) => setLyric(s, id(s, 24 + i), 0, { text: x.replace('-', ''), syl: (['begin', 'middle', 'end'] as const)[i] ?? 'single' }))
    expect(goals(s)).toEqual(['6.0'])
    refit(s, l, way)
    expect([start(s), text(s).replace(/ _/g, '')]).toEqual([0, 'won-der-ful day and more'])
  })
  it('keeps a heading that waits for its words', () => {
    const s = put(song('Verse'), '[Chorus]\n')
    expect(text(s)).toBe('[Chorus]\n')
    expect(goals(put(s, '[Chorus]\na b'))).toEqual(['6.0'])
  })
})
describe('songs with several repeats', () => {
  type Info = Partial<Score['measures'][number]>
  const song = (bars: number, info: Record<number, Info>, pickup = false) => {
    const s = tinyScore({ title: 'T', ...(pickup && { pickup: 10080 }), voices: [[...(pickup ? ['G3:4'] : []), ...Array(bars).fill(four)].join(' | ')] })
    for (const [m, x] of Object.entries(info)) Object.assign(s.measures[+m], x)
    return s
  }
  const two = (at: number): Record<number, Info> => ({ [at]: { volta: [1], repeatEnd: 2 }, [at + 1]: { volta: [2] } })
  const forms: Record<string, Score> = {
    'verse and chorus with two endings each': song(8, { 0: { repeatStart: true, section: 'Verse' }, ...two(2), 4: { repeatStart: true, section: 'Chorus' }, ...two(6) }),
    'verse and chorus in one repeat': song(7, { 0: { repeatStart: true, section: 'Verse' }, 2: { section: 'Chorus' }, ...two(4) }),
    'three endings': song(6, { 0: { repeatStart: true }, 2: { volta: [1], repeatEnd: 2 }, 3: { volta: [2], repeatEnd: 2 }, 4: { volta: [3] } }),
    'three repeats': song(6, { 0: { repeatStart: true }, 1: { repeatEnd: 2 }, 2: { repeatStart: true }, 3: { repeatEnd: 2 }, 4: { repeatStart: true }, 5: { repeatEnd: 2 } }),
    'dal segno al coda': song(8, { 0: { section: 'Verse', jump: 'segno' }, 2: { section: 'Chorus' }, 3: { jump: 'toCoda' }, 4: { section: 'Bridge' }, 5: { jump: 'dsCoda' }, 6: { section: 'Coda', jump: 'coda' } }),
    'upbeat and da capo': song(4, { 1: { section: 'A' }, 2: { jump: 'fine' }, 3: { section: 'B' }, 4: { jump: 'dcFine' } }, true),
  }
  const SOUNDS = 'ba be bi bo bu da de di do du fa fe fi fo fu ga ge gi go gu la le li lo lu ma me mi mo mu'.split(' ')
  const words = (s: Score, heads: boolean) =>
    passes(s, l)
      .map((p, k) => `${heads && s.measures[p.start].section ? `[${s.measures[p.start].section}]\n` : ''}${p.notes.map((_, i) => SOUNDS[(i + k * 7) % 30] + (k % 2 ? 'n' : '')).join(' ')}`)
      .join('\n\n')
  const rows = (s: Score) => [0, 1, 2, 3].map((v) => row(s, v))
  it.each(Object.entries(forms))('go through %s in the order they are played', (_, s) => {
    for (const heads of [false, true]) {
      const t = words(s, heads)
      const d = put(s, t, true)
      expect(goals(d)).toEqual(passes(s, l).map((p) => `${p.start}.${p.line}`))
      expect(text(d)).toBe(t)
      expect(rows(typed(s, t))).toEqual(rows(d))
      // fewer lines and all of them again
      const lines = versesOf(d, l)
      const e = structuredClone(d)
      setLines(e, l, 1, way)
      expect(versesOf(e, l)).toBe(1)
      setLines(e, l, lines, way)
      expect(rows(e)).toEqual(rows(d))
    }
  })
  it('write a chorus that is given once on the first line', () => {
    const s = put(forms['verse and chorus with two endings each'], '[Verse]\na b c d e f g h i j k l\n\n[Verse]\nm n o p q r s t u v w x\n\n[Chorus]\nba be bi bo bu da de di do du fa', true)
    expect(goals(s)).toEqual(['0.0', '0.1', '4.0'])
  })
  it('let a chorus with an own ending be typed after its heading', () => {
    let s = put(forms['verse and chorus in one repeat'], '[Verse]\na b c d e f g h\n\n[Chorus]\nba be bi bo bu da de di do du fa fe\n\n[Verse]\ni j k l m n o p', true)
    s = put(s, `${text(s)}\n\n[Chorus]\n`)
    expect(text(s).match(/Chorus/g)).toHaveLength(2)
    s = put(s, `${text(s)}ba be bi bo bu da de di la le li lo`)
    expect([goals(s), row(s, 1, 2, 5)]).toEqual([['0.0', '2.0', '0.1', '2.1'], '_ _ _ _ _ _ _ _ _ _ _ _ la le li lo'])
    // in a whole text, the heading alone says that it comes again
    const whole = put(forms['verse and chorus in one repeat'], '[Verse]\na b c d e f g h\n\n[Chorus]\nba be bi bo bu da de di do du fa fe\n\n[Verse]\ni j k l m n o p\n\n[Chorus]', true)
    expect([goals(whole), row(whole, 1, 5, 5)]).toEqual([['0.0', '2.0', '0.1', '2.1'], 'do du fa fe'])
    expect(text(whole).match(/Chorus/g)).toHaveLength(2)
  })
  const LINES = 'a b c d e f\ng h i j k l\nm n o p q r s t'
  it('keep their lines when a repeat, a section or endings are put in', () => {
    const s = put(song(5, {}), LINES, true)
    s.measures[2].section = 'Chorus'
    expect(text(s)).toBe('a b c d e f\ng h\n\n[Chorus]\ni j k l\nm n o p q r s t')
    delete s.measures[2].section
    expect(text(s)).toBe(LINES)
    // the words under the second ending are sung the second time
    Object.assign(s.measures[2], { volta: [1], repeatEnd: 2 })
    Object.assign(s.measures[3], { volta: [2] })
    expect(text(s)).toBe('a b c d e f\ng h i j k l\n\na b c d e f\ng h\nm n o p\n\nq r s t')
    expect(wordAt(s, l, id(s, 12), 1)?.text).toBe('m')
    putAt(s, l, id(s, 12), 1, [{ text: 'mm', syl: 'single' }], false)
    expect([row(s, 0, 2, 3), row(s, 1, 0, 3)]).toEqual(['i j k l _ _ _ _', '_ _ _ _ _ _ _ _ _ _ _ _ mm n o p'])
  })
  it('leave an upbeat before a repeat to the part it leads into', () => {
    const s = tinyScore({ title: 'T', voices: ['C4:4 D4:4 E4:4 F4:4 | G4:2. G4:4 | C4:4 D4:4 E4:4 F4:4'] })
    writeText(s, l, 'a b c d e\noh f g h i', { ...way, pasted: true })
    s.measures[1].repeatEnd = 2
    const before = row(s)
    expect(row(put(s, `${text(s)} `))).toBe(before)
  })
  describe('with an upbeat before each part', () => {
    const [A, E, one] = ['A4:8 F4:8 A4:8 C5:8', 'G4:4 G4:8 G4:8', 'B4:8 G4:8 B4:8 G4:8 | C5:4 G4:8 G4:8']
    const D = 'D4:8 D4:8 G4:8 G4:8'
    const upbeats = () => {
      const s = tinyScore({ title: 'T', meter: { beats: 2, unit: 4 }, voices: [`r:4 G4:8 G4:8 | ${A} | ${E} | ${one} | B4:8 G4:8 E4:8 D4:8 | C4:4 G4:8 G4:8 | ${D} | ${D} | ${A} | ${E} | ${one} | B4:8 G4:8 E4:8 D4:8 | C4:4 E4:8 E4:8 | E4:2`] })
      const info: Record<number, Info> = { 1: { repeatStart: true }, 3: { volta: [1] }, 4: { volta: [1], repeatEnd: 2 }, 5: { volta: [2] }, 6: { volta: [2] }, 9: { repeatStart: true }, 11: { volta: [1] }, 12: { volta: [1], repeatEnd: 2 }, 13: { volta: [2] }, 14: { volta: [2] } }
      for (const [k, x] of Object.entries(info)) Object.assign(s.measures[+k], x)
      return s
    }
    const [V, W, X, Y] = ['ba be bi bo bu da de,\ndi do du fa fe fi fo.', 'la le li lo lu ma me mi mo mu.', 'sa se si so su ta te,\nti to tu wa we wi wo.', 'ga ge gi']
    const parts = [V, V, W, X, X, Y]
    it('begins each part with its upbeat, also without empty lines', () => {
      const s = put(upbeats(), parts.join('\n'), true)
      expect(goals(s)).toEqual(['1.0', '1.1', '7.0', '9.0', '9.1', '15.0'])
      expect(text(s)).toBe(parts.join('\n\n'))
      expect(row(s, 0, 0, 1)).toBe('ba be bi bo bu da')
    })
    it('comes to the same when the lines are typed one after the other', () => {
      let s = upbeats()
      for (const x of parts.join('\n').split('\n')) s = put(s, `${text(s)}${text(s) ? '\n' : ''}${x}`)
      expect(rows(s)).toEqual(rows(put(upbeats(), parts.join('\n'), true)))
    })
    it('prints the words of a second ending on the first line', () => {
      const s = put(upbeats(), parts.join('\n'), true)
      const printed = printedLines(s, l)
      for (const n of singable(s, l)) n.ev.lyrics?.forEach((x, v) => x && expect(printed.get(n.ev.id)?.[v] ?? v).toBe(0))
      // two verses that are different have two lines, but not under the endings
      const t = put(upbeats(), [V, X, W, X, X, Y].join('\n\n'), true)
      const at = (m: number) => singable(t, l).filter((n) => n.pos.m === m).map((n) => n.ev.lyrics?.flatMap((x, v) => (x ? [printedLines(t, l).get(n.ev.id)?.[v] ?? v] : [])).join())
      expect([at(1), at(5)]).toEqual([['0,1', '0,1', '0,1', '0,1'], ['0', '0', '0', '0']])
    })
    it('finds the words of an upbeat also on the line of the part before', () => {
      const s = put(upbeats(), parts.join('\n'), true)
      const old = structuredClone(s)
      const n = singable(old, l).filter((x) => x.pos.m === 6).slice(1)
      for (const { ev } of n) ev.lyrics = [null, ev.lyrics![0]]
      expect(text(old)).toBe(text(s))
      expect(rows(put(old, `${text(old)} `))).toEqual(rows(s))
    })
  })
  it('keep a word behind many signs when its stanza moves to a shorter part', () => {
    let s = song(9, { 0: { repeatStart: true, section: 'Verse' }, 2: { section: 'Chorus' }, 7: { volta: [1], repeatEnd: 2 }, 8: { volta: [2] } })
    s = put(s, `[Verse]\na b c _ d\n\n${'_ '.repeat(19)}far`)
    s = put(s, `${text(s)}\n\n[A]\nba be bi bo bu da de di do\ndu fa fe fi fo fu ga`, true)
    expect(text(s)).toContain('far')
  })
  it('do not hide words of a verse that does not come to an ending', () => {
    const s = put(song(4, {}), 'a b c d e f g h i j k l m n o p\n\nba be bi bo bu da de di do du fa fe fi fo fu ga', true)
    Object.assign(s.measures[2], { volta: [1], repeatEnd: 2 })
    Object.assign(s.measures[3], { volta: [2] })
    const o = openText(s, l)
    expect(o.lost).toBe('m n o p do du fa fe')
    for (const w of 'a h l m p ba di do fe fi ga'.split(' ')) expect(o.text.split(/\s+/)).toContain(w)
  })
})
describe('text and notes', () => {
  const forms: (() => Score)[] = [
    grace,
    () => tune(4),
    houses,
    () => {
      const s = tune(6)
      s.measures[0].repeatStart = true
      s.measures[5].repeatEnd = 2
      return s
    },
    () => {
      const s = tune(6)
      s.measures[0].section = 'Verse'
      s.measures[3].section = 'Chorus'
      return s
    },
  ]
  forms.push(() => {
    const s = tune(9)
    Object.assign(s.measures[0], { repeatStart: true, section: 'Verse' })
    Object.assign(s.measures[2], { volta: [1], repeatEnd: 2 })
    Object.assign(s.measures[3], { volta: [2] })
    Object.assign(s.measures[4], { repeatStart: true, section: 'Chorus' })
    Object.assign(s.measures[6], { volta: [1], repeatEnd: 2 })
    Object.assign(s.measures[7], { volta: [2] })
    return s
  })
  const WORDS = 'a the love me you river wonderful morning sing, never oh! heart believe again sweet home tomorrow night day light.'.split(' ')
  const said = (t: string) => (t.replace(/^\[.*\]$/gm, '').toLowerCase().replace(/[-_]/g, '').match(/\p{L}+/gu) ?? []).sort().join(' ')
  it.each(forms.map((f, i) => [i, f] as const))('are always the same, however they are changed (%i)', (no, form) => {
    let seed = no + 1
    const random = (n: number) => Math.floor(((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * n)
    const word = () => WORDS[random(WORDS.length)]
    const stanza = () => ['', '[Verse]\n', '[Chorus]\n'][random(3)] + Array.from({ length: 1 + random(3) }, () => Array.from({ length: 3 + random(5) }, word).join(' ')).join('\n')
    for (let n = 0; n < 25; n++) {
      let s = form()
      const log: string[] = []
      for (let k = 0; k < 6; k++) {
        const now = text(s)
        const how = k ? random(7) : 0
        let want = now
        if (how === 0) s = put(s, (want = [now, stanza(), stanza()].filter(Boolean).join('\n\n')), true)
        else if (how < 5) {
          const x = now.split(/(\s+)/)
          const i = 2 * random((x.length + 1) / 2)
          if (/[[\]]/.test(x[i])) continue
          x[i] = [word(), `${x[i]} ${word()}`, '', `${x[i]} _`][how - 1]
          s = put(s, (want = x.join('')))
        } else {
          s = structuredClone(s)
          shiftWords(s, l, id(s, random(singable(s, l).length)), random(versesOf(s, l)), how === 5 ? 1 : -1)
        }
        log.push(want)
        // no word is gone, and what is read from the notes gives the same notes
        expect(said(text(s)), log.join('\n---\n')).toBe(said(want))
        const again = put(s, text(s))
        expect([0, 1, 2, 3].map((v) => row(again, v)), log.join('\n---\n')).toEqual([0, 1, 2, 3].map((v) => row(s, v)))
        expect(text(again)).toBe(text(s))
      }
    }
  })
})
