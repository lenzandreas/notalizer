/** Chooses where the lines of the score break. */
import type { Score } from '../model/types'

/**
 * Chooses line breaks for the whole score at once, so that lines are evenly filled, phrases of four bars stay
 * together where they fit and sections start a new line.
 * @param widths natural width of each measure (the first includes its clef, key and meter)
 * @param prefix width of the clef and key repeated at every later line
 * @returns indices of the measures that start a new line
 */
export function chooseLines(s: Score, widths: number[], line: number, prefix: number, staves: number): number[] {
  const n = widths.length
  const want = s.settings.barsPerLine
  const offset = s.measures[0].length ? 1 : 0
  const cost = Array<number>(n + 1).fill(Infinity)
  const from = Array<number>(n + 1).fill(0)
  cost[0] = 0
  // full pages matter more with many staves, phrase structure with a single one
  const dense = staves > 2 ? 3 : staves > 1 ? 1.6 : 0.2
  for (let b = 1; b <= n; b++)
    for (let a = b - 1; a >= 0; a--) {
      // a forced break inside the line rules out this and all longer lines
      if (a + 1 < b && s.measures[a + 1].break) break
      let w = a ? prefix : 0
      for (let i = a; i < b; i++) w += widths[i]
      const count = b - a - (a === 0 ? offset : 0)
      const fill = w / line
      if (fill > 1.03 && b - a > 1) break
      let c = Math.max(0, 1 - fill) ** 2 * dense
      if (b === n) c *= 0.4
      if (want) c = Math.abs(count - want) * (b === n && count < want ? 0.1 : 1) + (fill > 1 ? 0.5 : 0)
      else {
        c += count === 4 ? 0 : count === 8 ? (staves > 1 ? 0.03 : 0.14) : count === 2 || count === 6 ? 0.1 : count <= 1 ? 0.6 : 0.16
        // a bar needs room to breathe but not a hand's width
        if (w / (b - a) / line < 0.11) c += 0.1
      }
      if (a > 0 && s.measures[a].section && !s.measures[a].break) c -= 0.12
      for (let i = a + 1; i < b; i++) if (s.measures[i].section) c += 0.25
      if (cost[a] + c < cost[b]) {
        cost[b] = cost[a] + c
        from[b] = a
      }
    }
  const out: number[] = []
  for (let b = n; b > 0; b = from[b]) if (from[b] > 0) out.unshift(from[b])
  return out
}
