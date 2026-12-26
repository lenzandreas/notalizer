/** Pictures of pages: paper and ink, where the staves are, and how to make them level. */

interface Bits {
  w: number
  h: number
  /** 1 = ink */
  d: Uint8Array
}
export interface Pixels {
  width: number
  height: number
  data: ArrayLike<number>
}
interface Line5 {
  x0: number
  x1: number
  /** Height of the middle line for every column */
  mid: Float32Array
}

/** A page with level staves */
export interface Level {
  w: number
  h: number
  /** 0 = black, 255 = white */
  grey: Uint8Array
  /** Distance from line to line and thickness of the lines */
  s: number
  t: number
  staves: { x0: number; x1: number; lines: number[] }[]
}
/** Finds the staves of a picture and turns and bends it until they are level. */
export function levelPage(img: Pixels): Level | undefined {
  let grey = toGrey(img)
  let bits = binarize(grey, img.width, img.height)
  let m = metrics(bits)
  if (!m) return
  let lines = findLines(bits, m)
  if (!lines.length) return
  const tilt = median(lines.map((l) => (l.mid[l.x1 - 2] - l.mid[l.x0 + 2]) / (l.x1 - l.x0 - 4)))
  if (Math.abs(tilt) > 0.0015) {
    grey = shear(grey, bits.w, bits.h, tilt)
    bits = binarize(grey, bits.w, bits.h)
    m = metrics(bits) ?? m
    lines = findLines(bits, m)
    if (!lines.length) return
  }
  grey = straighten(grey, bits.w, bits.h, lines)
  bits = binarize(grey, bits.w, bits.h)
  return { w: bits.w, h: bits.h, grey, ...m, staves: lines.map((l) => ({ x0: l.x0, x1: l.x1, lines: exact(bits, l, m!.s) })) }
}
/** Line heights: the darkest rows near the expected places */
function exact(b: Bits, l: Line5, s: number): number[] {
  return [-2, -1, 0, 1, 2].map((k) => {
    const c = l.mid[0] + k * s
    let a = 0
    let n = 0
    for (let y = Math.max(0, Math.round(c - s * 0.3)); y <= Math.min(b.h - 1, c + s * 0.3); y++) {
      let ink = 0
      for (let x = l.x0; x <= l.x1; x += 3) ink += b.d[y * b.w + x]
      a += ink ** 2 * y
      n += ink ** 2
    }
    return n ? a / n : c
  })
}

function toGrey({ width: w, height: h, data }: Pixels): Uint8Array {
  const g = new Uint8Array(w * h)
  if (data.length === w * h) return Uint8Array.from(data)
  for (let i = 0; i < g.length; i++) g[i] = (data[4 * i] * 77 + data[4 * i + 1] * 150 + data[4 * i + 2] * 29) >> 8
  return g
}
/** Ink is what is clearly darker than its surroundings, so shadows do not matter. */
function binarize(g: Uint8Array, w: number, h: number): Bits {
  const sum = integral(g, w, h)
  const r = Math.round(w / 30)
  const d = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (g[y * w + x] < meanAround(sum, w, h, x, y, r) * 0.78 - 4) d[y * w + x] = 1
  return { w, h, d }
}
interface Metrics {
  /** Line thickness and distance from line to line, in pixels */
  t: number
  s: number
}
function metrics(b: Bits): Metrics | undefined {
  const black = new Float64Array(80)
  const both = new Float64Array(200)
  for (let x = 0; x < b.w; x += 2) {
    let run = 0
    let ink = 0
    let last = 0
    for (let y = 0; y < b.h; y++) {
      const v = b.d[y * b.w + x]
      if (v === last) {
        run++
        continue
      }
      if (last) {
        if (run < 80) black[run]++
        ink = run
      } else if (ink && ink < 12 && run + ink < 200) both[run + ink]++
      run = 1
      last = v
    }
  }
  const peak = (h: Float64Array, from: number) => {
    let k = from
    for (let i = from; i < h.length - 1; i++) if (h[i - 1] + h[i] + h[i + 1] > h[k - 1] + h[k] + h[k + 1]) k = i
    const n = h[k - 1] + h[k] + h[k + 1]
    return { v: (h[k - 1] * (k - 1) + h[k] * k + h[k + 1] * (k + 1)) / (n || 1), n }
  }
  const s = peak(both, 6)
  if (s.n < 200) return
  return { s: s.v, t: Math.max(1, peak(black, 1).v) }
}

/** Follows groups of five equidistant lines across the page. */
function findLines(b: Bits, { s, t }: Metrics): Line5[] {
  const max = t * 1.8 + 1.5
  const step = Math.max(2, Math.round(s / 4))
  const tracks: { pts: [number, number][]; y: number; x: number }[] = []
  for (let x = 0; x < b.w; x += step) {
    const ys: number[] = []
    let y = 0
    while (y < b.h) {
      if (!b.d[y * b.w + x]) {
        y++
        continue
      }
      const a = y
      while (y < b.h && b.d[y * b.w + x]) y++
      if (y - a <= max) ys.push((a + y - 1) / 2)
    }
    const hit = (v: number) => ys.some((q) => Math.abs(q - v) < 1.2 + s * 0.05)
    for (let i = 0; i < ys.length; i++) {
      const y0 = ys[i]
      // five in a row, with nothing at the sixth place above or below
      let n = 1
      let last = y0
      const list = [y0]
      while (n < 6) {
        const nx = ys.find((q) => Math.abs(q - last - s) < 1.2 + s * 0.08)
        if (nx === undefined) break
        list.push((last = nx))
        n++
      }
      if (n !== 5 || hit(y0 - s)) continue
      const mid = list.reduce((a, q) => a + q, 0) / 5
      const tr = tracks.find((q) => Math.abs(q.y - mid) < 1.5 + (x - q.x) * 0.03 && x - q.x < s * 30)
      if (tr) {
        tr.pts.push([x, mid])
        tr.y = mid
        tr.x = x
      } else tracks.push({ pts: [[x, mid]], y: mid, x })
    }
  }
  const out: Line5[] = []
  for (const tr of tracks.filter((q) => q.x - q.pts[0][0] > s * 8 && q.pts.length > ((q.x - q.pts[0][0]) / step) * 0.33).sort((a, c) => a.y - c.y)) {
    const p = tr.pts.map((q, i) => [q[0], median(tr.pts.slice(Math.max(0, i - 4), i + 5).map((v) => v[1]))])
    const mid = new Float32Array(b.w)
    let k = 0
    for (let x = 0; x < b.w; x++) {
      while (k + 2 < p.length && p[k + 1][0] < x) k++
      const [xa, ya] = p[k]
      const [xb, yb] = p[Math.min(k + 1, p.length - 1)]
      mid[x] = x <= xa ? ya : x >= xb ? yb : ya + ((yb - ya) * (x - xa)) / (xb - xa)
    }
    // the ends: as far as the lines go on
    const on = (x: number) => [-2, -1, 0, 1, 2].filter((i) => [-1, 0, 1].some((d) => b.d[Math.round(mid[x] + i * s + d) * b.w + x])).length >= 4
    let x0 = p[0][0]
    let x1 = p[p.length - 1][0]
    while (x0 > 0 && on(x0 - 1)) x0--
    while (x1 < b.w - 1 && on(x1 + 1)) x1++
    const twin = out.find((o) => Math.abs(o.mid[Math.min(x1, Math.max(x0, o.x0))] - mid[Math.min(x1, Math.max(x0, o.x0))]) < s && Math.min(o.x1, x1) - Math.max(o.x0, x0) > -s * 4)
    if (twin) {
      twin.x0 = Math.min(twin.x0, x0)
      twin.x1 = Math.max(twin.x1, x1)
    } else out.push({ x0, x1, mid })
  }
  return out
}
function shear(g: Uint8Array, w: number, h: number, k: number): Uint8Array {
  // small rotations are two shears
  const o = new Uint8Array(w * h).fill(255)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const sx = x - (y - h / 2) * k
      const sy = y + (x - w / 2) * k
      const x0 = Math.floor(sx)
      const y0 = Math.floor(sy)
      if (x0 < 0 || y0 < 0 || x0 + 1 >= w || y0 + 1 >= h) continue
      const fx = sx - x0
      const fy = sy - y0
      const i = y0 * w + x0
      o[y * w + x] = (g[i] * (1 - fx) + g[i + 1] * fx) * (1 - fy) + (g[i + w] * (1 - fx) + g[i + w + 1] * fx) * fy
    }
  return o
}
/** Moves every column so that the staves become level. */
function straighten(g: Uint8Array, w: number, h: number, lines: Line5[]): Uint8Array {
  const level = lines.map((l) => median(Array.from(l.mid.subarray(l.x0, l.x1 + 1)).filter((_, i) => i % 8 === 0)))
  const o = new Uint8Array(w * h).fill(255)
  for (let x = 0; x < w; x++) {
    let k = 0
    for (let y = 0; y < h; y++) {
      while (k + 1 < lines.length && y > (level[k] + level[k + 1]) / 2) k++
      const [i, j] = y < level[k] ? [Math.max(0, k - 1), k] : [k, Math.min(lines.length - 1, k + 1)]
      const f = i === j ? 0 : Math.max(0, Math.min(1, (y - level[i]) / (level[j] - level[i] || 1)))
      const sy = y + (lines[i].mid[x] - level[i]) * (1 - f) + (lines[j].mid[x] - level[j]) * f
      const y0 = Math.floor(sy)
      if (y0 < 0 || y0 + 1 >= h) continue
      o[y * w + x] = g[y0 * w + x] * (1 - sy + y0) + g[(y0 + 1) * w + x] * (sy - y0)
    }
  }
  lines.forEach((l, i) => l.mid.fill(level[i]))
  return o
}
/** How much darker than the paper around it every pixel is, in a picture of another size */
export function inkOf({ w, h, grey }: Level, k: number): { w: number; h: number; d: Float32Array } {
  const [W, H] = [Math.round(w * k), Math.round(h * k)]
  const small = resize(grey, w, h, W, H)
  const sum = integral(small, W, H)
  const d = new Float32Array(W * H)
  const r = 40
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const paper = meanAround(sum, W, H, x, y, r)
      d[y * W + x] = Math.max(0, Math.min(1, (paper * 0.95 - small[y * W + x]) / (paper * 0.6 + 1)))
    }
  return { w: W, h: H, d }
}
/** Averages pixels when shrinking and blends them when enlarging, first along the rows, then along the columns. */
function resize(g: ArrayLike<number>, w: number, h: number, W: number, H: number): Float32Array {
  const weights = (n: number, N: number) =>
    Array.from({ length: N }, (_, i) => {
      const at = ((i + 0.5) * n) / N
      const half = Math.max(1, n / N) / 2
      const list: [number, number][] = []
      let all = 0
      for (let k = Math.max(0, Math.floor(at - half)); k < Math.min(n, at + half); k++) {
        const v = Math.min(k + 1, at + half) - Math.max(k, at - half)
        if (v > 0) list.push([k, v])
        all += Math.max(0, v)
      }
      return list.map(([k, v]): [number, number] => [k, v / all])
    })
  const cols = weights(w, W)
  const rows = weights(h, H)
  const mid = new Float32Array(W * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < W; x++) for (const [k, v] of cols[x]) mid[y * W + x] += g[y * w + k] * v
  const out = new Float32Array(W * H)
  for (let y = 0; y < H; y++) for (const [k, v] of rows[y]) for (let x = 0; x < W; x++) out[y * W + x] += mid[k * W + x] * v
  return out
}
/** Sums of all pixels above and to the left, which give the mean of any rectangle at once */
function integral(g: ArrayLike<number>, w: number, h: number): Float64Array {
  const W = w + 1
  const sum = new Float64Array(W * (h + 1))
  for (let y = 0; y < h; y++) {
    let row = 0
    for (let x = 0; x < w; x++) {
      row += g[y * w + x]
      sum[(y + 1) * W + x + 1] = sum[y * W + x + 1] + row
    }
  }
  return sum
}
function meanAround(sum: Float64Array, w: number, h: number, x: number, y: number, r: number): number {
  const W = w + 1
  const [x0, x1, y0, y1] = [Math.max(0, x - r), Math.min(w, x + r + 1), Math.max(0, y - r), Math.min(h, y + r + 1)]
  return (sum[y1 * W + x1] - sum[y0 * W + x1] - sum[y1 * W + x0] + sum[y0 * W + x0]) / ((y1 - y0) * (x1 - x0))
}
const median = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1] ?? 0

