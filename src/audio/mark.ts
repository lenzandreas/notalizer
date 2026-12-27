/** Finds the exact beginning of a recording again after it has been compressed. */
import type { Recording } from '../transcribe/client'

/** A short piece of the original sound. Encoders and decoders add silence of their own; this tells how much. */
export interface Mark {
  rate: number
  /** First sample */
  at: number
  samples: Float32Array
}
const SIZE = 6000
const PLAY = 4000
/** The loudest place, away from the ends */
export function markOf({ audio, rate }: Recording): Mark {
  let best = { at: 0, v: -1 }
  for (let at = 0; at + SIZE <= audio.length; at += SIZE) {
    let v = 0
    for (let i = 0; i < SIZE; i += 5) v += audio[at + i] ** 2
    // the first loud place will do
    if (v > best.v * 1.5) best = { at, v }
  }
  return { rate, at: best.at, samples: audio.slice(best.at, best.at + SIZE) }
}
/** Puts a decoded copy back to where the original was. */
export function settled(copy: Float32Array, m: Mark): Float32Array {
  const likeness = (d: number, step: number) => {
    let xy = 0
    let yy = 1e-9
    for (let i = 0; i < m.samples.length; i += step) {
      const v = copy[m.at + d + i] || 0
      xy += v * m.samples[i]
      yy += v * v
    }
    return xy / Math.sqrt(yy)
  }
  const best = (from: number, to: number, by: number, step: number) => {
    let top = { d: 0, v: -Infinity }
    for (let d = from; d <= to; d += by) {
      const v = likeness(d, step)
      if (v > top.v) top = { d, v }
    }
    return top.d
  }
  const rough = best(-PLAY, PLAY, 3, 3)
  const d = best(rough - 3, rough + 3, 1, 1)
  if (d >= 0) return copy.subarray(d)
  const out = new Float32Array(copy.length - d)
  out.set(copy, -d)
  return out
}
