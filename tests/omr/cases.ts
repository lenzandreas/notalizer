/** Scores whose printed form is read back, to measure the recognition of PDFs. */
import { insertMeasures, makeTuplet, movePitch, putChord, setKey, toggleSpan, writeAt } from '../../src/model/edit'
import { parseChord } from '../../src/model/chords'
import { amazingGrace } from '../../src/model/demos'
import { instrument, measureLen, newScore, note } from '../../src/model/score'
import { spellMidi } from '../../src/model/pitch'
import { tinyScore } from '../../src/model/tiny'
import type { Base, Score } from '../../src/model/types'
import { PPQ } from '../../src/model/types'
import { SONGS } from '../audio/songs'
import { richScore } from '../helpers'

function rng(seed: number) {
  return () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff)
}
/** Random but plausible notation: dots, sixteenths, triplets, rests, accidentals, chords, ties, lyrics. */
export function randomScore(seed: number, o: { fifths: number; meter: [number, number]; instruments: string[]; chordy?: boolean; bars?: number }): Score {
  const r = rng(seed)
  const s = newScore({ title: `Study No. ${seed}`, composer: 'A. Nonym', measures: o.bars ?? 16, meter: { beats: o.meter[0], unit: o.meter[1] }, fifths: o.fifths, tempo: 90, instruments: o.instruments.map(instrument) })
  s.parts.forEach((p, part) =>
    p.clefs.forEach((clef, staff) => {
      let pitch = clef === 'F' ? 48 : 69
      for (let m = 0; m < s.measures.length; m++) {
        const len = measureLen(s, m)
        let tick = 0
        while (tick < len) {
          const left = len - tick
          const pool: [Base, number][] = [[4, 0], [4, 0], [8, 0], [8, 0], [8, 0], [2, 0], [4, 1], [16, 0]]
          let [base, dots] = pool[Math.floor(r() * pool.length)]
          const on = tick % PPQ
          if (on) [base, dots] = on % (PPQ / 2) ? [16, 0] : [8, 0]
          const t = ((PPQ * 4) / base) * (dots ? 1.5 : 1)
          if (t > left) [base, dots] = left >= PPQ ? [4, 0] : left >= PPQ / 2 ? [8, 0] : [16, 0]
          if (dots && left < PPQ * 2) dots = 0
          const isRest = r() < 0.12
          pitch += Math.round((r() - 0.5) * 9)
          pitch = clef === 'F' ? Math.max(38, Math.min(59, pitch)) : Math.max(59, Math.min(81, pitch))
          const scale = [0, 2, 4, 5, 7, 9, 11].map((x) => (x + o.fifths * 7 + 700) % 12)
          if (r() > 0.1) while (!scale.includes(pitch % 12)) pitch++
          const ps = [pitch, ...(o.chordy && r() < 0.3 ? [pitch + 4] : []), ...(o.chordy && r() < 0.15 ? [pitch + 7] : [])]
          const w = writeAt(s, { part, staff, voice: 0 }, m, tick, { base, dots }, { notes: isRest ? [] : ps.map((x) => note(spellMidi(x - p.transpose.chrom, o.fifths))) })
          if (base === 4 && !dots && !isRest && r() < 0.15) {
            const id = makeTuplet(s, w.id, 3)
            const v = s.parts[part].measures[m].staves[staff][0]
            const i = v.findIndex((e) => e.id === id)
            for (let k = 1; k < 3; k++) if (v[i + k] && !v[i + k].notes.length) v[i + k].notes = [note(spellMidi(pitch + k * 2 - p.transpose.chrom, o.fifths))]
          }
          tick = w.m > m ? len : w.tick
        }
        if (part === 0 && staff === 0) for (const t of r() < 0.4 ? [0, PPQ * 2] : [0]) if (t < len) putChord(s, 0, m, t, parseChord(['C', 'G7', 'Am', 'F', 'Dm7', 'Bb', 'E7', 'F#m7b5', 'D/F#', 'Ebmaj7', 'Csus4'][Math.floor(r() * 11)])!)
      }
      // some ties
      const all = p.measures.flatMap((m) => m.staves[staff][0])
      all.forEach((e, i) => {
        const n = all[i + 1]
        if (n?.notes.length && e.notes.length && !e.tuplet && !n.tuplet && r() < 0.06) {
          n.notes = e.notes.map((x) => note(x))
          e.notes.forEach((x) => (x.tie = true))
        }
      })
      if (part === 0 && staff === 0) {
        const words = 'la ro-se est sans pour-quoi el-le fleu-rit par-ce qu\'el-le fleu-rit'.split(' ')
        let k = 0
        let pend: string[] = []
        for (const e of all) {
          if (!e.notes.length || all[all.indexOf(e) - 1]?.notes.some((n) => n.tie)) continue
          const begun = pend.length
          if (!begun) pend = words[k++ % words.length].split('-')
          const text = pend.shift()!
          e.lyrics = [{ text, syl: begun ? (pend.length ? 'middle' : 'end') : pend.length ? 'begin' : 'single' }]
        }
      }
    }),
  )
  return s
}
function form(): Score {
  const s = amazingGrace()
  insertMeasures(s, s.measures.length, 2)
  Object.assign(s.measures[1], { repeatStart: true, section: 'Verse' })
  s.measures[7].volta = [1]
  s.measures[8].volta = [1]
  s.measures[8].repeatEnd = 2
  s.measures[9].volta = [2]
  s.measures[10].barline = 'double'
  setKey(s, 11, { fifths: -3 })
  movePitch(s, [s.parts[0].measures[3].staves[0][0][0].id], undefined, 1, 'semi')
  toggleSpan(s, s.parts[0].measures[2].staves[0][0].map((e) => e.id), 'slur')
  s.parts[0].measures[4].staves[0][0][0].artics = ['fermata']
  s.parts[0].measures[5].staves[0][0][0].artics = ['stacc']
  s.parts[0].measures[5].staves[0][0][0].dyn = 'mf'
  return s
}
function twoVerses(): Score {
  return tinyScore({
    title: 'Two Verses', composer: 'Trad.', fifths: 2, meter: { beats: 4, unit: 4 }, tempo: 100, instruments: ['Voice'],
    voices: ['[D] D4:4 F#4:4 A4:4 A4:4 | [G] B4:4 A4:2. | [Em7] G4:4. F#4:8 E4:4 G4:4 | [A7] A4:1 | [D] D4:4 F#4:4 A4:4 D5:4 | [Bm] C#5:4 B4:2. | [Em] G4:4 E4:4 [A7] C#4:4 E4:4 | [D] D4:1'],
    lyrics: ['Down in the val-ley, the val-ley so low, _ hang your head o-ver, hear the wind blow, my love, hear it', 'Ros-es love sun-shine, and vio-lets love dew, An-gels in heav-en know I love you, dear one, I do'],
  })
}
function choir(): Score {
  const s = twoVerses()
  s.title = 'Two Voices'
  s.parts[0].measures.forEach((_, m) => {
    const l = { part: 0, staff: 0, voice: 1 }
    writeAt(s, l, m, 0, { base: 2, dots: 0 }, { notes: [note({ step: 'D', alter: 0, octave: 4 })] })
    writeAt(s, l, m, PPQ * 2, { base: 2, dots: 0 }, { notes: [note({ step: 'C', alter: 1, octave: 4 })] })
  })
  return s
}
export const CASES: Record<string, () => Score> = {
  grace: amazingGrace,
  form,
  verses: twoVerses,
  choir,
  joy: () => tinyFrom('joy-solo'),
  pop: () => tinyFrom('pop-solo'),
  rand1: () => randomScore(11, { fifths: 1, meter: [4, 4], instruments: ['Voice'] }),
  rand2: () => randomScore(12, { fifths: -3, meter: [3, 4], instruments: ['Flute'], bars: 24 }),
  piano: () => randomScore(13, { fifths: 2, meter: [4, 4], instruments: ['Piano'], chordy: true }),
  trio: () => randomScore(14, { fifths: -1, meter: [4, 4], instruments: ['Voice', 'Alto Sax', 'Cello'] }),
  guitar: () => randomScore(15, { fifths: 4, meter: [6, 8], instruments: ['Acoustic Guitar'], chordy: true }),
  long: () => randomScore(16, { fifths: 0, meter: [2, 4], instruments: ['Violin'], bars: 90 }),
  rich: richScore,
}
function tinyFrom(name: string): Score {
  const k = Object.keys(SONGS).find((q) => q === name) ?? Object.keys(SONGS).find((q) => q.startsWith(name.split('-')[0]))!
  return SONGS[k]()
}
