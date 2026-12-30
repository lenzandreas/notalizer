import { describe, expect, it } from 'vitest'
import { cleanWords, fitWords, isDecoration, singable, toSyllables, wordsAt } from '../src/model/lyrics'
import { shiftWords } from '../src/model/song-text'
import { validate } from '../src/model/score'
import { languageOf, syllables, type Lang } from '../src/model/syllables'
import { tinyScore } from '../src/model/tiny'
import type { Score } from '../src/model/types'
import { setLyric, sung, WHOLE } from './helpers'

const loc = { part: 0, staff: 0, voice: 0 }
const under = (s: Score, verse = 0) => singable(s, loc).map(({ ev }) => ev.lyrics?.[verse]?.text ?? '_').join(' ')
/** Puts words under the notes and returns how many have no room */
const paste = (s: Score, text: string, lang: Lang) => {
  const notes = singable(s, loc)
  const words = sung(text.split('\n'), lang)
  const at = fitWords(notes, words, WHOLE, lang)
  const by = wordsAt(words, at)
  notes.forEach((n, i) => setLyric(s, n.ev.id, 0, by.get(i) ?? null))
  return at.filter((i) => i < 0).length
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
  it('parts English words where they are sung', () => {
    expect('twinkle little candle bottle middle puzzle ankles apple pickle table'.split(' ').map((w) => syllables(w, 'en').join('-'))).toEqual(['twin-kle', 'lit-tle', 'can-dle', 'bot-tle', 'mid-dle', 'puz-zle', 'an-kles', 'ap-ple', 'pick-le', 'ta-ble'])
  })
  it('leaves other scripts and odd input whole', () => {
    for (const w of ['', 'a', '…', '愛', '12', '🎵', "'", 'zzz']) expect(syllables(w, 'en').join('')).toBe(w)
  })
})
describe('pasted text', () => {
  it('keeps only what is sung', () => {
    const text = cleanWords('[Verse 1]\r\nC      G7/B\r\nAmazing [Am]grace (x2)\r\n\r\nChorus:\r\nA man of the sea\r\n\r\n| Am | F | C |\r\n')
    expect(text).toBe('[Verse 1]\nAmazing grace\n\nChorus:\nA man of the sea\n\n')
    // the name of a part is no chord
    expect(cleanWords('[A]\nla [A]la')).toBe('[A]\nla la')
    expect(text.split('\n').filter((x) => !isDecoration(x))).toEqual(['Amazing grace', 'A man of the sea'])
  })
  it('reads other ways to write syllables', () => {
    const show = (t: string) => sung([t]).map((x) => x.text + ':' + x.syl).join(' ')
    expect(show('A- ma- zing grace')).toBe('A:begin ma:middle zing:end grace:single')
    expect(show('A-ma-_ zing')).toBe('A:begin ma:middle zing:end')
    expect(sung(['love — my « dear »']).map((x) => x.text)).toEqual(['love —', 'my', '«dear»'])
  })
  it('knows the language', () => {
    expect(languageOf('Stille Nacht, heilige Nacht, alles schläft')).toBe('de')
    expect(languageOf('Amazing grace, how sweet the sound')).toBe('en')
    expect(languageOf('Une belle histoire dans la nuit')).toBe('fr')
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
  it('has one note for each syllable and sign', () => {
    const s = tune()
    const notes = singable(s, loc)
    toSyllables('A-_ men _ so be it').forEach((x, i) => setLyric(s, notes[i].ev.id, 0, x))
    expect(under(s)).toBe('A _ men _ so be it _')
  })
  it('reports what has no room', () => {
    const s = tune()
    expect(paste(s, 'one two three four five six seven eight nine ten', 'en')).toBeGreaterThan(0)
    expect(under(s)).not.toContain('_')
  })
  it('lets two vowels share a note where a language does so', () => {
    const s = tinyScore({ title: '', voices: ['C4:4 D4:4 E4:4 F4:4'] })
    expect([paste(s, 'bella amore', 'it'), under(s)]).toEqual([0, 'bel la a mo re'])
  })
  it('moves all later words along', () => {
    const s = tune()
    const notes = singable(s, loc)
    toSyllables('a b c d _ e f g').forEach((x, i) => setLyric(s, notes[i].ev.id, 0, x))
    expect(shiftWords(s, loc, notes[1].ev.id, 0, 1)).toBe(true)
    expect(under(s)).toBe('a _ b c d _ e f')
    expect(shiftWords(s, loc, notes[1].ev.id, 0, 1)).toBe(false)
    expect(shiftWords(s, loc, notes[2].ev.id, 0, -1)).toBe(true)
    expect([under(s), s.after]).toEqual(['a b c d _ e f _', 'g'])
  })
})
