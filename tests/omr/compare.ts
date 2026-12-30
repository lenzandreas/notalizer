import { chordLabel } from '../../src/model/chords'
import { flatten } from '../../src/model/edit'
import { midiOf } from '../../src/model/pitch'
import { keyAt, measureLen, meterAt } from '../../src/model/score'
import type { Score } from '../../src/model/types'
import { PPQ } from '../../src/model/types'

const f1 = (a: string[], b: string[]) => {
  const c = new Map<string, number>()
  for (const x of b) c.set(x, (c.get(x) ?? 0) + 1)
  let hit = 0
  for (const x of a) if (c.get(x)) {
    c.set(x, c.get(x)! - 1)
    hit++
  }
  return a.length + b.length ? (2 * hit) / (a.length + b.length) : 1
}
export interface Facts {
  pitches: string[]
  notes: string[]
  chords: string[]
  lyrics: string[]
  bars: string[]
}
/** What a listener or singer would notice, independent of ids and layout. */
export function facts(s: Score): Facts {
  const out: Facts = { pitches: [], notes: [], chords: [], lyrics: [], bars: [] }
  const starts = [0]
  s.measures.forEach((_, m) => starts.push(starts[m] + measureLen(s, m)))
  const staffNo = s.parts.map((_, i) => s.parts.slice(0, i).reduce((a, p) => a + p.clefs.length, 0))
  s.parts.forEach((p, i) => {
    const f = flatten(s, i, 0, s.measures.length, false)
    f.staves.forEach((st, si) =>
      st.forEach((v) =>
        v.forEach((e) => {
          for (const n of e.notes) {
            const k = `${staffNo[i] + si}|${(e.start / PPQ).toFixed(2)}|${midiOf(n) + p.transpose.chrom}`
            out.pitches.push(k)
            out.notes.push(`${k}|${(e.len / PPQ).toFixed(2)}`)
          }
          if (e.notes.length) e.lyrics?.forEach((l, vno) => l?.text && out.lyrics.push(`${vno}|${(e.start / PPQ).toFixed(2)}|${l.text}|${l.syl}`))
        }),
      ),
    )
    f.chords.forEach((c) => out.chords.push(`${(c.at / PPQ).toFixed(2)}|${chordLabel(c)}`))
  })
  s.measures.forEach((x, m) => out.bars.push(`${m}|${JSON.stringify([meterAt(s, m), keyAt(s, m).fifths, !!x.repeatStart, x.repeatEnd ?? 0, x.volta ?? [], x.section ?? ''])}`))
  return out
}
export function compare(want: Score, got: Score) {
  const a = facts(want)
  const b = facts(got)
  return Object.fromEntries((Object.keys(a) as (keyof Facts)[]).map((k) => [k, f1(a[k], b[k])])) as Record<keyof Facts, number>
}
