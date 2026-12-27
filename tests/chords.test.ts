import { expect, it } from 'vitest'
import { capoChord, chordLabel, chordPcs, nameNotes, parseChord, QUALITIES, TUNINGS, voicings } from '../src/model/chords'
import { pcOf } from '../src/model/pitch'

it('parses common spellings', () => {
  const t: [string, string][] = [['Am7', 'Am7'], ['F#m7b5/E', 'F♯m7♭5/E'], ['Bbmaj7', 'B♭maj7'], ['C', 'C'], ['Csus', 'Csus4'], ['G/B', 'G/B'], ['Hm', 'Bm'], ['E7#9', 'E7♯9'], ['C6/9', 'C6/9'], ['Dm(maj7)', 'Dm(maj7)'], ['A°7', 'Adim7'], ['C+', 'Caug']]
  for (const [a, b] of t) expect(chordLabel(parseChord(a)!)).toBe(b)
  for (const bad of ['Hello', 'x', '', 'Am7z', 'Da']) expect(parseChord(bad)).toBeUndefined()
})
it('applies a capo', () => {
  expect(chordLabel(capoChord(parseChord('A')!, 2))).toBe('G')
  expect(chordLabel(capoChord(parseChord('Bbm7')!, 1))).toBe('Am7')
})
it('finds a correct, playable voicing for every root and quality', () => {
  for (const tuning of ['guitar', 'ukulele'] as const)
    for (const r of ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'])
      for (const q of QUALITIES) {
        if (tuning === 'ukulele' && q.tones.length > 5) continue
        const c = parseChord(r + q.kind)!
        const vs = voicings(c, TUNINGS[tuning])
        expect(vs.length, `${tuning} ${r}${q.kind}`).toBeGreaterThan(0)
        for (const v of vs) {
          const pcs = v.frets.flatMap((f, i) => (f < 0 ? [] : [(TUNINGS[tuning][i] + f) % 12]))
          for (const p of pcs) expect(chordPcs(c), `${r}${q.kind} ${v.frets}`).toContain(p)
          if (tuning === 'guitar') expect(pcs[0]).toBe(pcOf(c.root))
          const pressed = v.frets.filter((f) => f > 0)
          expect(Math.max(...pressed) - Math.min(...pressed)).toBeLessThan(4)
        }
      }
})
it('generates the usual barre shapes', () => {
  const f = (n: string) => voicings(parseChord(n)!)[0].frets.map((x) => (x < 0 ? 'x' : x)).join('')
  expect(['Bm', 'Bb', 'F#m', 'Cm', 'Gm', 'B', 'F#'].map(f)).toEqual(['x24432', 'x13331', '244222', 'x35543', '355333', 'x24442', '244322'])
})
it('finds shapes for other tunings', () => {
  const f = (open: number[], ...n: string[]) => n.map((x) => voicings(parseChord(x)!, open)[0].frets.map((k) => (k < 0 ? 'x' : k)).join('')).join(' ')
  expect(f([38, 45, 50, 55, 59, 64], 'D', 'E', 'Am', 'C')).toBe('000232 222100 x02210 x32010')
  // all strings a half step down: E♭ is played like E
  expect(f([39, 44, 49, 54, 58, 63], 'Eb', 'Ab', 'E')).toBe('022100 x02220 133211')
  expect(f([35, 40, 45, 50, 55, 59, 64], 'G', 'Bm')).toBe('x320003 xx24432')
  expect(f([38, 43, 50, 55, 59, 62], 'G', 'A')).toBe('x00000 x22222')
})
it('names notes', () => {
  expect(chordLabel(nameNotes([57, 60, 64, 67])!)).toBe('Am7')
  expect(chordLabel(nameNotes([59, 62, 67])!)).toBe('G/B')
})
