/**
 * Where a voice begins a new syllable: a tiny network over the sound around each moment. It was trained on the note
 * starts of "vocadito" (Bittner et al. 2021, CC BY 4.0) with this file's own features.
 */
import { fft, hann } from './dsp'
import type { Curve } from './voice'

export const VOICE_RATE = 16000
export const VOICE_HOP = 256
const BANDS = [100, 300, 500, 800, 1200, 1800, 2700, 4000, 5700, 8000]
const REACH = 5
export const FEATURES = (BANDS.length - 1 + 3) * (2 * REACH + 1)

/** One row of FEATURES numbers per frame of the curve: band levels, loudness, certainty and pitch movement from 5 frames before to 5 after. */
export function syllableFeatures(audio: Float32Array, c: Curve): Float32Array {
  const T = c.pitch.length
  const N = 512
  const B = BANDS.length - 1
  const w = hann(N)
  const re = new Float64Array(N)
  const im = new Float64Array(N)
  const lev = new Float32Array(T * (B + 3))
  for (let t = 0; t < T; t++) {
    for (let i = 0; i < N; i++) {
      const k = t * VOICE_HOP - N / 2 + i
      re[i] = k >= 0 && k < audio.length ? audio[k] * w[i] : 0
      im[i] = 0
    }
    fft(re, im)
    const row = t * (B + 3)
    for (let b = 0; b < B; b++) {
      let e = 0
      const from = Math.round((BANDS[b] * N) / VOICE_RATE)
      const to = Math.min(N / 2, Math.round((BANDS[b + 1] * N) / VOICE_RATE))
      for (let k = from; k < to; k++) e += re[k] * re[k] + im[k] * im[k]
      lev[row + b] = Math.log10(1e-5 + e / (to - from))
    }
    lev[row + B] = c.level[t] / 20
    lev[row + B + 1] = c.sure[t]
    lev[row + B + 2] = c.sure[t] > 0.5 ? c.pitch[t] : NaN
  }
  const out = new Float32Array(T * FEATURES)
  const W = 2 * REACH + 1
  for (let t = 0; t < T; t++)
    for (let f = 0; f < B + 3; f++) {
      const at = (d: number) => lev[Math.min(T - 1, Math.max(0, t + d)) * (B + 3) + f]
      // levels against their surroundings, pitch against the pitch right after
      let ref = 0
      if (f <= B) for (let d = -REACH; d <= REACH; d++) ref += at(d) / W
      else if (f === B + 2) ref = [2, 3, 1, 4, 5, 0].map(at).find((v) => !Number.isNaN(v)) ?? NaN
      for (let d = -REACH; d <= REACH; d++) {
        const v = at(d) - ref
        out[t * FEATURES + f * W + d + REACH] = Number.isNaN(v) ? 0 : f === B + 2 ? Math.max(-3, Math.min(3, v)) / 2 : v
      }
    }
  return out
}
export interface Net {
  mean: number[]
  scale: number[]
  /** hidden × FEATURES */
  a: number[]
  b: number[]
  /** hidden */
  c: number[]
  d: number
}
/** Probability (0..1) that a syllable begins at each frame, only at local peaks. */
export function syllables(audio: Float32Array, c: Curve, net: Net): Float32Array {
  const x = syllableFeatures(audio, c)
  const T = c.pitch.length
  const H = net.b.length
  const p = new Float32Array(T)
  for (let t = 0; t < T; t++) {
    let y = net.d
    for (let h = 0; h < H; h++) {
      let s = net.b[h]
      for (let f = 0; f < FEATURES; f++) s += net.a[h * FEATURES + f] * ((x[t * FEATURES + f] - net.mean[f]) / net.scale[f])
      if (s > 0) y += s * net.c[h]
    }
    p[t] = 1 / (1 + Math.exp(-y))
  }
  return p.map((v, t) => (v >= Math.max(p[t - 1] ?? 0, p[t - 2] ?? 0) && v > Math.max(p[t + 1] ?? 0, p[t + 2] ?? 0) ? v : 0))
}
