/** Compact text notation used for the demo songs and tests: "D4:4 | G4:2 (B4 G4):8 …". */
import { parseChord } from './chords'
import { durTicks, evTicks } from './duration'
import { instrument, measureLen, newScore, note, uid } from './score'
import type { Base, Ev, Meter, Score, Step, Syllable, Tuplet } from './types'

/**
 * Bars are separated by `|`. Tokens: `[Am7]` chord symbol, `C#4:8.` note, `C4+E4:4` chord, `r:4` rest,
 * `R` full rest, `~` after the duration ties, `{ … }` triplet.
 */
export function parseVoice(src: string, meter: Meter): { evs: Ev[]; chords: { tick: number; text: string }[] }[] {
  void meter
  return src.split('|').map((bar) => {
    const evs: Ev[] = []
    const chords: { tick: number; text: string }[] = []
    let tick = 0
    let tup: Tuplet | undefined
    for (const tok of bar.trim().split(/\s+/).filter(Boolean)) {
      const c = /^\[(.+)\]$/.exec(tok)
      if (c) chords.push({ tick, text: c[1] })
      else if (tok === '{') tup = { id: uid('t'), num: 3, den: 2 }
      else if (tok === '}') tup = undefined
      else if (tok === 'R') evs.push({ id: uid(), dur: { base: 1, dots: 0 }, notes: [], full: true })
      else {
        const m = /^([^:]+):(\d+)(\.*)(~?)$/.exec(tok)
        if (!m) throw new Error('bad token ' + tok)
        const e: Ev = { id: uid(), dur: { base: +m[2] as Base, dots: m[3].length }, notes: [], ...(tup && { tuplet: tup }) }
        if (m[1] !== 'r')
          e.notes = m[1].split('+').map((p) => {
            const q = /^([A-G])(#|b|n)?(\d)$/.exec(p)!
            return { ...note({ step: q[1] as Step, alter: q[2] === '#' ? 1 : q[2] === 'b' ? -1 : 0, octave: +q[3] }), ...(m[4] && { tie: true }) }
          })
        evs.push(e)
        tick += tup ? (durTicks(e.dur) * tup.den) / tup.num : durTicks(e.dur)
      }
    }
    return { evs, chords }
  })
}
export function tinyScore(o: { title: string; composer?: string; meter?: Meter; fifths?: number; minor?: boolean; tempo?: number; pickup?: number; instruments?: string[]; voices: string[]; lyrics?: string[] }): Score {
  const meter = o.meter ?? { beats: 4, unit: 4 }
  const parsed = o.voices.map((v) => parseVoice(v, meter))
  const s = newScore({ ...o, meter, measures: Math.max(...parsed.map((p) => p.length)), instruments: (o.instruments ?? ['Voice']).map(instrument) })
  let k = 0
  s.parts.forEach((p) =>
    p.clefs.forEach((_, st) => {
      parsed[k++]?.forEach((bar, m) => {
        const sum = bar.evs.reduce((a, e) => a + evTicks(e, measureLen(s, m)), 0)
        if (m === s.measures.length - 1 && sum < measureLen(s, m)) s.measures[m].length = sum
        if (sum !== measureLen(s, m)) throw new Error(`bar ${m + 1} of "${o.title}" has ${sum / 10080} quarters`)
        p.measures[m].staves[st][0] = bar.evs
        bar.chords.forEach((c) => {
          const x = parseChord(c.text)
          if (!x) throw new Error('bad chord ' + c.text)
          p.measures[m].chords.push({ ...x, id: uid('c'), tick: c.tick })
        })
      })
    }),
  )
  o.lyrics?.forEach((text, verse) => {
    const syls: (Syllable | null)[] = text.split(/\s+/).flatMap((w) => {
      if (w === '_') return [null]
      const parts = w.split('-')
      return parts.map((t, i): Syllable => ({ text: t, syl: parts.length === 1 ? 'single' : i === 0 ? 'begin' : i === parts.length - 1 ? 'end' : 'middle' }))
    })
    let i = 0
    let tied = false
    for (const pm of s.parts[0].measures)
      for (const e of pm.staves[0][0]) {
        if (!e.notes.length) continue
        if (!tied && i < syls.length) {
          const l = syls[i++]
          if (l) {
            e.lyrics ??= []
            while (e.lyrics.length < verse) e.lyrics.push(null)
            e.lyrics[verse] = l
          }
        }
        tied = !!e.notes[0].tie
      }
  })
  return s
}
