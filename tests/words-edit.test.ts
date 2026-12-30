/** Every word under the notes can be changed there, and the text of the song changes with it. */
import { expect, it } from 'vitest'
import { openText, putAt, wordAt, writeText } from '../src/model/song-text'
import { iterVoice } from '../src/model/score'
import { tinyScore } from '../src/model/tiny'
import type { Loc, Score } from '../src/model/types'
import { otherLine, sungLine } from '../src/model/verses'

const l: Loc = { part: 0, staff: 0, voice: 0 }
const paste = (s: Score, text: string) => writeText(s, l, text, { other: 'en', pasted: true })
/** The words of the text, without headings and signs */
const words = (s: Score) => openText(s, l).text.replace(/\[.*\]/g, '').split(/\s+/).filter((w) => w && !/^_+$/.test(w)).concat(s.after?.split(/\s+/) ?? [])
/** Changes each word that is printed, and writes one where there is none: it has to be the one that is seen, and in the text. */
function changeAll(s: Score): string[] {
  const bad: string[] = []
  const before = new Set(words(s))
  for (const { ev, pos } of iterVoice(s, l)) {
    if (!ev.notes.length) continue
    const under = ev.lyrics ?? []
    for (let v = 0; v < Math.max(1, under.length); v++) {
      const word = under[v]?.text
      if (v && !word) continue
      const line = sungLine(s, l, ev.id, v)
      const where = `bar ${pos.m + 1}, line ${v + 1}, “${word ?? ''}”`
      const here = wordAt(s, l, ev.id, line)?.text
      if (word && here !== word) bad.push(`${where} opens another word`)
      const d = structuredClone(s)
      const done = putAt(d, l, ev.id, line, [{ text: 'NEW', syl: 'single' }], false)
      if (!done || !words(d).includes('NEW')) bad.push(`${where} does not change`)
      const now = [...iterVoice(d, l)].find((x) => x.ev.id === ev.id)!.ev.lyrics
      if (!now?.some((x) => x?.text === 'NEW')) bad.push(`${where} is not printed`)
      // all others are still there
      const after = new Set(words(d))
      if ([...before].some((w) => w !== here && !after.has(w))) bad.push(`${where} takes others away`)
    }
  }
  return bad
}
const four = 'C4:4 D4:4 E4:4 F4:4'

it('changes words in a song whose upbeat leads into two repeated parts', () => {
  const s = tinyScore({ title: 'T', pickup: 10080, voices: [`G3:4 | ${four} | G4:2. G3:4 | G4:2. G3:4 | ${four} | C4:2. G3:4 | C4:1`] })
  Object.assign(s.measures[1], { repeatStart: true })
  Object.assign(s.measures[2], { volta: [1], repeatEnd: 2 })
  Object.assign(s.measures[3], { volta: [2] })
  Object.assign(s.measures[4], { repeatStart: true })
  Object.assign(s.measures[5], { volta: [1], repeatEnd: 2 })
  Object.assign(s.measures[6], { volta: [2] })
  paste(s, Array.from({ length: 24 }, (_, i) => `w${i}`).join(' '))
  expect(words(s)).toHaveLength(24)
  expect(changeAll(s)).toEqual([])
})
it('changes words after repeats were taken away, which keeps all of them', () => {
  const s = tinyScore({ title: 'T', voices: [`${four} | ${four}`] })
  s.measures[1].repeatEnd = 2
  paste(s, 'a b c d e f g h\ni j k l m n o p')
  delete s.measures[1].repeatEnd
  // without its repeat, the second line is a second verse
  expect(words(s).sort().join('')).toBe('abcdefghijklmnop')
  expect(changeAll(s)).toEqual([])
  s.measures[1].repeatEnd = 2
  expect(words(s).sort().join('')).toBe('abcdefghijklmnop')
})
it('writes on a tied note, and all others keep their words', () => {
  const s = tinyScore({ title: 'T', voices: [`C4:2 D4:2~ | D4:4 E4:4 F4:2`] })
  paste(s, 'a b c d')
  expect(changeAll(s)).toEqual([])
  const tied = s.parts[0].measures[1].staves[0][0]
  putAt(s, l, tied[0].id, 0, [{ text: 'x', syl: 'single' }], false)
  expect(openText(s, l).text).toBe('a b x c d')
  expect(tied.map((e) => e.lyrics?.[0]?.text)).toEqual(['x', 'c', 'd'])
})
it('leaves the text alone when another voice gets words', () => {
  const s = tinyScore({ title: 'T', voices: [four], lyrics: ['a b c d'] })
  paste(s, '[Verse]\na b c d')
  s.parts.push(structuredClone(s.parts[0]))
  s.parts[1].id = 'second'
  const second = s.parts[1].measures[0].staves[0][0]
  for (const e of second) e.id += 'x'
  putAt(s, { ...l, part: 1 }, second[0].id, 0, [{ text: 'new', syl: 'single' }], false)
  expect([openText(s, l).text, second[0].lyrics?.[0]?.text]).toEqual(['[Verse]\na b c d', 'new'])
})
it('steps through the lines with which a note is sung', () => {
  const s = tinyScore({ title: 'T', voices: [`${four} | G4:1 | A4:1`] })
  Object.assign(s.measures[1], { volta: [1, 3], repeatEnd: 4 })
  Object.assign(s.measures[2], { volta: [2, 4] })
  const last = s.parts[0].measures[2].staves[0][0][0].id
  const next = otherLine(s, l, last, 1, 1)
  expect(next).toBeGreaterThan(1)
  expect(otherLine(s, l, last, next, -1)).toBe(1)
})

/** The same songs each time */
let seed = 7
const any = (n: number) => Math.floor(((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * n)
const BARS = [four, 'C4:2 G4:4 A4:4', 'r:4 C4:4 D4:4 E4:4', 'C4:2. G4:8 G4:8', 'C4:4 D4:4 r:4 G4:4', 'C4:1', 'C4:2 D4:2~ | D4:4 E4:4 F4:2']
function repeats(s: Score) {
  const M = s.measures
  for (let k = 1 + any(3); k; k--) {
    const m = any(M.length - 3)
    const forms: Partial<Score['measures'][number]>[][] = [
      [{ section: 'Verse' }],
      [{ section: 'Chorus' }],
      [{ repeatStart: true }, { repeatEnd: 2 }],
      [{ repeatStart: true }, { volta: [1], repeatEnd: 2 }, { volta: [2] }],
      [{ jump: 'segno' }, { jump: 'toCoda' }, { jump: 'dsCoda' }, { jump: 'coda' }],
    ]
    const what = any(forms.length + 1)
    if (forms[what]) forms[what].forEach((x, i) => Object.assign(M[m + i], x))
    else {
      M[m].jump = 'fine'
      M[M.length - 1].jump = 'dcFine'
    }
  }
}
it('changes every word in songs of any form', () => {
  for (let n = 0; n < 75; n++) {
    const upbeat = !any(3)
    const bars = Array.from({ length: 6 + any(5) }, () => BARS[any(BARS.length)])
    const s = tinyScore({ title: 'T', ...(upbeat && { pickup: 10080 }), voices: [[...(upbeat ? ['G3:4'] : []), ...bars].join(' | ')] })
    repeats(s)
    if (n % 3 === 2) {
      // from another program, with words on some lines
      for (const { ev } of iterVoice(s, l)) {
        if (!ev.notes.length || !any(5)) continue
        ev.lyrics = Array.from({ length: 1 + any(2) }, (_, v) => (any(6) ? { text: `x${v}${ev.id.slice(-3)}`, syl: 'single' as const } : null))
      }
    } else paste(s, Array.from({ length: 5 + any(60) }, (_, i) => `w${i}${i % 8 === 7 ? '\n' : ''}`).join(' '))
    if (n % 3 === 1) {
      const before = new Set(words(s))
      repeats(s)
      const now = new Set(words(s))
      expect([...before].filter((w) => !now.has(w)), `song ${n}`).toEqual([])
    }
    expect(changeAll(s), `song ${n}`).toEqual([])
  }
}, 30000)
