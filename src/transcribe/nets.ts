/**
 * The three further networks, run with ONNX Runtime:
 * SCNet (starrytong/SCNet, MIT) separates the singing voice, SwiftF0 (lars76/swift-f0, MIT) follows its pitch, and
 * Beat This! (CPJKU/beat_this, MIT) hears beats and bar lines.
 */
import type { InferenceSession, Tensor } from 'onnxruntime-web'
import { hann, realFft, realIfft } from './dsp'
import type { Pulse } from './rhythm'
import { VOICE_HOP, VOICE_RATE } from './syllables'
import type { Curve } from './voice'

/** What this file needs of ONNX Runtime, so that it runs in the browser and in Node */
export interface Runtime {
  open: (name: 'voice' | 'curve' | 'beats') => Promise<InferenceSession>
  tensor: (data: Float32Array, dims: number[]) => Tensor
}
type Progress = (x: number) => void

export async function pitchCurve(r: Runtime, audio: Float32Array): Promise<Curve> {
  const s = await r.open('curve')
  const T = Math.max(1, Math.floor(audio.length / VOICE_HOP))
  const out: Curve = { dt: VOICE_HOP / VOICE_RATE, pitch: new Float32Array(T), sure: new Float32Array(T), level: new Float32Array(T) }
  // a frame depends on 11 frames before and 10 after
  const STEP = 1875
  for (let a = 0; a < T; a += STEP) {
    const b = Math.min(T, a + STEP)
    const left = Math.max(0, a - 11)
    const part = audio.slice(left * VOICE_HOP, b < T ? (b + 10) * VOICE_HOP : audio.length)
    const y = await s.run({ audio: r.tensor(part, [1, part.length]), fmin: r.tensor(new Float32Array([46.875]), []), fmax: r.tensor(new Float32Array([2093.75]), []) })
    const p = y.pitch.data as Float32Array
    const c = y.confidence.data as Float32Array
    for (let t = a; t < b; t++) {
      out.pitch[t] = 69 + 12 * Math.log2(Math.max(20, p[t - left]) / 440)
      out.sure[t] = c[t - left]
    }
  }
  let prev = 0
  for (let t = 0; t < T; t++) {
    let e = 0
    let peak = 0
    for (let i = t * VOICE_HOP; i < Math.min(audio.length, (t + 1) * VOICE_HOP); i++) {
      e += audio[i] * audio[i]
      peak = Math.max(peak, Math.abs(audio[i]))
    }
    if (peak < 1e-3) out.sure[t] = 0
    out.level[t] = 20 * Math.log10(Math.max(1e-7, Math.sqrt((e + prev) / (2 * VOICE_HOP))))
    prev = e
  }
  return out
}

/** Log-mel frames at 50 per second as Beat This! expects them (audio at 22050 Hz). */
export function logMel(x: Float32Array): Float32Array {
  const [N, HOP, M, RATE] = [1024, 441, 128, 22050]
  // Slaney's scale: linear below 1 kHz, logarithmic above
  const toMel = (f: number) => (f < 1000 ? (3 * f) / 200 : 15 + Math.log(f / 1000) / (Math.log(6.4) / 27))
  const toHz = (m: number) => (m < 15 ? (200 * m) / 3 : 1000 * Math.exp((Math.log(6.4) / 27) * (m - 15)))
  const lo = toMel(30)
  const hi = toMel(11000)
  const pts = Array.from({ length: M + 2 }, (_, i) => toHz(lo + ((hi - lo) * i) / (M + 1)))
  const banks = Array.from({ length: M }, (_, m) => {
    const [a, b, c] = [pts[m], pts[m + 1], pts[m + 2]]
    const w: [number, number][] = []
    for (let k = 0; k <= N / 2; k++) {
      const f = (k * RATE) / N
      const v = Math.min((f - a) / (b - a), (c - f) / (c - b))
      if (v > 0) w.push([k, v])
    }
    return w
  })
  const T = 1 + Math.floor(x.length / HOP)
  const out = new Float32Array(T * M)
  const win = hann(N)
  const buf = new Float64Array(N)
  const at = (i: number) => x[i < 0 ? -i : i >= x.length ? 2 * x.length - 2 - i : i] ?? 0
  for (let t = 0; t < T; t++) {
    for (let i = 0; i < N; i++) buf[i] = at(t * HOP - N / 2 + i) * win[i]
    const { re, im } = realFft(buf)
    for (let m = 0; m < M; m++) {
      let s = 0
      for (const [k, v] of banks[m]) s += v * Math.hypot(re[k], im[k])
      out[t * M + m] = Math.log1p((1000 * s) / Math.sqrt(N))
    }
  }
  return out
}
export async function findPulse(r: Runtime, audio: Float32Array): Promise<Pulse> {
  const s = await r.open('beats')
  const mel = logMel(audio)
  const M = 128
  const T = mel.length / M
  const out: Pulse = { dt: 0.02, beat: new Float32Array(T).fill(-9), down: new Float32Array(T).fill(-9) }
  const [SIZE, EDGE] = [1500, 6]
  for (let a = -EDGE; a < T - EDGE; a += SIZE - 2 * EDGE) {
    // the last piece is as long as the others when there is enough music
    if (a + SIZE > T + EDGE) a = Math.max(-EDGE, T + EDGE - SIZE)
    const n = Math.min(SIZE, T + EDGE - a)
    const part = new Float32Array(n * M)
    for (let t = 0; t < n; t++) if (a + t >= 0 && a + t < T) part.set(mel.subarray((a + t) * M, (a + t + 1) * M), t * M)
    const y = await s.run({ mel: r.tensor(part, [1, n, M]) })
    const b = y.beat_logits.data as Float32Array
    const d = y.downbeat_logits.data as Float32Array
    for (let t = EDGE; t < n - EDGE; t++) {
      out.beat[a + t] = b[t]
      out.down[a + t] = d[t]
    }
    if (a + n >= T + EDGE) break
  }
  return out
}

/** Order in which the network puts out its sources */
const SOURCES = ['drums', 'bass', 'other', 'voice'] as const
export type Source = (typeof SOURCES)[number]
/** Takes a recording (mono, 44100 Hz) apart. The sources asked for come back in the same order. */
export async function separate(r: Runtime, x: Float32Array, want: Source[], progress: Progress = () => {}): Promise<Float32Array[]> {
  const s = await r.open('voice')
  const [N, HOP, T, LEN] = [4096, 1024, 476, 485100]
  const F = N / 2 + 1
  // neighbouring pieces share a tenth, faded into each other; more overlap costs time and gains nothing
  const STEP = Math.round(LEN * 0.9)
  const n = x.length
  let mean = 0
  for (const v of x) mean += v / n
  let dev = 0
  for (const v of x) dev += (v - mean) ** 2 / n
  dev = Math.sqrt(dev) + 1e-8
  const outs = want.map(() => new Float32Array(n))
  const count = Math.max(1, Math.ceil((n - LEN) / STEP) + 1)
  const unit = 1 / Math.sqrt(N)
  const buf = new Float64Array(N)
  for (let p = 0; p < count; p++) {
    const a = p * STEP
    const len = Math.min(LEN, n - a)
    const total = (T - 1) * HOP
    const at = (i: number) => {
      if (i < 0) i = -i
      if (i >= total) i = 2 * total - i
      return i < len ? (x[a + i] - mean) / dev : 0
    }
    const spec = new Float32Array(4 * F * T)
    for (let t = 0; t < T; t++) {
      for (let i = 0; i < N; i++) buf[i] = at(t * HOP - N / 2 + i)
      const { re, im } = realFft(buf)
      // both channels are the same
      for (let f = 0; f < F; f++) {
        spec[f * T + t] = spec[(2 * F + f) * T + t] = re[f] * unit
        spec[(F + f) * T + t] = spec[(3 * F + f) * T + t] = im[f] * unit
      }
    }
    const res = await s.run({ mix_spec: r.tensor(spec, [1, 4, F, T]) })
    const y = res.stems_spec.data as Float32Array
    const fade = LEN - STEP
    want.forEach((name, which) => {
      // every source has the real and the imaginary part of two channels
      const base = SOURCES.indexOf(name) * 4 * F * T
      const sum = new Float64Array(total + N)
      const re = new Float64Array(F)
      const im = new Float64Array(F)
      for (let t = 0; t < T; t++) {
        for (let f = 0; f < F; f++) {
          re[f] = (y[base + f * T + t] + y[base + (2 * F + f) * T + t]) / 2 / unit
          im[f] = (y[base + (F + f) * T + t] + y[base + (3 * F + f) * T + t]) / 2 / unit
        }
        const z = realIfft(re, im)
        for (let i = 0; i < N; i++) sum[t * HOP + i] += z[i]
      }
      for (let i = 0; i < len; i++) {
        const k = i + N / 2
        // without a window, frames simply add up as often as they overlap
        const over = Math.min(T - 1, Math.floor(k / HOP)) - Math.max(0, Math.floor((k - N) / HOP) + 1) + 1
        const w = Math.min(p > 0 && i < fade ? (i + 0.5) / fade : 1, p < count - 1 && i >= STEP ? (len - i - 0.5) / fade : 1)
        outs[which][a + i] += (sum[k] / over) * dev * w
      }
    })
    res.stems_spec.dispose?.()
    progress((p + 1) / count)
  }
  return outs
}
