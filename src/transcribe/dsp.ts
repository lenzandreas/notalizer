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
export function hann(n: number) {
  return Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n))
}
/** Linear-phase low-pass + interpolation resampler, good enough for analysis. */
export function resample(x: Float32Array, from: number, to: number): Float32Array {
  if (from === to) return x
  const ratio = from / to
  const n = Math.floor(x.length / ratio)
  const out = new Float32Array(n)
  const cut = Math.min(1, to / from) * 0.95
  const W = Math.ceil(12 / cut)
  for (let i = 0; i < n; i++) {
    const c = i * ratio
    const a = Math.max(0, Math.ceil(c - W))
    const b = Math.min(x.length - 1, Math.floor(c + W))
    let s = 0
    for (let k = a; k <= b; k++) {
      const d = k - c
      const w = 0.5 + 0.5 * Math.cos((Math.PI * d) / W)
      const y = Math.PI * d * cut
      s += x[k] * w * cut * (y === 0 ? 1 : Math.sin(y) / y)
    }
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
