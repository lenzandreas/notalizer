import { describe, expect, it } from 'vitest'
import { clearVerse, countWords, fitWords, hyphenated, languageOf, placeWords, readWords, singable, sung } from '../src/model/lyrics'
import { shiftWords } from '../src/model/verses'
import { validate } from '../src/model/score'
import { syllables, type Lang } from '../src/model/syllables'
import { tinyScore } from '../src/model/tiny'
import type { Score } from '../src/model/types'

const loc = { part: 0, staff: 0, voice: 0 }
const under = (s: Score, verse = 0) => singable(s, loc).map(({ ev }) => ev.lyrics?.[verse]?.text ?? '_').join(' ')
const paste = (s: Score, text: string, lang: Lang, from?: string) => {
  const notes = singable(s, loc, from)
  const words = readWords(text).stanzas.flatMap((x) => sung(x, lang))
  return placeWords(s, notes, words, fitWords(notes, words, lang), 0)
}

describe('syllables', () => {
  const cases: [Lang, string][] = [
    ['en', 'a-maz-ing grace some-thing love-ly na-tion go-ing did-n’t loved want-ed lit-tle o’er heav-en there-fore'],
    ['de', 'hei-li-ge schlä-fer him-mel nacht freu-de ge-gan-gen blu-men'],
    ['fr', 'frè-re jac-ques pri-è-re l’heu-re'],
    ['es', 'co-ra-zón dí-a gui-ta-rra quie-ro'],
    ['it', 'a-mo-re cuo-re bel-la'],
    ['la', 'al-le-lu-ia do-mi-nus quo-ni-am'],
  ]
  it.each(cases)('splits %s', (lang, list) => {
    for (const w of list.split(' ')) {
      const got = syllables(w.replaceAll('-', ''), lang)
      expect(got.join('')).toBe(w.replaceAll('-', ''))
      expect(got.length, `${w}: ${got.join('-')}`).toBe(w.split('-').length)
    }
  })
  it('leaves other scripts and odd input whole', () => {
    for (const w of ['', 'a', '…', '愛', '12', '🎵', "'", 'zzz']) expect(syllables(w, 'en').join('')).toBe(w)
  })
})
describe('pasted text', () => {
  it('keeps only what is sung', () => {
    const r = readWords('[Verse 1]\r\nC      G7/B\r\nAmazing [Am]grace (x2)\r\n\r\nChorus:\r\nA man of the sea\r\n\r\n| Am | F | C |\r\n')
    expect(r.stanzas).toEqual([['Amazing grace'], ['A man of the sea']])
  })
  it('finds numbered verses', () => {
    const r = readWords('1. Stille Nacht\nheilige Nacht\n2. Hirten erst')
    expect(r).toEqual({ stanzas: [['Stille Nacht', 'heilige Nacht'], ['Hirten erst']], numbered: true })
  })
  it('reads other ways to write syllables', () => {
    const show = (t: string) => sung([t]).map((x) => x.text + ':' + x.syl).join(' ')
    expect(show('A- ma- zing grace')).toBe('A:begin ma:middle zing:end grace:single')
    expect(show('A-ma-_ zing')).toBe('A:begin ma:middle zing:end')
    expect(sung(['love — my « dear »']).map((x) => x.text)).toEqual(['love —', 'my', '«dear»'])
    expect(hyphenated([['A-ma-_ zing grace_ is']], 'en')).toBe('A-ma-_ zing grace_ is')
  })
  it('knows the language', () => {
    expect(languageOf('Stille Nacht, heilige Nacht, alles schläft')).toBe('de')
    expect(languageOf('Amazing grace, how sweet the sound')).toBe('en')
    expect(languageOf('Une belle histoire dans la nuit')).toBe('fr')
  })
  it('shows hyphens that read back the same', () => {
    const text = hyphenated([['Amazing grace! How sweet the sound']], 'en')
    expect(text).toBe('A-ma-zing grace! How sweet the sound')
    expect(sung([text]).map((x) => x.syl)).toEqual(sung(['Amazing grace! How sweet the sound'], 'en').map((x) => x.syl))
  })
})
describe('placing', () => {
  // the second phrase begins after a rest; the first has one note too many
  const tune = () => tinyScore({ title: '', voices: ['C4:4 D4:4 E4:4 F4:4 | G4:2. r:4 | E4:4 D4:4 C4:2'] })
  it('lets lines begin after rests', () => {
    const s = tune()
    expect(paste(s, 'Row, row your boat\nDown the stream', 'en')).toBe(0)
    const words = under(s).split(' ')
    expect(words.slice(5)).toEqual(['Down', 'the', 'stream'])
    expect(words.filter((w) => w === '_')).toHaveLength(1)
    expect(validate(s)).toEqual([])
  })
  it('counts notes when asked to and holds at underscores', () => {
    const s = tune()
    const notes = singable(s, loc)
    const words = sung(['A-_ men _ so be it'])
    placeWords(s, notes, words, countWords(notes, words), 0)
    expect(under(s)).toBe('A _ men _ so be it _')
  })
  it('reports what has no room', () => {
    const s = tune()
    expect(paste(s, 'one two three four five six seven eight nine ten', 'en')).toBeGreaterThan(0)
    expect(under(s)).not.toContain('_')
  })
  it('moves words without disturbing the next phrase', () => {
    const s = tune()
    const notes = singable(s, loc)
    const words = sung(['a b c d _ e f g'])
    placeWords(s, notes, words, countWords(notes, words), 0)
    expect(shiftWords(s, loc, notes[1].ev.id, 0, 1)).toEqual({})
    expect(under(s)).toBe('a _ b c d e f g')
    expect(shiftWords(s, loc, notes[1].ev.id, 0, 1)).toBeUndefined()
    expect(shiftWords(s, loc, notes[2].ev.id, 0, -1)).toEqual({})
    expect(under(s)).toBe('a b c d _ e f g')
    clearVerse(s, loc, 0)
    expect(under(s)).toBe('_ _ _ _ _ _ _ _')
  })
})
