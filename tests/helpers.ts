import { chordLabel } from '../src/model/chords'
import { clearEvents, makeTuplet, putChord, setAlter, toggleSpan, writeAt } from '../src/model/edit'
import { findEvent, instrument, newScore, note } from '../src/model/score'
import type { Ev, Score, Syllable } from '../src/model/types'
import { PPQ } from '../src/model/types'
import { amazingGrace } from '../src/model/demos'
import { parseChord } from '../src/model/chords'
import { breaths, toSyllables, type PartOf, type Sung } from '../src/model/lyrics'
import type { Lang } from '../src/model/syllables'

/** Id-free rendering of a score's content, for comparisons. */
export function dump(s: Score): string {
  const ev = (e: Ev) =>
    `${e.full ? 'R' : e.notes.map((n) => `${n.step}${n.alter || ''}${n.octave}${n.tie ? '~' : ''}`).join('+') || 'r'}${e.full ? '' : ':' + e.dur.base + '.'.repeat(e.dur.dots)}${e.tuplet ? `(${e.tuplet.num}:${e.tuplet.den})` : ''}` +
    `${e.lyrics ? JSON.stringify(e.lyrics.map((l) => l && `${l.before ?? ''}${l.text}/${l.syl}`)) : ''}${e.artics ? [...e.artics].sort() : ''}${e.dyn ?? ''}${e.text ? `"${e.text}"` : ''}${e.beam ?? ''}${e.graces ? 'g' + e.graces.map((g) => g.notes.map((n) => n.step + n.octave)).join() : ''}`
  const out = [s.title, s.subtitle, s.composer, s.lyricist, s.copyright, s.after ?? '', JSON.stringify(s.settings)]
  s.measures.forEach((m, i) => out.push(`m${i} ${JSON.stringify(Object.fromEntries(Object.entries(m).filter(([k, v]) => k !== 'id' && v !== undefined).sort()))}`))
  s.parts.forEach((p) => {
    out.push(`# ${p.name} ${p.program} ${p.volume} ${p.pan} ${JSON.stringify(p.transpose)} ${p.clefs} ${!!p.percussion}`)
    const order = new Map(p.measures.flatMap((pm, m) => pm.staves.flatMap((st, a) => st.flatMap((v, b) => v.map((e, i) => [e.id, `${m}.${a}.${b}.${i}`] as const)))))
    out.push(p.spans.map((x) => `${x.kind} ${order.get(x.start)}-${order.get(x.end)}`).sort().join(' '))
    p.measures.forEach((pm, m) => out.push(`${m}: ${pm.chords.map((c) => `${c.tick}[${chordLabel(c)}${c.voicing ? c.voicing.frets : ''}]`).join('')} ${pm.staves.map((st) => st.map((v) => v.map(ev).join(' ')).join(' / ')).join(' || ')}`))
  })
  return out.join('\n')
}

/** Exercises nearly every feature of the model. */
export function richScore(): Score {
  const s = amazingGrace()
  s.subtitle = 'Test & arrangement'
  s.copyright = 'Public domain'
  s.after = '2. ’Twas grace that taught\nmy heart to fear & <love>\n\n[Bridge]\noh'
  Object.assign(s.settings, { capo: 2, swing: 0.6, diagrams: 'inline', margin: 8, lyricsSize: 85, lineSpace: 50 })
  Object.assign(s.measures[3], { repeatStart: true, section: 'Verse' })
  Object.assign(s.measures[5], { volta: [1] })
  Object.assign(s.measures[6], { volta: [1], repeatEnd: 2 })
  Object.assign(s.measures[7], { volta: [2] })
  Object.assign(s.measures[9], { key: { fifths: -2, minor: true }, tempo: 72, barline: 'double' })
  Object.assign(s.measures[2], { jump: 'segno' })
  Object.assign(s.measures[16], { jump: 'dsFine' })
  const v = s.parts[0].measures[1].staves[0][0]
  setAlter(s, [v[1].id], undefined, -1)
  toggleSpan(s, v.map((e) => e.id), 'slur')
  const w = s.parts[0].measures[4].staves[0][0]
  toggleSpan(s, w.map((e) => e.id), 'cresc')
  v[0].dyn = 'mf'
  Object.assign(v[0].lyrics![0]!, { before: '\n\n[Verse 1] "?>"\n' })
  v[2].lyrics = [{ text: '', syl: 'single', before: '\n' }]
  v[0].artics = ['acc', 'fermata']
  v[0].text = 'dolce'
  v[2].beam = 'break'
  v[0].graces = [{ id: 'gx', notes: [note({ step: 'F', alter: 1, octave: 4 })], base: 8, slash: true }]
  s.parts[0].measures[1].chords[0].voicing = { frets: [3, 5, 5, 4, 3, 3] }
  const extra = newScore({ measures: s.measures.length, instruments: ['Piano', 'Clarinet in B♭', 'Drum Kit', 'Bass Guitar'].map(instrument) })
  extra.parts.forEach((p) => {
    s.parts.push(p)
  })
  extra.measures = s.measures
  const N = (step: 'C', octave: number, alter = 0) => note({ step, octave, alter })
  const at = (part: number, staff: number, voice: number, m: number, q: number, base: 1 | 2 | 4 | 8, ...ns: ReturnType<typeof N>[]) => writeAt(s, { part, staff, voice }, m, q * PPQ, { base, dots: 0 }, { notes: ns })
  at(1, 0, 0, 1, 0, 2, N('C', 5), N('E' as 'C', 5), N('G' as 'C', 5))
  at(1, 0, 1, 1, 0, 4, N('C', 4))
  at(1, 1, 0, 1, 0, 2, N('C', 3))
  at(1, 1, 0, 2, 2, 2, N('F' as 'C', 2, 1))
  const t = at(2, 0, 0, 2, 0, 4, N('D' as 'C', 5))
  makeTuplet(s, t.id, 5)
  at(3, 0, 0, 1, 0, 4, N('F' as 'C', 4))
  at(3, 0, 0, 1, 1, 8, N('C', 5), N('G' as 'C', 5))
  s.parts[1].measures[5].clefs = ['F', null]
  putChord(s, 0, 2, PPQ * 2, parseChord('F#m7b5/E')!)
  putChord(s, 0, 3, PPQ / 2, parseChord('Bb13')!)
  const x = at(4, 0, 0, 4, 0, 4, N('E' as 'C', 3))
  clearEvents(s, [x.id])
  s.parts[1].pan = -0.5
  s.parts[1].volume = 0.65
  return s
}

/** The score without the new lines and headings between words, which other programs do not have */
export function withoutBreaks(s: Score): Score {
  const d = structuredClone(s)
  for (const e of d.parts.flatMap((p) => p.measures.flatMap((m) => m.staves.flat(2)))) {
    e.lyrics?.forEach((x) => delete x?.before)
    if (!e.lyrics?.some((x) => x?.text)) delete e.lyrics
  }
  return d
}
/** Lines of words as a row of syllables */
export const sung = (lines: string[], lang?: Lang): Sung[] => breaths(lines.map((x) => toSyllables(x, lang).filter((y) => y !== null)))
/** A melody of one part */
export const WHOLE: PartOf[] = [{ at: 0, cost: 0, end: 0 }]
/** Puts a syllable under a note, or takes it away */
export function setLyric(s: Score, evId: string, verse: number, syl: Syllable | null) {
  const e = findEvent(s, evId)?.ev
  if (!e) return
  const ly = [...(e.lyrics ?? [])]
  while (ly.length <= verse) ly.push(null)
  ly[verse] = syl
  while (ly.length && !ly[ly.length - 1]) ly.pop()
  if (ly.length) e.lyrics = ly
  else delete e.lyrics
}
