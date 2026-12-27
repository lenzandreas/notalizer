/** Tempo, beats and bar lines. */
import { median } from '../model/numbers'
import type { Activations } from './pitchmodel'

export interface Beats {
  /** Beat times in seconds, regular enough to serve as a time axis */
  times: number[]
  bpm: number
  confidence: number
}

/** Onset strength at the frame rate of the pitch model. */
export function onsetEnvelope(a: Activations, flux: Float32Array): Float32Array {
  const T = Math.min(a.T, flux.length)
  const env = new Float32Array(T)
  const norm = (x: Float32Array) => {
    let s = 0
    for (const v of x) s += v * v
    const k = Math.sqrt(s / x.length) || 1
    return x.map((v) => v / k)
  }
  const on = new Float32Array(T)
  for (let t = 0; t < T; t++) {
    let s = 0
    for (let p = 0; p < 88; p++) {
      const v = a.onsets[t * 88 + p]
      if (v > 0.15) s += v
    }
    on[t] = Math.sqrt(s)
  }
  const A = norm(on)
  const B = norm(flux.subarray(0, T))
  // remove the local mean so that loud passages do not dominate
  const W = Math.round(0.4 / a.dt)
  let sum = 0
  const raw = A.map((v, i) => v + B[i])
  for (let t = 0; t < T + W; t++) {
    if (t < T) sum += raw[t]
    if (t - 2 * W - 1 >= 0) sum -= raw[t - 2 * W - 1]
    const c = t - W
    if (c >= 0 && c < T) env[c] = Math.max(0, raw[c] - (sum / (2 * W + 1)) * 1.0)
  }
  return env
}

export function trackBeats(env: Float32Array, dt: number, hint?: number): Beats {
  const T = env.length
  // smooth slightly so that nearby onsets reinforce each other
  const e = new Float32Array(T)
  const K = [0.1, 0.25, 0.3, 0.25, 0.1]
  for (let t = 0; t < T; t++) for (let k = -2; k <= 2; k++) if (t + k >= 0 && t + k < T) e[t] += env[t + k] * K[k + 2]
  const maxLag = Math.min(T - 1, Math.ceil(2.4 / dt))
  const ac = new Float32Array(maxLag + 2)
  for (let l = 1; l <= maxLag; l++) {
    let s = 0
    for (let t = l; t < T; t++) s += e[t] * e[t - l]
    ac[l] = s / (T - l)
  }
  const at = (l: number) => {
    const i = Math.floor(l)
    return i + 1 > maxLag ? 0 : ac[i] + (ac[i + 1] - ac[i]) * (l - i)
  }
  let best = { bpm: hint ?? 100, s: -1 }
  let total = 0
  let count = 0
  for (let bpm = 50; bpm <= 200; bpm += 0.25) {
    const lag = 60 / bpm / dt
    // a beat period is supported by its multiples and by its subdivisions
    const s = (at(lag) + 0.5 * at(2 * lag) + 0.25 * at(3 * lag) + 0.35 * at(4 * lag) + 0.35 * at(lag / 2)) * Math.exp(-0.5 * (Math.log2(bpm / (hint ?? 108)) / (hint ? 0.12 : 0.75)) ** 2)
    total += s
    count++
    if (s > best.s) best = { bpm, s }
  }
  const confidence = best.s / (total / count || 1)

  // Dynamic programming: beats fall on onsets while the period stays near the estimate
  const period = 60 / best.bpm / dt
  const score = new Float64Array(T)
  const back = new Int32Array(T).fill(-1)
  let ms = 0
  for (const v of e) ms += v
  const mean = ms / T || 1
  for (let t = 0; t < T; t++) {
    let b = 0
    let arg = -1
    for (let l = Math.round(period * 0.6); l <= Math.round(period * 1.5); l++) {
      const p = t - l
      if (p < 0) break
      const s = score[p] - 300 * Math.log(l / period) ** 2
      if (s > b) {
        b = s
        arg = p
      }
    }
    score[t] = e[t] / mean + b
    back[t] = arg
  }
  let t = 0
  for (let k = Math.max(0, T - Math.ceil(period * 1.5)); k < T; k++) if (score[k] > score[t] || k === Math.max(0, T - Math.ceil(period * 1.5))) t = k
  const frames: number[] = []
  while (t >= 0) {
    frames.push(t)
    t = back[t]
  }
  frames.reverse()
  const times = regularise(frames.map((f) => f * dt))
  const bpm = times.length > 2 ? (60 * (times.length - 1)) / (times[times.length - 1] - times[0]) : best.bpm
  return { times: extend(times, 0, T * dt), bpm, confidence }
}
/** Smooths beat times with a local linear fit; expressive timing survives, jitter does not. */
function regularise(x: number[]): number[] {
  const W = 8
  return x.map((_, i) => {
    const a = Math.max(0, i - W)
    const b = Math.min(x.length - 1, i + W)
    const n = b - a + 1
    if (n < 3) return x[i]
    let sk = 0
    let sx = 0
    let skk = 0
    let skx = 0
    for (let k = a; k <= b; k++) {
      sk += k
      sx += x[k]
      skk += k * k
      skx += k * x[k]
    }
    const slope = (n * skx - sk * sx) / (n * skk - sk * sk)
    return (sx - slope * sk) / n + slope * i
  })
}
function extend(x: number[], from: number, to: number): number[] {
  if (x.length < 2) return x
  const out = [...x]
  const p0 = out[1] - out[0]
  while (out[0] - p0 > from - p0 * 0.25) out.unshift(out[0] - p0)
  const p1 = out[out.length - 1] - out[out.length - 2]
  while (out[out.length - 1] < to) out.push(out[out.length - 1] + p1)
  return out
}
/** Fractional beat index of a time. */
export function beatAt(times: number[], t: number): number {
  let lo = 0
  let hi = times.length - 1
  if (hi < 1) return 0
  if (t <= times[0]) return (t - times[0]) / (times[1] - times[0])
  if (t >= times[hi]) return hi + (t - times[hi]) / (times[hi] - times[hi - 1])
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1
    if (times[m] <= t) lo = m
    else hi = m
  }
  return lo + (t - times[lo]) / (times[hi] - times[lo])
}
/** Time of a fractional beat index; the inverse of `beatAt`. */
export function beatTime(times: number[], beat: number): number {
  const i = Math.max(0, Math.min(times.length - 2, Math.floor(beat)))
  return times[i] + (beat - i) * (times[i + 1] - times[i])
}

/** Chooses 3 or 4 beats per bar and the position of the first downbeat from per-beat accents. */
export function findBars(accent: number[], change: number[], allow: number[] = [4, 3]): { beats: number; phase: number } {
  const z = (a: number[]) => {
    const m = a.reduce((x, y) => x + y, 0) / (a.length || 1)
    const sd = Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length || 1)) || 1
    return a.map((v) => (v - m) / sd)
  }
  const A = z(accent)
  const C = z(change)
  let best = { beats: 4, phase: 0, s: -Infinity }
  for (const beats of allow)
    for (let phase = 0; phase < beats; phase++) {
      let s = 0
      let n = 0
      for (let i = phase; i < A.length; i += beats) {
        s += 0.5 * A[i] + 1.4 * C[i]
        n++
      }
      const v = (s / Math.sqrt(n || 1)) * (beats === 4 ? 1.08 : 1)
      if (v > best.s) best = { beats, phase, s: v }
    }
  return best
}

/** Beat and bar-line evidence from the beat network, in logits */
export interface Pulse {
  /** Seconds per frame */
  dt: number
  beat: Float32Array
  down: Float32Array
}
const sigmoid = (x: number) => 1 / (1 + Math.exp(-x))
/** A gapless beat grid through the beats the network is sure about. */
export function pulseBeats(p: Pulse, hint?: number): Beats | undefined {
  const at: number[] = []
  const b = p.beat
  for (let t = 1; t < b.length - 1; t++) if (b[t] > 0 && b[t] >= Math.max(b[t - 1], b[t - 2] ?? -9, b[t - 3] ?? -9) && b[t] > Math.max(b[t + 1], b[t + 2] ?? -9, b[t + 3] ?? -9)) at.push(t)
  if (at.length < 8) return
  const gaps = at.slice(1).map((t, i) => (t - at[i]) * p.dt)
  const found = 60 / median(gaps)
  // nobody writes a song down this slowly
  const slow = found < 60
  const grid = trackBeats(b.map(sigmoid), p.dt, hint && hint / found > 1.7 ? hint / 2 : (hint ?? found))
  // beats in between are drawn, not searched: the network says there are none
  if (!(hint ? hint / found > 1.7 : slow)) return grid
  const x = grid.times
  return { ...grid, bpm: grid.bpm * 2, times: x.flatMap((t, i) => (i + 1 < x.length ? [t, (t + x[i + 1]) / 2] : [t])) }
}
/** Metre and first bar line from the network's bar lines. */
export function pulseBars(p: Pulse, times: number[], sizes: number[]): { beats: number; phase: number } {
  const w = times.map((t) => {
    let v = 0
    for (let k = Math.round(t / p.dt) - 3; k <= Math.round(t / p.dt) + 3; k++) v = Math.max(v, sigmoid(p.down[k] ?? -9))
    return v
  })
  let best = { beats: sizes[0], phase: 0, s: -Infinity }
  const mean = w.reduce((x, y) => x + y, 0) / (w.length || 1)
  for (const beats of sizes)
    for (let phase = 0; phase < beats; phase++) {
      let s = 0
      w.forEach((v, i) => (s += (i - phase) % beats === 0 && i >= phase ? v - mean : 0))
      // the same evidence spread over fewer bar lines is worth more
      s /= Math.sqrt(w.length / beats)
      if (s > best.s) best = { beats, phase, s }
    }
  return { beats: best.beats, phase: best.phase }
}
