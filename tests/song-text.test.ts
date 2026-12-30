import { describe, expect, it } from 'vitest'
import { fromMusicXml } from '../src/io/musicxml-read'
import { toMusicXml } from '../src/io/musicxml-write'
import { singable } from '../src/model/lyrics'
import { rollOut } from '../src/model/passes'
import { validate } from '../src/model/score'
import { read, render } from '../src/model/song-row'
import { openText, putAt, refit, setVerses, shiftWords, wordAt, wordsUnder, writeText } from '../src/model/song-text'
import { tinyScore } from '../src/model/tiny'
import type { Loc, Score } from '../src/model/types'
import { printedLines } from '../src/model/verses'
import { setLyric } from './helpers'

const l: Loc = { part: 0, staff: 0, voice: 0 }
const way = { other: 'en' as const }
const row = (s: Score, line = 0, a = 0, b = 99) => singable(s, l).filter((x) => x.pos.m >= a && x.pos.m <= b).map((x) => x.ev.lyrics?.[line]?.text || '_').join(' ')
const id = (s: Score, i: number) => singable(s, l)[i].ev.id
const text = (s: Score) => openText(s, l).text
/** Lines of words that are printed */
const lines = (s: Score) => [0, 1, 2, 3, 4, 5].filter((v) => /[^_ ]/.test(row(s, v))).length
/** What the field does with a changed text */
const put = (s: Score, t: string, pasted = false) => {
  const d = structuredClone(s)
  writeText(d, l, t, { ...way, pasted })
  expect(validate(d)).toEqual([])
  return d
}
/** Word by word, with a rest after each */
const typed = (s: Score, t: string) => {
  let [gap, now] = ['', '']
  for (const w of t.match(/\S+\s*/g)!) {
    s = structuredClone(s)
    now = render(writeText(s, l, now.trimEnd() + gap + w, way, now).under).text
    gap = /\s*$/.exec(w)![0]
  }
  return s
}
const red = (s: Score) => ((o) => o.red.map(([a, b]) => o.text.slice(a, b)))(openText(s, l))
/** The same song, where repeats should have the same words */
const strict = (s: Score) => ({ ...s, settings: { ...s.settings, sameWords: true } })
/** The text as one row, without anything that is only decoration */
const flat = (s: Score) => text(s).replace(/^\[.*\]$/gm, '').split(/\s+/).filter(Boolean).join(' ')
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
const V1 = 'da da du do\nna ne ni no\nsa so'
const V2 = 'ba be bi bo\nca ce ci co\nfa fe'
const C = 'la le li lo\nda de do'
const SONG = `[Verse 1]\n${V1}\n\n[Verse 2]\n${V2}\n\n[Chorus]\n${C}`

describe('the text of a song', () => {
  it('puts one syllable on each note, and signs only if someone asks for them', () => {
    const s = put(grace(), GRACE, true)
    expect(text(s)).toBe('A-ma-zing grace, how sweet the sound,\nThat saved a wretch like me!')
    expect(row(s)).toBe('A ma zing grace, how sweet the sound, That saved a wretch like me! _ _')
    refit(s, l, way)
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
    expect(text(s)).toBe(SONG)
    const back = fromMusicXml(toMusicXml(s))
    expect([text(back), row(back), row(back, 1)]).toEqual([SONG, row(s), row(s, 1)])
  })
  it('moves everything along to the end of the song when words come or go', () => {
    const s = put(houses(), SONG, true)
    expect([row(s), row(s, 1)]).toEqual(['da da du do na ne ni no sa so _ _ la le li lo da de do', 'ba be bi bo ca ce ci co _ _ fa fe _ _ _ _ _ _ _'])
    const less = put(s, SONG.replace('na ne', 'na'))
    expect([row(less), row(less, 1)]).toEqual(['da da du do na ni no sa so ba _ _ le li lo da de do _', 'be bi bo ca ce ci co fa _ _ fe la _ _ _ _ _ _ _'])
    const more = put(s, SONG.replace('na ne', 'na _ ne'))
    expect([row(more), row(more, 1)]).toEqual(['da da du do na _ ne ni no sa _ _ fe la le li lo da de', 'so ba be bi bo ca ce ci _ _ co fa _ _ _ _ _ _ _'])
    // what is too much stands after the music
    expect([more.after, less.after]).toEqual(['do', undefined])
    for (const x of [less, more]) expect(text(put(x, SONG))).toBe(SONG)
  })
  it('takes headings, empty lines and new lines for decoration', () => {
    const s = put(houses(), SONG, true)
    // a text without any gets the usual ones
    const bare = put(s, SONG.replace(/\s+/g, ' ').replace(/\[.*?\] /g, ''))
    expect([row(bare), row(bare, 1), text(bare)]).toEqual([row(s), row(s, 1), expect.stringContaining('[Chorus]\nla')])
    for (const t of [SONG.replace(/(?<!Verse) /g, '\n'), SONG.replaceAll(' d', '\n\n[Chorus]\nd'), SONG.replaceAll('Verse 2', 'Bridge')]) {
      const d = put(s, t)
      expect([row(d), row(d, 1), text(d)]).toEqual([row(s), row(s, 1), t])
    }
  })
  it('has signs and syllables that can be set by hand', () => {
    const s = put(grace(), GRACE, true)
    refit(s, l, way)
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
    expect(text(s)).toBe(SONG.replace('da da', 'da zwei'))
    putAt(s, l, id(s, 2), 0, [{ text: 'drei', syl: 'single' }], true)
    // the last word has no note any more
    const now = SONG.replace(/ do$/, '')
    expect([text(s), s.after]).toEqual([now.replace('da da', 'da zwei drei'), 'do'])
    putAt(s, l, id(s, 2), 0, [null], false)
    expect(text(s)).toBe(now.replace('da da', 'da zwei _'))
    expect(shiftWords(s, l, id(s, 3), 0, -1)).toBe(true)
    expect(text(s)).toBe(now.replace('da da', 'da zwei'))
    shiftWords(s, l, id(s, 12), 0, 1)
    expect(text(s)).toBe(now.replace('da da', 'da zwei').replace('la', '_ la'))
  })
  it('takes chords out of pasted text', () => {
    expect(text(put(tune(), '[Verse]\n[C]da du [G7]di do\nAm   F\nna ne ni no (x2)', true))).toBe('[Verse]\nda du di do\nna ne ni no')
  })
  it('ends and joins words that lose a syllable', () => {
    const s = put(tune(1), 'won-der-ful day')
    putAt(s, l, id(s, 2), 0, [null], false)
    expect(text(s)).toBe('won-der _ day')
    putAt(s, l, id(s, 1), 0, [{ text: 'der', syl: 'begin' }, { text: 'land', syl: 'single' }], false)
    expect(text(s)).toBe('won-der-land day')
  })
  it('lets a word go on in the next line', () => {
    const s = put(houses(), 'da da du do na ne ni to-\nnight, so', true)
    expect(text(s)).toMatch(/^da da du do na ne ni to-\nnight, so\n/)
    expect(singable(s, l)[8].ev.lyrics![0]!.syl).toBe('end')
    const more = text(put(s, 'da da du do na ne ni to-\nnight, so me'))
    expect(more).toContain('to-\nnight, so me')
  })
  it('is read from the notes if there is none', () => {
    const s = put(houses(), SONG, true)
    for (const { ev } of singable(s, l)) ev.lyrics?.forEach((x) => x && delete x.before)
    expect(flat(s)).toBe(flat(put(houses(), SONG, true)))
    expect(text(s)).toContain('[Chorus]\nla')
    // and written back nothing changes
    expect([0, 1].map((v) => row(put(s, text(s)), v))).toEqual([0, 1].map((v) => row(s, v)))
  })
  it('has the same words again in a repeat without any', () => {
    const s = put(houses(), `${V1}\n\n_ _ _ _ _ _ _ _ _ _\n\n${C}`, true)
    // the first time’s words, but the other ending has none
    expect(text(s)).toBe(`${V1}\n\n${V1.replace('\nsa so', ' _ _')}\n\n${C}`)
    expect([lines(s), row(s, 0, 4)]).toEqual([1, C.replace('\n', ' ')])
    // the text ends with them only if the part before is complete
    expect(text(put(houses(), V1, true))).toBe(`${V1}\nda da du do\nna ne ni no`)
    expect(text(put(houses(), 'da da du', true))).toBe('[Verse]\nda da du')
  })
  describe('that does not suit the repeats', () => {
    it('stays as it is, and is red where a part begins within a line', () => {
      const few = put(houses(), SONG.replace('na ne', 'na'), true)
      expect([text(few), red(few)]).toEqual([SONG.replace('na ne', 'na'), ['ba', 'la']])
      expect(openText(few, l).off).toEqual({ word: 'ba', by: -1 })
      const many = put(houses(), SONG.replace('na ne', 'na nu nu ne'), true)
      expect([text(many), red(many), many.after]).toEqual([SONG.replace('na ne', 'na nu nu ne').replace(/ de do$/, ''), ['sa so', 'fa fe'], 'de do'])
      expect(openText(many, l).off).toEqual({ word: 'sa', by: 2 })
      expect([red(put(few, SONG)), openText(put(few, SONG), l).off]).toEqual([[], undefined])
    })
    it('has no signs for a repeat without words, but shows the heading of another part', () => {
      const t = `[Verse 1]\n${V1}\n\n[Chorus]\n${C}`
      const s = put(houses(), t, true)
      // the chorus is a second line of the verse, if that is allowed
      expect([text(s), red(s), row(s, 1, 0, 0)]).toEqual([t, [], 'la le li lo'])
      expect([red(strict(s))[0], openText(strict(s), l).off]).toEqual(['[Chorus]', { says: 'Chorus', plays: 'Verse' }])
      expect(openText(s, l).ending).toBe(3)
      // a part that does not repeat has its own heading in any case
      expect(red(put(houses(), SONG.replace('[Chorus]', '[Verse 3]'), true))).toEqual(['[Verse 3]'])
    })
    it('is red where a repeat has other words, if it should have the same', () => {
      const same = strict(put(houses(), `${V1}\n\n${V1.replace('sa so', 'mu mo')}\n\n${C}`, true))
      // another ending has other words
      expect(red(same)).toEqual([])
      const other = put(same, text(same).replace(/(?<=\n\n)da da/, 'da zwei'))
      expect([red(other), openText(other, l).off]).toEqual([['zwei'], { word: 'zwei', first: 'da' }])
      // commas and capitals are no other words
      expect(red(put(same, text(same).replace(/(?<=\n\n)da da/, 'Da, da')))).toEqual([])
      const none = put(same, text(same).replace(/(?<=\n\n)da da/, '_ _'))
      // where only some words are left out, the others are others
      expect([red(none), openText(none, l).off]).toEqual([['_ _'], { word: '_', first: 'da' }])
      expect(fromMusicXml(toMusicXml(other)).settings.sameWords).toBe(true)
      expect(fromMusicXml(toMusicXml(houses())).settings.sameWords).toBe(false)
    })
    it('says nothing about a text in one line, or lines that end elsewhere', () => {
      expect(red(put(houses(), SONG.replace(/\[.*?\]\n/g, '').replace(/\s+/g, ' ').replace('na ne', 'na'), true))).toEqual([])
      expect(red(put(houses(), SONG.replace('di do', 'di\ndo'), true))).toEqual([])
    })
  })
  it('prints what the notes cannot take after the music, as it was written', () => {
    const more = '2. e f g h\n\n[Bridge]\nwon-der-ful _ day\n\n3. m n\no p'
    const s = put(tune(1), `a b c d\n\n${more}`, true)
    expect([row(s), lines(s), text(s), s.after]).toEqual(['a b c d', 1, 'a b c d', more.replace('won-der-ful _', 'wonderful')])
    // more verses under the notes come from there, and go back
    setVerses(s, l, 2)
    expect([row(s, 1), text(s)]).toEqual(['e f g h', 'a b c d\n\n2. e f g h'])
    setVerses(s, l, 1)
    expect([lines(s), s.after]).toEqual([1, more.replace('won-der-ful _', 'wonderful')])
    // a line stays whole, and so does a verse
    expect(put(tune(1), 'a b c d e f').after).toBe('e f')
    expect(put(tune(2), 'a b c d\n\ne f g h i j').after).toBe('e f g h i j')
    // what was there before comes behind it
    expect(put(s, 'a b c d x').after).toMatch(/^x\n\n2\. e/)
    const none = put(s, '')
    expect([row(none), lines(none), none.after]).toEqual(['_ _ _ _', 0, s.after])
  })
  it('gives a verse that leaves the notes its number, but no chorus that is there already', () => {
    const s = tune(2)
    s.measures[1].section = 'Chorus'
    s.settings.verses = 2
    writeText(s, l, 'a b c d\n\nla le li lo\n\ne f g h\n\nla le li lo', { ...way, pasted: true })
    expect([row(s), row(s, 1)]).toEqual(['a b c d la le li lo', 'e f g h _ _ _ _'])
    setVerses(s, l, 1)
    expect([text(s), s.after]).toEqual(['a b c d\n\nla le li lo', '2. e f g h'])
    setVerses(s, l, 2)
    expect(text(s)).toBe('a b c d\n\nla le li lo\n\n2. e f g h\n\nla le li lo')
    // two verses in a repeat take two at once
    const two = put(houses(), SONG, true)
    two.after = `3. ${V1.replaceAll('d', 'j')}\n\n4. ${V2.replaceAll('b', 'h')}\n\n5. x`
    setVerses(two, l, 2)
    expect([row(two, 2, 0, 0), row(two, 3, 0, 0), two.after]).toEqual(['ja ja ju jo', 'ha he hi ho', '5. x'])
  })
  it('has words that come again once under the notes', () => {
    const last = `${V1}\n\n${V1.replace('sa so', 'mu mo')}`
    const s = put(houses(), last, true)
    expect([text(s), row(s, 0, 0, 3), lines(s)]).toEqual([last, 'da da du do na ne ni no sa so _ _', 2])
    expect([row(s, 1, 0, 3), printedLines(s, l).get(id(s, 10))]).toEqual(['_ _ _ _ _ _ _ _ _ _ mu mo', [0, 0]])
    // a word that is changed on the sheet stands there for both times
    putAt(s, l, id(s, 1), 0, [{ text: 'zwei', syl: 'single' }], false)
    expect(text(s)).toBe(last.replaceAll('da da', 'da zwei'))
    // in the text it is only this one, and then the repeat has a line of its own
    const t = put(s, text(s).replace('zwei', 'da'))
    expect([row(t, 0, 0, 0), row(t, 1, 0, 0)]).toEqual(['da da du do', 'da zwei du do'])
    // so it has if a word is changed on the line below
    putAt(s, l, id(s, 0), 1, [{ text: 'eins', syl: 'single' }], false)
    expect([row(s, 0, 0, 0), row(s, 1, 0, 0)]).toEqual(['da zwei du do', 'eins zwei du do'])
  })
  it('reads the lines of words of other programs', () => {
    const s = houses()
    'a b c d e f g h i j'.split(' ').forEach((x, i) => setLyric(s, id(s, i), 0, { text: x, syl: 'single' }))
    'y z'.split(' ').forEach((x, i) => setLyric(s, id(s, 10 + i), 0, { text: x, syl: 'single' }))
    setLyric(s, id(s, 12), 0, { text: 'end', syl: 'single' })
    expect(flat(s)).toBe('a b c d e f g h i j a b c d e f g h y z end')
    // words that stand on the second line though their part comes once
    const low = houses()
    'a b c d'.split(' ').forEach((x, i) => setLyric(low, id(low, i), 0, { text: x, syl: 'single' }))
    'v w x y z'.split(' ').forEach((x, i) => setLyric(low, id(low, 12 + i), i < 2 ? 0 : 1, { text: x, syl: 'single' }))
    expect(flat(low)).toMatch(/ v w x y z$/)
    // verses on lines of their own, without any repeat
    const v = tune(2)
    v.measures[1].section = 'Chorus'
    for (const [i, x] of ['a b c d x y z u', 'e f g h', 'i j k l'].entries()) x.split(' ').forEach((w, k) => setLyric(v, id(v, k), i, { text: w, syl: 'single' }))
    expect(flat(v)).toBe('a b c d x y z u e f g h x y z u i j k l x y z u')
    setVerses(v, l, 1)
    expect([row(v), lines(v), v.after]).toEqual(['a b c d x y z u', 1, '2. e f g h\n\n3. i j k l'])
  })
  it('keeps its lines when notes are taken away or put in', () => {
    const s = put(tune(3), 'a b c d e f\ng h\n\n[Chorus]\ni j k l', true)
    const v = s.parts[0].measures[0].staves[0][0]
    v[1].notes = []
    delete v[1].lyrics
    expect(text(s)).toBe('a c d e f\ng h\n\n[Chorus]\ni j k l')
  })
  it('comes under the notes once there are some', () => {
    const s = { ...tune(), after: 'wonderful two\n\n2. three' }
    expect(text(s)).toBe('')
    wordsUnder(s, l, way)
    expect([text(s), s.after]).toEqual(['won-der-ful two\n\n2. three', undefined])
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
    }
  })
  it('is found again for a song whose words stand too late', () => {
    const s = song('Verse')
    'won- der- ful day and more'.split(' ').forEach((x, i) => setLyric(s, id(s, 24 + i), 0, { text: x.replace('-', ''), syl: (['begin', 'middle', 'end'] as const)[i] ?? 'single' }))
    expect(start(s)).toBe(24)
    refit(s, l, way)
    expect([start(s), text(s).replace(/ _/g, '')]).toEqual([0, '[Chorus]\nwon-der-ful day and more'])
  })
  it('keeps a heading that waits for its words', () => {
    const s = put(song('Verse'), '[Chorus]\n')
    expect(text(s)).toBe('[Chorus]\n')
    expect(text(put(s, '[Chorus]\na b'))).toBe('[Chorus]\na b')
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
    rollOut(s, l, 1)
      .map((p, k) => `${heads && s.measures[p.start].section ? `[${s.measures[p.start].section}]\n` : ''}${p.notes.map((_, i) => SOUNDS[(i + k * 7) % 30] + (k % 2 ? 'n' : '')).join(' ')}`)
      .join('\n\n')
  const rows = (s: Score) => [0, 1, 2, 3].map((v) => row(s, v))
  it.each(Object.entries(forms))('go through %s in the order they are played', (_, s) => {
    for (const heads of [false, true]) {
      const t = words(s, heads)
      const d = put(s, t, true)
      expect(text(d)).toBe(t)
      expect(rows(typed(s, t))).toEqual(rows(d))
      // each note has the word that is sung with it
      expect(read(d, l).cells.map((x) => x?.text ?? '_').join(' ')).toBe(flat(d))
      expect(text(fromMusicXml(toMusicXml(d)))).toBe(t)
    }
  })
  it('keep their words when a repeat, a section or endings are put in', () => {
    const LINES = 'a b c d e f\ng h i j k l\nm n o p q r s t'
    const s = put(song(5, {}), LINES, true)
    s.measures[2].section = 'Chorus'
    expect(text(s)).toBe(LINES)
    Object.assign(s.measures[2], { volta: [1], repeatEnd: 2 })
    Object.assign(s.measures[3], { volta: [2] })
    expect(flat(s)).toBe('a b c d e f g h i j k l a b c d e f g h m n o p q r s t')
    putAt(s, l, id(s, 12), 1, [{ text: 'mm', syl: 'single' }], false)
    expect([wordAt(s, l, id(s, 12), 1)?.text, row(s, 1, 0, 3)]).toEqual(['mm', '_ _ _ _ _ _ _ _ _ _ _ _ mm n o p'])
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
    const [V, W, X, Y] = ['ba be bi bo bu da de,\ndi do du fa fe fi fo.', 'la le li lo lu ma me mi.', 'sa se si so su ta te,\nti to tu wa we wi wo.', 'ga ge gi']
    const parts = [V, V, W, X, X, Y]
    it('begins each part with its upbeat, also without empty lines', () => {
      const s = put(upbeats(), parts.join('\n'), true)
      expect(text(s)).toBe(parts.join('\n'))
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
  const LINES = Array.from({ length: 20 }, (_, v) => v)
  const WORDS = 'a the love me you river wonderful morning sing, never oh! heart believe again sweet home tomorrow night day light.'.split(' ')
  const said = (t: string) => t.replace(/^\[.*\]$/gm, '').toLowerCase().replace(/_/g, '').replace(/-[\s-]*/g, '').match(/\p{L}+/gu) ?? []
  /** The words that are missing */
  const gone = (want: string[], now: string[]) => {
    const left = [...now]
    return want.filter((x) => (left.includes(x) ? void left.splice(left.indexOf(x), 1) : true))
  }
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
        const { after = '' } = s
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
          shiftWords(s, l, id(s, random(singable(s, l).length)), random(Math.max(1, lines(s))), how === 5 ? 1 : -1)
        }
        log.push(want)
        // no word is gone, and what is read from the notes gives the same notes
        // where words are moved, repeats with the same words follow
        const all = said(`${want}\n${after}`)
        expect(gone(how < 5 ? all : [...new Set(all)], said(`${text(s)}\n${s.after}`)), log.join('\n---\n')).toEqual([])
        const again = put(s, text(s))
        expect(LINES.map((v) => row(again, v)), log.join('\n---\n')).toEqual(LINES.map((v) => row(s, v)))
        expect(text(again)).toBe(text(s))
      }
    }
  })
})
