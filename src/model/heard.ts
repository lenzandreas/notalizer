/** Keeps bars and the recording they were written down from together. */
import { measureLen } from './score'
import { PPQ, type MeasureInfo, type Score } from './types'

/** The time at a tick of a bar, going on at the same pace before its start and after its end */
export function heardAt(heard: number[], len: number, tick: number): number {
  const n = heard.length - 1
  const x = (tick / len) * n
  const i = Math.max(0, Math.min(n - 1, Math.floor(x)))
  return heard[i] + (heard[i + 1] - heard[i]) * (x - i)
}
/** Whether a bar has usable times */
export const isHeard = (m: MeasureInfo): m is MeasureInfo & { heard: number[] } => !!m.heard && m.heard.length > 1 && m.heard.every((t, i, a) => !i || t > a[i - 1])

export type Clock = (tick: number) => number | undefined
/** The times of a range of bars as they are now, by ticks from its start; to be taken before the bars change */
export function clockOf(s: Score, from: number, to: number): Clock | undefined {
  const bars: { start: number; len: number; heard?: number[] }[] = []
  let start = 0
  for (let m = from; m < to; m++) {
    const len = measureLen(s, m)
    bars.push({ start, len, heard: isHeard(s.measures[m]) ? s.measures[m].heard : undefined })
    start += len
  }
  if (!bars.some((b) => b.heard)) return
  return (tick) => {
    const b = bars.findLast((q) => q.start <= tick) ?? bars[0]
    return b.heard && heardAt(b.heard, b.len, tick - b.start)
  }
}
/** Gives a range of bars their times, one for each quarter note. */
export function setClock(s: Score, from: number, to: number, clock: Clock | undefined, shift = 0) {
  if (!clock) return
  let start = -shift
  for (let m = from; m < to; m++) {
    const len = measureLen(s, m)
    const n = Math.max(1, Math.round(len / PPQ))
    // the end of a bar is a little before the start of the next one, which may have been moved here from elsewhere
    const heard = Array.from({ length: n + 1 }, (_, i) => clock(start + (len * i) / n - (i === n ? 1e-3 : 0)))
    delete s.measures[m].heard
    const info = { ...s.measures[m], heard: heard.flatMap((t) => (t === undefined ? [] : [Math.round(t * 1e4) / 1e4])) }
    if (info.heard.length === n + 1 && info.heard[0] >= 0 && isHeard(info)) s.measures[m].heard = info.heard
    start += len
  }
}
