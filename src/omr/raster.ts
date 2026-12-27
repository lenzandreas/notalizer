/** Pictures of pages: paper and ink, where the staves are, and how to make them level. */

export interface Bits {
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
  /** The point of the picture that has come to a point of the level page */
  origin(x: number, y: number): [number, number]
}
/** Finds the staves of a picture and turns and bends it until they are level. */
export function levelPage(img: Pixels): Level | undefined {
  const [w, h] = [img.width, img.height]
  let grey = toGrey(img)
  const t = thickness(binarize(grey, w, h))
  const strips = cutStrips(thinLines(grey, w, h, t), w, h, Math.round(w / 50))
  const s = spacing(strips.list)
  if (!s) return
  const tilt = tiltOf(strips, h)
  const turned = Math.abs(tilt) > 0.0006
  if (turned) grey = shear(grey, w, h, tilt)
  const lines = findLines(thinLines(grey, w, h, t), w, h, s)
  if (!lines.length) return
  const flat = straighten(grey, w, h, lines)
  grey = flat.grey
  const thin = thinLines(grey, w, h, t)
  return {
    w,
    h,
    grey,
    s,
    t,
    staves: lines.map((l) => ({ x0: l.x0, x1: l.x1, lines: exact(thin, w, h, l, s) })),
    origin: (x, y) => {
      const sy = flat.from(x, y)
      return turned ? [x - (sy - h / 2) * tilt, sy + (x - w / 2) * tilt] : [x, sy]
    },
  }
}
/** Line heights: the clearest rows near the expected places */
function exact(thin: Float32Array, w: number, h: number, l: Line5, s: number): number[] {
  return [-2, -1, 0, 1, 2].map((k) => {
    const c = l.mid[0] + k * s
    let a = 0
    let n = 0
    for (let y = Math.max(0, Math.round(c - s * 0.3)); y <= Math.min(h - 1, c + s * 0.3); y++) {
      let ink = 0
      for (let x = l.x0; x <= l.x1; x += 3) ink += thin[y * w + x]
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
export function binarize(g: Uint8Array, w: number, h: number): Bits {
  const sum = integral(g, w, h)
  const r = Math.round(w / 30)
  const d = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (g[y * w + x] < meanAround(sum, w, h, x, y, r) * 0.78 - 4) d[y * w + x] = 1
  return { w, h, d }
}
/** The usual thickness of the thinnest strokes */
function thickness({ w, h, d }: Bits): number {
  const n = new Float64Array(82)
  for (let x = 0; x < w; x += 2) {
    let run = 0
    for (let y = 0; y < h; y++) {
      if (d[y * w + x]) run++
      else {
        if (run && run < 80) n[run]++
        run = 0
      }
    }
  }
  const near = (k: number) => n[k - 1] + n[k] + n[k + 1]
  let k = 1
  for (let i = 2; i < 80; i++) if (near(i) > near(k)) k = i
  return Math.max(1, (n[k - 1] * (k - 1) + n[k] * k + n[k + 1] * (k + 1)) / (near(k) || 1))
}
/** The distance after which lines repeat four times, with nothing halfway */
function spacing(list: Float32Array[]): number | undefined {
  const again = Array.from({ length: 330 }, (_, d) => list.reduce((a, r) => {
    for (let y = d; y < r.length; y++) a += r[y] * r[y - d]
    return a
  }, 0))
  const at = (x: number) => again[Math.floor(x)] + (again[Math.floor(x) + 1] - again[Math.floor(x)]) * (x % 1)
  let best = { s: 0, v: 0 }
  for (let s = 6; s < 80; s += 0.1) {
    const v = [1, 2, 3, 4].reduce((a, k) => a + at(k * s) - at((k - 0.5) * s), 0)
    if (v > best.v) best = { s, v }
  }
  if (best.v < again[0] * 0.2) return
  // the longest of these distances tells it most exactly
  const [a, b] = [Math.round(best.s * 3.75), Math.round(best.s * 4.25)]
  const low = Math.min(...again.slice(a, b + 1))
  let sum = 0
  let all = 0
  for (let d = a; d <= b; d++) {
    const v = (again[d] - low) ** 2
    sum += v * d
    all += v
  }
  return all ? sum / all / 4 : best.s
}

/**
 * How much every pixel looks like part of a thin horizontal line: darker than what is just above and just below. Faint lines
 * count in full, heads, beams and letters hardly at all, because they are as dark next to the pixel.
 */
function thinLines(g: Uint8Array, w: number, h: number, t: number): Float32Array {
  const d = Math.ceil(t * 0.75) + 2
  const o = new Float32Array(w * h)
  for (let y = d; y < h - d; y++) for (let x = 0, i = y * w; x < w; x++, i++) o[i] = Math.max(0, Math.min(g[i - d * w], g[i + d * w]) - g[i])
  return o
}
/** The page cut into upright strips: how clearly each row of a strip shows a line, 0..1 */
interface Strips {
  size: number
  list: Float32Array[]
}
function cutStrips(thin: Float32Array, w: number, h: number, size: number): Strips {
  const list = Array.from({ length: Math.floor(w / size) }, (_, k) => {
    const row = new Float32Array(h)
    for (let y = 0; y < h; y++) for (let x = k * size; x < (k + 1) * size; x++) row[y] += thin[y * w + x]
    // ragged lines are spread over neighbouring rows
    return row.map((v, y) => v + (row[y - 1] ?? 0) + (row[y + 1] ?? 0))
  })
  // a staff has five lines, so the fifth clearest row of a strip is one; the typical strip sets the measure
  const fifth = list.map((r) => {
    const peaks = Array.from(r).filter((v, y) => v > 0 && v >= (r[y - 1] ?? 0) && v > (r[y + 1] ?? 0) && v >= (r[y - 2] ?? 0) && v > (r[y + 2] ?? 0))
    return peaks.sort((a, b) => b - a)[4] ?? 0
  })
  const full = median(fifth.filter((v) => v > 0)) || 1
  return { size, list: list.map((r) => r.map((v) => Math.min(1, v / full))) }
}
/** The slope at which the lines of all strips add up best */
function tiltOf({ size, list }: Strips, h: number): number {
  const sharpness = (k: number) => {
    let all = 0
    for (let y = 0; y < h; y += 1) {
      let row = 0
      for (let i = 0; i < list.length; i++) row += list[i][Math.round(y + k * (i - list.length / 2) * size)] ?? 0
      all += row * row
    }
    return all
  }
  const best = (from: number, to: number, step: number) => {
    let top = { k: 0, v: 0 }
    for (let k = from; k <= to; k += step) {
      const v = sharpness(k)
      if (v > top.v) top = { k, v }
    }
    return top.k
  }
  const rough = best(-0.05, 0.05, 0.002)
  return best(rough - 0.002, rough + 0.002, 0.0004)
}
/** Staves are at least this many spaces apart, from middle to middle. What is closer are the ledger lines of high and low notes. */
const APART = 6.2
/** Share of a staff in which its lines must be seen, as notes hide some */
const SEEN = 0.75
/**
 * Finds staves by the comb of five lines at equal distances. Notes may hide the lines of a strip, so each staff is followed
 * along the path that shows the comb best in all strips together.
 */
function findLines(thin: Float32Array, w: number, h: number, s: number): Line5[] {
  const { size, list } = cutStrips(thin, w, h, Math.max(8, Math.round(s * 3)))
  const teeth = [-2, -1, 0, 1, 2].map((k) => ({ at: k * s, play: 1 + Math.round(Math.abs(k) * s * 0.03) }))
  const gaps = teeth.slice(1).map((q) => ({ ...q, at: q.at - s / 2 }))
  const combs = list.map((r) =>
    Float32Array.from({ length: h }, (_, y) => {
      const mean = (places: typeof teeth) =>
        places.reduce((a, { at, play }) => {
          const c = Math.round(y + at)
          let top = 0
          for (let q = c - play; q <= c + play; q++) if (r[q] > top) top = r[q]
          return a + Math.min(0.8, top)
        }, 0) / places.length
      const on = mean(teeth)
      // grain and letters are as dark between the lines as on them
      return on > 0.1 ? on - mean(gaps) : 0
    }),
  )
  // a level page may still be bent by this much
  const bend = Math.round(s * 0.9)
  const total = new Float32Array(h)
  for (const c of combs) for (let y = 0; y < h; y++) total[y] += Math.max(...c.subarray(Math.max(0, y - (bend >> 1)), y + (bend >> 1) + 1))
  const out: Line5[] = []
  const rows = Array.from(total, (v, y) => ({ v, y })).filter((q) => q.v * size > s * 2.5 && q.y > 2 * s && q.y < h - 2 * s).sort((p, q) => q.v - p.v)
  const taken: number[] = []
  for (const { y } of rows) {
    if (taken.some((q) => Math.abs(q - y) < s * APART)) continue
    taken.push(y)
    const path = follow(combs, y, bend, Math.max(1, Math.round(s * 0.1)))
    const height = (x: number) => {
      const p = Math.max(0, Math.min(path.length - 1, x / size - 0.5))
      const i = Math.floor(p)
      return path[i] + ((path[i + 1] ?? path[i]) - path[i]) * (p - i)
    }
    const shown = path.map((q, i) => combs[i][q])
    // a staff ends where nothing of it shows for a while, for example before a coda
    let from = -1
    let last = -1
    let blank = 0
    const add = () => {
      if (from < 0) return
      const e = ends(thin, w, s, height, from * size, (last + 1) * size)
      // chord diagrams side by side show lines only here and there
      const seen = shown.slice(from, last + 1).filter((v) => v > 0.25).length / (last + 1 - from)
      if (e.x1 - e.x0 >= s * 10 && seen > SEEN) out.push({ ...e, mid: Float32Array.from({ length: w }, (_, x) => height(x)) })
    }
    shown.forEach((v, i) => {
      if (v < 0.06) blank++
      if (v < 0.25) return
      if (from >= 0 && blank > 3) {
        add()
        from = i
      }
      if (from < 0) from = i
      last = i
      blank = 0
    })
    add()
  }
  // found later means seen less clearly: what crosses a clearer staff is not one, nor are short examples in the middle of a line
  const margin = median(out.map((l) => l.x0))
  const widest = Math.max(...out.map((l) => l.x1 - l.x0))
  const real = out.filter((l, i) => !(l.x1 - l.x0 < widest * 0.5 && l.x0 > margin + widest * 0.1 && !out.some((o) => o !== l && o.x1 < l.x0 && Math.abs(o.mid[o.x1] - l.mid[l.x0]) < s)) && !out.slice(0, i).some((o) => Math.min(o.x1, l.x1) > Math.max(o.x0, l.x0) && Math.abs(o.mid[(Math.max(o.x0, l.x0) + Math.min(o.x1, l.x1)) >> 1] - l.mid[(Math.max(o.x0, l.x0) + Math.min(o.x1, l.x1)) >> 1]) < s * APART))
  return real.sort((p, q) => p.mid[p.x0] - q.mid[q.x0] || p.x0 - q.x0)
}
/** The best way through all strips that starts near a row and never jumps */
function follow(combs: Float32Array[], y: number, bend: number, jump: number): number[] {
  const n = 2 * bend + 1
  let sum = new Float32Array(n)
  const back: Int16Array[] = []
  for (const c of combs) {
    const next = new Float32Array(n)
    const from = new Int16Array(n)
    for (let i = 0; i < n; i++) {
      let top = -Infinity
      for (let k = Math.max(0, i - jump); k <= Math.min(n - 1, i + jump); k++) {
        const v = sum[k] - Math.abs(k - i) * 0.02
        if (v > top) [top, from[i]] = [v, k]
      }
      next[i] = top + (c[y - bend + i] ?? 0)
    }
    sum = next
    back.push(from)
  }
  let i = sum.indexOf(Math.max(...sum))
  const path: number[] = []
  for (let k = combs.length - 1; k >= 0; k--) {
    path[k] = Math.max(0, y - bend + i)
    i = back[k][i]
  }
  return path
}
/** The exact ends of a staff: as far as at least three of its lines go on */
function ends(thin: Float32Array, w: number, s: number, height: (x: number) => number, x0: number, x1: number): { x0: number; x1: number } {
  const step = Math.max(3, Math.round(s / 4))
  const play = Math.max(1, Math.round(s * 0.15))
  const lines = (x: number) =>
    [-2, -1, 0, 1, 2].map((k) => {
      let sum = 0
      for (let i = 0; i < step; i++) {
        const c = Math.round(height(x + i) + k * s)
        let top = 0
        for (let y = c - play; y <= c + play; y++) top = Math.max(top, thin[y * w + x + i] || 0)
        sum += top
      }
      return sum / step
    })
  x0 = Math.max(0, x0)
  x1 = Math.min(w - 1, x1)
  // the usual strength of these lines
  const usual = median(Array.from({ length: 40 }, (_, i) => median(lines(Math.floor(x0 + ((x1 - step - x0) * i) / 40)))))
  const on = (x: number) => lines(x).filter((v) => v > usual * 0.4).length >= 3
  while (x0 < x1 && !on(x0)) x0 += step
  while (x1 > x0 && !on(x1 - step)) x1 -= step
  // a clef may hide the lines for a little way
  const REACH = Math.round((s * 2.5) / step)
  for (let i = 1; i <= REACH && x0 >= i * step; i++) if (on(x0 - i * step)) [x0, i] = [x0 - i * step, 0]
  for (let i = 0; i < REACH && x1 + (i + 1) * step < w; i++) if (on(x1 + i * step)) [x1, i] = [x1 + (i + 1) * step, -1]
  return { x0, x1 }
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
function straighten(g: Uint8Array, w: number, h: number, lines: Line5[]): { grey: Uint8Array; from: (x: number, y: number) => number } {
  const level = lines.map((l) => median(Array.from(l.mid.subarray(l.x0, l.x1 + 1)).filter((_, i) => i % 8 === 0)))
  const mids = lines.map((l) => l.mid.slice())
  /** The height a point comes from; `k` is the last staff that is not below it */
  const source = (x: number, y: number, k: number) => {
    const [i, j] = y < level[k] ? [Math.max(0, k - 1), k] : [k, Math.min(lines.length - 1, k + 1)]
    const f = i === j ? 0 : Math.max(0, Math.min(1, (y - level[i]) / (level[j] - level[i] || 1)))
    return y + (mids[i][x] - level[i]) * (1 - f) + (mids[j][x] - level[j]) * f
  }
  const next = (y: number, k: number) => {
    while (k + 1 < lines.length && y > (level[k] + level[k + 1]) / 2) k++
    return k
  }
  const o = new Uint8Array(w * h).fill(255)
  for (let x = 0; x < w; x++) {
    let k = 0
    for (let y = 0; y < h; y++) {
      k = next(y, k)
      const sy = source(x, y, k)
      const y0 = Math.floor(sy)
      if (y0 < 0 || y0 + 1 >= h) continue
      o[y * w + x] = g[y0 * w + x] * (1 - sy + y0) + g[(y0 + 1) * w + x] * (sy - y0)
    }
  }
  lines.forEach((l, i) => l.mid.fill(level[i]))
  return { grey: o, from: (x, y) => source(Math.max(0, Math.min(w - 1, Math.round(x))), y, next(y, 0)) }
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

