import * as alphaTab from '@coderline/alphatab/core'
import { expect, test } from 'vitest'
import { fromGuitarPro } from '../src/io/guitarpro'
import { chordLabel } from '../src/model/chords'
import { midiOf } from '../src/model/pitch'
import { validate } from '../src/model/score'
import { tabOf } from '../src/model/tab'

const TEX = `\\title "Test Tune" \\artist "Nobody" \\tempo 96
.
\\track "Steel Guitar" "S.Gt." \\staff {score tabs} \\tuning E4 B3 G3 D3 A2 E2 \\instrument 25
\\chord ("Am" 0 1 2 2 0 x) \\chord ("G7" 1 0 0 0 2 3)
\\lyrics "Down in the val-ley low"
\\ts 4 4 \\ks G \\section "Verse" \\ro
(0.5 2.4 2.3 1.2).4{ch "Am"} 3.1.8 1.1.8 0.1{st}.4 r.4 |
3.1.8{tu 3 ch "G7"} 1.1.8{tu 3} 0.1.8{tu 3} 1.2.2 -.2.4 |
\\rc 2 3.6.2{d} r.4
\\track "Bass" "Bs." \\staff {score tabs} \\tuning G2 D2 A1 E1 \\instrument 33
0.3.1 | 3.4.1 | 3.4.1
`
function file(tex = TEX): Uint8Array {
  const settings = new alphaTab.Settings()
  settings.core.logLevel = alphaTab.LogLevel.None
  const imp = new alphaTab.importer.AlphaTexImporter()
  imp.initFromString(tex, settings)
  return new alphaTab.exporter.Gp7Exporter().export(imp.readScore(), settings)
}

test('a Guitar Pro file keeps notes, chords, structure and instruments', () => {
  const s = fromGuitarPro(file())
  expect(validate(s)).toEqual([])
  expect([s.title, s.composer, s.measures.length]).toEqual(['Test Tune', 'Nobody', 3])
  expect(s.measures[0]).toMatchObject({ key: { fifths: 1 }, meter: { beats: 4, unit: 4 }, tempo: 96, section: 'Verse', repeatStart: true })
  expect(s.measures[2].repeatEnd).toBe(2)
  expect(s.parts.map((p) => [p.name, p.program, p.clefs])).toEqual([['Steel Guitar', 25, ['G8vb']], ['Bass', 33, ['F']]])
  const sounding = (p: number, m: number) => s.parts[p].measures[m].staves[0][0].map((e) => e.notes.map((n) => midiOf(n) + s.parts[p].transpose.chrom))
  expect(sounding(0, 0)[0].sort()).toEqual([45, 52, 57, 60])
  expect(sounding(0, 1)).toEqual([[67], [65], [64], [60], [60]])
  expect(sounding(1, 0)).toEqual([[33]])
  // the tablature with its fingering
  expect(s.parts.map((p) => p.tab)).toEqual(['guitar', 'bass'])
  const frets = (p: number, m: number) => s.parts[p].measures[m].staves[0][0].map((e) => e.notes.map((n) => tabOf(s, p)!.frets.get(n.id)!).map((f) => `${f.fret}.${f.string}`).join('+'))
  expect(frets(0, 0)[0].split('+').sort()).toEqual(['0.5', '1.2', '2.3', '2.4'])
  expect(frets(0, 1).slice(0, 3)).toEqual(['3.1', '1.1', '0.1'])
  expect(frets(0, 2)[0]).toBe('3.6')
  expect(frets(1, 0)).toEqual(['0.3'])
  const ev = s.parts[0].measures[1].staves[0][0]
  expect(ev.slice(0, 3).every((e) => e.tuplet?.num === 3 && e.tuplet.id === ev[0].tuplet!.id)).toBe(true)
  expect(ev[3].notes[0].tie).toBe(true)
  expect(s.parts[0].measures.flatMap((m) => m.chords.map(chordLabel))).toEqual(['Am', 'G7'])
  expect(s.parts[0].measures[0].staves[0][0][0].lyrics?.[0]?.text).toBe('Down')
})

test('a Guitar Pro file keeps its tuning', () => {
  const s = fromGuitarPro(file(TEX.replace('A2 E2', 'A2 D2').replace('G2 D2 A1 E1', 'G2 D2 A1 E1 B0').replace('0.3.1 |', '1.5.1 |')))
  expect(s.parts.map((p) => p.tuning)).toEqual([[38, 45, 50, 55, 59, 64], [23, 28, 33, 38, 43]])
  const first = (p: number, m: number) => tabOf(s, p)!.frets.get(s.parts[p].measures[m].staves[0][0][0].notes[0].id)
  expect(first(0, 2)).toEqual({ string: 6, fret: 3 })
  expect(first(1, 0)).toEqual({ string: 5, fret: 1 })
})

test('a Guitar Pro file keeps hammer-ons, slides and bends', () => {
  const s = fromGuitarPro(file(`\\track "Guitar" \\staff {score tabs} \\tuning E4 B3 G3 D3 A2 E2 \\instrument 25
0.1{h}.4 3.1{h}.4 0.1.4 5.2{ss}.4 | 7.2{sl}.4 8.2.4 7.3{b (0 4)}.4 5.3{b (0 2)}.4 | 5.3{b (0 0)}.2 5.3{b (0 6)}.2`))
  expect(s.parts[0].measures.flatMap((m) => m.staves[0][0].map((e) => e.notes[0].play))).toEqual(['hammer', 'hammer', undefined, 'slide', 'slide', undefined, 2, 1, undefined, 3])
  expect(tabOf(s, 0)!.signs.map((x) => x.kind)).toEqual(['H', 'P', 'S', 'S', 2, 1, 3])
})

test('tempo counts dotted quarters in compound time', () => {
  const s = fromGuitarPro(file('\\tempo 120\n.\n\\ts 6 8 0.1.4{d} 0.1.4{d} | 0.1.4{d} 0.1.4{d} | \\ts 4 4 0.1.1'))
  expect(s.measures.map((m) => m.tempo)).toEqual([80, undefined, 120])
})
