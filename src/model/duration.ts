/** Note values and ticks, and how a stretch of time is split into readable notes. */
import { PPQ, type Base, type Dur, type Ev, type Meter } from './types'

export const BASES: Base[] = [1, 2, 4, 8, 16, 32, 64]
export const durTicks = (d: Dur) => {
  const b = (PPQ * 4) / d.base
  return 2 * b - b / 2 ** d.dots
}
export const meterTicks = (m: Meter) => (PPQ * 4 * m.beats) / m.unit
export const isCompound = (m: Meter) => m.unit >= 8 && m.beats % 3 === 0 && m.beats > 3
/** Quarter notes in the beat that tempo marks count: dotted quarters in compound time */
export const tempoUnit = (m: Meter) => (isCompound(m) ? 1.5 : 1)
export const beatTicks = (m: Meter) => (isCompound(m) ? (PPQ * 12) / m.unit : (PPQ * 4) / m.unit)

/** Pickups to choose from in a meter, with their names; `now` is among them whatever its length */
export function pickups(m: Meter, now?: number): { ticks: number; name: string }[] {
  const unit = (PPQ * 4) / m.unit
  const step = m.unit <= 4 ? unit / 2 : unit
  const list = Array.from({ length: Math.ceil(meterTicks(m) / step) - 1 }, (_, i) => (i + 1) * step)
  if (now && !list.includes(now)) list.push(now)
  const word = { 8: 'eighth', 16: 'sixteenth' }[m.unit] ?? 'beat'
  return list.sort((a, b) => a - b).map((ticks) => {
    const n = ticks / unit
    const part = { 0: '', 0.25: '¼', 0.5: '½', 0.75: '¾' }[n % 1]
    return { ticks, name: `${part === undefined ? n.toFixed(2) : `${Math.floor(n) || ''}${part}`} ${word}${n > 1 ? 's' : ''}` }
  })
}

/** Length of an event; `full` events need the measure length. */
export const evTicks = (e: Ev, measureLen: number) =>
  e.full ? measureLen : e.tuplet ? (durTicks(e.dur) * e.tuplet.den) / e.tuplet.num : durTicks(e.dur)

const PLAIN: Dur[] = BASES.map((base) => ({ base, dots: 0 }))
const DOTTED: Dur[] = BASES.slice(0, 6).flatMap((base) => [{ base, dots: 1 }])
const SINGLE = [...PLAIN, ...DOTTED, ...BASES.slice(0, 5).map((base) => ({ base, dots: 2 }))]
/** Single note value with exactly this length, if any. */
export const exactDur = (ticks: number): Dur | undefined => SINGLE.find((d) => durTicks(d) === ticks)

/**
 * Splits a span into readable note values. `start` is measured from the bar's nominal beginning.
 * `strict` also splits single values that would hide the beat (used for generated notation, not manual entry).
 */
export function splitTicks(start: number, len: number, meter: Meter, opts: { strict?: boolean; rest?: boolean } = {}): Dur[] {
  const out: Dur[] = []
  const beat = beatTicks(meter)
  const compound = isCompound(meter)
  const bar = meterTicks(meter)
  const half = !compound && meter.beats % 4 === 0 ? bar / 2 : compound && meter.beats % 12 === 0 ? bar / 2 : 0
  const crosses = (p: number, l: number, g: number) => Math.floor(p / g) !== Math.floor((p + l - 1) / g)
  let p = start
  let left = len
  while (left > 0) {
    let max = left
    if (opts.strict || opts.rest) {
      if (half && p % bar !== 0 && crosses(p, max, half)) max = Math.min(max, half - (p % half))
      if (p % beat !== 0 && crosses(p, max, beat) && (opts.rest || max < beat || (p % beat) % (beat / 2) !== 0 || compound)) max = Math.min(max, beat - (p % beat))
      if (compound && p % beat === 0 && max > beat && max % beat !== 0) max -= max % beat
    }
    let d = exactDur(max)
    if (d && opts.rest && d.dots && !(compound && p % beat === 0) && max > beat / 2) d = undefined
    if (!d) {
      const cands = [...PLAIN, ...(compound || !opts.rest ? DOTTED : [])].filter((c) => durTicks(c) <= max)
      cands.sort((a, b) => durTicks(b) - durTicks(a))
      d = cands.find((c) => p % (c.dots ? beat : durTicks(c)) === 0 && (!c.dots || compound)) ?? cands.find((c) => !c.dots) ?? cands[0]
      if (!d) break // finer than a 64th: drop the remainder
    }
    out.push(d)
    p += durTicks(d)
    left -= durTicks(d)
  }
  return out
}
