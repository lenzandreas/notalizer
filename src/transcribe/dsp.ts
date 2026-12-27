/** Small signal-processing toolbox. */
export function fft(re: Float64Array, im: Float64Array) {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      ;[re[i], re[j]] = [re[j], re[i]]
      ;[im[i], im[j]] = [im[j], im[i]]
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len
    const half = len >> 1
    const wr = Math.cos(ang)
    const wi = Math.sin(ang)
    for (let i = 0; i < n; i += len) {
      let cr = 1
      let ci = 0
      for (let k = 0; k < half; k++) {
        const a = i + k
        const b = a + half
        const xr = re[b] * cr - im[b] * ci
        const xi = re[b] * ci + im[b] * cr
        re[b] = re[a] - xr
        im[b] = im[a] - xi
        re[a] += xr
        im[a] += xi
        const t = cr * wr - ci * wi
        ci = cr * wi + ci * wr
        cr = t
      }
    }
  }
}
/** Spectrum (bins 0..N/2) of N real numbers, through a transform of half the length. */
export function realFft(x: Float64Array): { re: Float64Array; im: Float64Array } {
  const N = x.length
  const H = N / 2
  const a = new Float64Array(H)
  const b = new Float64Array(H)
  for (let i = 0; i < H; i++) {
    a[i] = x[2 * i]
    b[i] = x[2 * i + 1]
  }
  fft(a, b)
  const re = new Float64Array(H + 1)
  const im = new Float64Array(H + 1)
  for (let k = 0; k <= H; k++) {
    const i = k % H
    const j = (H - k) % H
    const er = (a[i] + a[j]) / 2
    const ei = (b[i] - b[j]) / 2
    const or = (b[i] + b[j]) / 2
    const oi = (a[j] - a[i]) / 2
    const c = Math.cos((2 * Math.PI * k) / N)
    const s = -Math.sin((2 * Math.PI * k) / N)
    re[k] = er + or * c - oi * s
    im[k] = ei + or * s + oi * c
  }
  return { re, im }
}
/** The N real numbers of a spectrum with bins 0..N/2. */
export function realIfft(re: Float64Array, im: Float64Array): Float64Array {
  const H = re.length - 1
  const N = 2 * H
  const a = new Float64Array(H)
  const b = new Float64Array(H)
  for (let k = 0; k < H; k++) {
    const j = H - k
    const er = (re[k] + re[j]) / 2
    const ei = (im[k] - im[j]) / 2
    const xr = (re[k] - re[j]) / 2
    const xi = (im[k] + im[j]) / 2
    const c = Math.cos((2 * Math.PI * k) / N)
    const s = Math.sin((2 * Math.PI * k) / N)
    const or = xr * c - xi * s
    const oi = xr * s + xi * c
    // conjugated, because only the forward transform exists
    a[k] = er - oi
    b[k] = -(ei + or)
  }
  fft(a, b)
  const out = new Float64Array(N)
  for (let i = 0; i < H; i++) {
    out[2 * i] = a[i] / H
    out[2 * i + 1] = -b[i] / H
  }
  return out
}
export function hann(n: number) {
  return Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n))
}
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a)
/** Linear-phase low-pass + interpolation resampler for whole rates, good enough for analysis. */
export function resample(x: Float32Array, from: number, to: number): Float32Array {
  if (from === to) return x
  const n = Math.floor((x.length * to) / from)
  const out = new Float32Array(n)
  const cut = Math.min(1, to / from) * 0.95
  const W = Math.ceil(12 / cut)
  // places between two samples repeat, and with them the weights of the samples around
  const step = from / gcd(from, to)
  const phases = to / gcd(from, to)
  const weights: Float64Array[] = []
  for (let i = 0; i < n; i++) {
    const phase = (i * step) % phases
    const h = (weights[phase] ??= Float64Array.from({ length: 2 * W }, (_, j) => {
      const d = j + 1 - W - phase / phases
      const y = Math.PI * d * cut
      return (0.5 + 0.5 * Math.cos((Math.PI * d) / W)) * cut * (y === 0 ? 1 : Math.sin(y) / y)
    }))
    const first = (i * step - phase) / phases + 1 - W
    const end = Math.min(2 * W, x.length - first)
    let s = 0
    for (let j = Math.max(0, -first); j < end; j++) s += x[first + j] * h[j]
    out[i] = s
  }
  return out
}
/** Log-magnitude band flux per hop: [broadband, low-frequency]. */
export function fluxes(x: Float32Array, rate: number, hop: number): { all: Float32Array; low: Float32Array } {
  const N = 1024
  const w = hann(N)
  const T = Math.floor(x.length / hop)
  const edges: number[] = [2]
  while (edges[edges.length - 1] < N / 2 - 1) edges.push(Math.max(edges[edges.length - 1] + 1, Math.min(N / 2, Math.round(edges[edges.length - 1] * 1.19))))
  const B = edges.length - 1
  const lowB = edges.findIndex((e) => (e * rate) / N > 160)
  let prev = new Float64Array(B)
  const all = new Float32Array(T)
  const low = new Float32Array(T)
  const re = new Float64Array(N)
  const im = new Float64Array(N)
  for (let t = 0; t < T; t++) {
    const a = t * hop - N / 2
    for (let i = 0; i < N; i++) {
      const k = a + i
      re[i] = k >= 0 && k < x.length ? x[k] * w[i] : 0
      im[i] = 0
    }
    fft(re, im)
    const cur = new Float64Array(B)
    for (let b = 0; b < B; b++) {
      let e = 0
      for (let k = edges[b]; k < edges[b + 1]; k++) e += re[k] * re[k] + im[k] * im[k]
      cur[b] = Math.log1p(200 * Math.sqrt(e / (edges[b + 1] - edges[b])))
      const d = cur[b] - prev[b]
      if (t && d > 0) {
        all[t] += d / B
        if (b < lowB) low[t] += d / lowB
      }
    }
    prev = cur
  }
  return { all, low }
}
export const median = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y)
  return s.length ? s[s.length >> 1] : 0
}
