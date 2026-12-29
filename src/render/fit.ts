/** Finds the largest sizes with which the score fits on a number of pages. */
import { DEFAULT_SETTINGS } from '../model/score'
import type { Score, ScoreSettings } from '../model/types'

/** The settings that decide how much fits on a page */
export type Sizes = Pick<ScoreSettings, 'staffSize' | 'margin' | 'lyricsSize' | 'lineSpace'>
export const sizesOf = ({ staffSize, margin, lyricsSize, lineSpace }: ScoreSettings): Sizes => ({ staffSize, margin, lyricsSize, lineSpace })
export const USUAL = sizesOf(DEFAULT_SETTINGS)
/** As small as can still be read from a music stand. Smaller ones are there to choose, but not by themselves. */
const LEAST: Sizes = { staffSize: 70, margin: 7, lyricsSize: 85, lineSpace: 25 }
/** Percent of space between lines that make a difference: twice the smallest unit of the engraver */
export const LINE_STEP = 25
/** Steps from the sizes of now to the least: the white space goes first, then notes and words become smaller */
const STEPS = 16
const WHITE = 6

export function tighter(now: Sizes, step: number): Sizes {
  const white = Math.min(1, step / WHITE)
  const print = Math.max(0, (step - WHITE) / (STEPS - WHITE))
  const to = (k: keyof Sizes, share: number, unit = 1) => {
    const less = now[k] - Math.max(0, now[k] - LEAST[k]) * share
    return share ? Math.min(now[k], Math.round(less / unit) * unit) : now[k]
  }
  return { staffSize: to('staffSize', print), margin: to('margin', white), lyricsSize: to('lyricsSize', print), lineSpace: to('lineSpace', white, LINE_STEP) }
}
/**
 * Tries sizes until the score just fits.
 * @param count says how many pages a score has
 * @returns the sizes, or none and the least number of pages if it does not fit
 */
export async function fitPages(
  score: Score,
  pages: number,
  count: (s: Score) => Promise<number>,
  progress: (x: number) => void = () => {},
): Promise<{ sizes?: Sizes; pages: number }> {
  const now = sizesOf(score.settings)
  let tried = 0
  const at = async (step: number) => {
    const n = await count({ ...score, settings: { ...score.settings, ...tighter(now, step) } })
    progress(++tried / (2 + Math.log2(STEPS)))
    return n
  }
  const before = await at(0)
  if (before <= pages) return { sizes: now, pages: before }
  let best = await at(STEPS)
  if (best > pages) return { pages: best }
  let [no, yes] = [0, STEPS]
  while (yes - no > 1) {
    const mid = (no + yes) >> 1
    const n = await at(mid)
    if (n <= pages) [yes, best] = [mid, n]
    else no = mid
  }
  return { sizes: tighter(now, yes), pages: best }
}
