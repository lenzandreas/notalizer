/** Finds bars in the original. */
import { evTicks } from '../model/duration'
import { midiOf } from '../model/pitch'
import { measureLen } from '../model/score'
import type { Score } from '../model/types'
import type { Place } from '../omr/page'

/** The places of the bars a..b, joined where they stand next to each other */
export function runs(s: Score, places: Record<string, Place>, a: number, b: number): Place[] {
  const out: Place[] = []
  for (let m = Math.max(0, a); m <= Math.min(b, s.measures.length - 1); m++) {
    const p = places[s.measures[m].id]
    if (!p) continue
    const last = out[out.length - 1]
    // the next line begins further left
    if (last && last.page === p.page && p.x0 >= last.x1 - 0.02 && p.y0 < last.y1 && p.y1 > last.y0) Object.assign(last, { x1: p.x1, y0: Math.min(last.y0, p.y0), y1: Math.max(last.y1, p.y1) })
    else out.push({ ...p })
  }
  return out
}
/** The bar at a point of the original, or the one straight above or below it; none if that bar has been deleted */
export function barAt(s: Score, places: Record<string, Place>, page: number, x: number, y: number): number | undefined {
  const far = (p: Place) => Math.max(p.y0 - y, y - p.y1, 0)
  const [best] = Object.entries(places)
    .filter(([, p]) => p.page === page && x >= p.x0 && x <= p.x1)
    .sort(([, a], [, b]) => far(a) - far(b))
  const m = best ? s.measures.findIndex((q) => q.id === best[0]) : -1
  return m < 0 ? undefined : m
}
/** How far two scores with the same bars have the same notes at the same places, 0..1. One of them may be transposed. */
export function alike(a: Score, b: Score): number {
  const notes = (s: Score) =>
    s.measures.map((_, m) => {
      const out = new Map<number, Set<number>>()
      for (const p of s.parts)
        p.measures[m].staves.forEach((st) =>
          st.forEach((v) => {
            let tick = 0
            for (const e of v) {
              for (const n of e.notes) if (!n.spoken) out.set(tick, (out.get(tick) ?? new Set()).add((midiOf(n) + p.transpose.chrom + 1200) % 12))
              tick += evTicks(e, measureLen(s, m))
            }
          }),
        )
      return out
    })
  const [x, y] = [notes(a), notes(b)]
  const count = (l: typeof x) => l.reduce((n, m) => n + [...m.values()].reduce((q, v) => q + v.size, 0), 0)
  const all = Math.max(count(x), count(y), 1)
  const same = (by: number) => x.reduce((n, m, i) => n + [...m].reduce((q, [t, v]) => q + [...v].filter((pc) => y[i]?.get(t)?.has((pc + by) % 12)).length, 0), 0)
  return Math.max(...Array.from({ length: 12 }, (_, by) => same(by))) / all
}
