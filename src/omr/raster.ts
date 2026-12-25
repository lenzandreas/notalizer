/** Finds lines and shapes in a scanned page. The result has the same form as the drawing of a PDF. */
import type { Blob, PageArt, Segment } from './page'
import { GRID, type Matcher } from './shape'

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
/** One connected piece of ink. */
interface Piece {
  x0: number
  y0: number
  x1: number
  y1: number
  /** Pixel indices */
  px: number[]
  /** Known from its surroundings */
  cls?: string
}
interface Line5 {
  x0: number
  x1: number
  /** Height of the middle line for every column */
  mid: Float32Array
}

export function readBitmap(img: Pixels, matcher: Matcher): PageArt | undefined {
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
  bits = straighten(bits, lines)
  return extract(bits, lines, m, matcher)
}

function toGrey({ width: w, height: h, data }: Pixels): Uint8Array {
  const g = new Uint8Array(w * h)
  if (data.length === w * h) return Uint8Array.from(data)
  for (let i = 0; i < g.length; i++) g[i] = (data[4 * i] * 77 + data[4 * i + 1] * 150 + data[4 * i + 2] * 29) >> 8
  return g
}
/** Ink is what is clearly darker than its surroundings, so shadows do not matter. */
function binarize(g: Uint8Array, w: number, h: number): Bits {
  const W = w + 1
  const sum = new Float64Array(W * (h + 1))
  for (let y = 0; y < h; y++) {
    let row = 0
    for (let x = 0; x < w; x++) {
      row += g[y * w + x]
      sum[(y + 1) * W + x + 1] = sum[y * W + x + 1] + row
    }
  }
  const r = Math.round(w / 30)
  const d = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r)
    const y1 = Math.min(h, y + r)
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r)
      const x1 = Math.min(w, x + r)
      const mean = (sum[y1 * W + x1] - sum[y0 * W + x1] - sum[y1 * W + x0] + sum[y0 * W + x0]) / ((y1 - y0) * (x1 - x0))
      if (g[y * w + x] < mean * 0.78 - 4) d[y * w + x] = 1
    }
  }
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
function straighten(b: Bits, lines: Line5[]): Bits {
  const level = lines.map((l) => median(Array.from(l.mid.subarray(l.x0, l.x1 + 1)).filter((_, i) => i % 8 === 0)))
  const d = new Uint8Array(b.w * b.h)
  for (let x = 0; x < b.w; x++) {
    let k = 0
    for (let y = 0; y < b.h; y++) {
      while (k + 1 < lines.length && y > (level[k] + level[k + 1]) / 2) k++
      const [i, j] = y < level[k] ? [Math.max(0, k - 1), k] : [k, Math.min(lines.length - 1, k + 1)]
      const f = i === j ? 0 : Math.max(0, Math.min(1, (y - level[i]) / (level[j] - level[i] || 1)))
      const off = (lines[i].mid[x] - level[i]) * (1 - f) + (lines[j].mid[x] - level[j]) * f
      const sy = Math.round(y + off)
      if (sy >= 0 && sy < b.h) d[y * b.w + x] = b.d[sy * b.w + x]
    }
  }
  lines.forEach((l, i) => l.mid.fill(level[i]))
  return { ...b, d }
}
const median = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1] ?? 0

function extract(b: Bits, staves: Line5[], { s, t }: Metrics, matcher: Matcher): PageArt {
  const { w, h } = b
  const src = b.d
  const d = new Uint8Array(src)
  const art: PageArt = { width: w, height: h, h: [], v: [], slants: [], blobs: [], words: [], raster: true }
  const thin = Math.max(t + 1.2, t * 1.35)
  const run = (x: number, y: number): [number, number] | undefined => {
    if (!src[y * w + x]) return
    let a = y
    let z = y
    while (a > 0 && src[(a - 1) * w + x]) a--
    while (z < h - 1 && src[(z + 1) * w + x]) z++
    return [a, z]
  }
  // ledger lines are thicker than staff lines
  const heavy = t * 1.9 + 1.5
  const wipe = (x: number, y: number, max = thin) => {
    // the line may be a pixel off
    for (const dy of [0, -1, 1, -2, 2]) {
      const r = run(x, Math.round(y) + dy)
      if (!r) continue
      const n = r[1] - r[0] + 1
      if (n <= max) for (let q = r[0]; q <= r[1]; q++) d[q * w + x] = 0
      return n
    }
    return 0
  }
  // exact line heights: the darkest rows near the expected places
  for (const st of staves) {
    const ink = (y: number) => {
      let n = 0
      for (let x = st.x0; x <= st.x1; x += 3) n += src[y * w + x]
      return n
    }
    const at = [-2, -1, 0, 1, 2].map((k) => {
      const c = st.mid[0] + k * s
      let a = 0
      let n = 0
      for (let y = Math.max(0, Math.round(c - s * 0.3)); y <= Math.min(h - 1, c + s * 0.3); y++) {
        const v = ink(y) ** 2
        a += v * y
        n += v
      }
      return n ? a / n : c
    })
    for (const y of at) {
      art.h.push({ x0: st.x0, x1: st.x1, y0: y, y1: y, w: t })
      const [x0, x1] = [Math.max(0, st.x0 - 2), Math.min(w - 1, st.x1 + 2)]
      const size = new Int16Array(x1 - x0 + 1)
      for (let x = x0; x <= x1; x++) size[x - x0] = wipe(x, y, 0)
      // the thickness changes along the line, above all in enlarged pictures
      const reach = Math.round(s * 3)
      const count = new Int32Array(Math.ceil(heavy) + 1)
      let all = 0
      const note = (i: number, by: number) => {
        if (i < 0 || i >= size.length || !size[i] || size[i] > heavy) return
        count[size[i]] += by
        all += by
      }
      for (let i = 0; i < reach; i++) note(i, 1)
      for (let x = x0; x <= x1; x++) {
        note(x - x0 + reach, 1)
        note(x - x0 - reach - 1, -1)
        let usual = 0
        for (let n = 0; usual < count.length - 1 && n * 2 < all; ) n += count[++usual]
        const most = Math.min(heavy, Math.max(thin, usual + 1))
        if (size[x - x0] <= most) wipe(x, y, most)
      }
    }
    // ledger lines
    const spaces = (at[4] - at[0]) / 4
    for (const dir of [-1, 1])
      for (let k = 1; k < 9; k++) {
        const y = Math.round(dir < 0 ? at[0] - k * spaces : at[4] + k * spaces)
        if (y < 2 || y > h - 3) break
        let x = st.x0
        while (x <= st.x1) {
          const solid = (q: number) => src[y * w + q] || src[(y - 1) * w + q] || src[(y + 1) * w + q]
          if (!solid(x)) {
            x++
            continue
          }
          const a = x
          while (x <= st.x1 && solid(x)) x++
          const len = x - a
          if (len < s * 1.35 || len > s * 5.5) continue
          const flat = Array.from({ length: len }, (_, i) => i + a).filter((q) => {
            const r = run(q, y) ?? run(q, y - 1) ?? run(q, y + 1)
            return r && r[1] - r[0] + 1 <= heavy
          })
          // both ends stick out of the note head, or the head sits above or below it
          if (flat.length < s * 0.25) continue
          art.h.push({ x0: a, x1: x, y0: y, y1: y, w: t })
          flat.forEach((q) => wipe(q, y, heavy))
        }
      }
  }
  // what is left falls apart into pieces
  const gridOfPiece = (p: Piece) => {
    const g = new Float32Array(GRID * GRID)
    const cw = p.x1 - p.x0
    const ch = p.y1 - p.y0
    for (const i of p.px) {
      // spread the pixel over the cells it covers
      const x = i % w
      const y = (i / w) | 0
      const xa = ((x - p.x0) / cw) * GRID
      const xb = ((x + 1 - p.x0) / cw) * GRID
      const ya = ((y - p.y0) / ch) * GRID
      const yb = ((y + 1 - p.y0) / ch) * GRID
      for (let r = Math.floor(ya); r < yb && r < GRID; r++)
        for (let c = Math.floor(xa); c < xb && c < GRID; c++) g[r * GRID + c] += Math.max(0, Math.min(yb, r + 1) - Math.max(ya, r)) * Math.max(0, Math.min(xb, c + 1) - Math.max(xa, c))
    }
    return g
  }
  const done: Piece[] = []
  const add = (p: Piece) => done.push(p)
  const emit = (p: Piece) => {
    let g: Float32Array | undefined
    art.blobs.push({ x0: p.x0, y0: p.y0, x1: p.x1, y1: p.y1, curved: true, cls: p.cls, grid: () => (g ??= gridOfPiece(p)) } satisfies Blob)
  }
  const size = (p: Piece): [number, number] => [(p.x1 - p.x0) / s, (p.y1 - p.y0) / s]
  const odd: Piece[] = []
  const meters: Piece[] = []
  const clefs: Piece[] = []
  const whole = heal(pieces(d, w, h), w, s, t)
  for (const p of whole) {
    if (!p.px.length) continue
    const [pw, ph] = size(p)
    if (pw < 0.12 && ph < 0.12) continue
    if (pw > 45 || (pw > 8 && ph > 8)) continue
    if (pw < 0.45 && ph > 2.6) {
      art.v.push(line(p))
      continue
    }
    if (ph < 0.3 && pw > 0.35 && pw / ph > 2) {
      art.h.push({ x0: p.x0, x1: p.x1, y0: (p.y0 + p.y1) / 2, y1: (p.y0 + p.y1) / 2, w: p.y1 - p.y0 })
      continue
    }
    // the two figures of a time signature touch in the middle
    const st = ph > 3.4 && ph < 4.6 && pw > 0.9 && pw < 3.6 && staves.find((l) => Math.abs((p.y0 + p.y1) / 2 - l.mid[0]) < s * 0.4)
    if (st) {
      // matched with the staff lines left in, because they hide parts of the figures
      const mid = Math.round(st.mid[0])
      const cut = (y0: number, y1: number): Piece => {
        const px: number[] = []
        for (let y = y0; y < y1; y++) for (let x = p.x0; x < p.x1; x++) if (src[y * w + x]) px.push(y * w + x)
        return { x0: p.x0, x1: p.x1, y0, y1, px }
      }
      const halves = [cut(Math.round(mid - 2 * s), mid), cut(mid, Math.round(mid + 2 * s))]
      if (halves.every((q) => (matcher.match(gridOfPiece(q), ...size(q), (c) => /^d\d/.test(c))?.cost ?? 1) < 0.27)) {
        halves.forEach(add)
        meters.push(...halves)
        continue
      }
    }
    if (pw > 1.4 && ph > 2.2 && ph < 9 && (matcher.match(gridOfPiece(p), pw, ph, (c) => c.includes('clef'))?.cost ?? 1) < (staves.some((l) => p.x0 < l.x0 + s * 4 && p.x0 > l.x0 - s && Math.abs((p.y0 + p.y1) / 2 - l.mid[0]) < s * 4) ? 0.24 : 0.12)) {
      add(p)
      continue
    }
    if (pw > 1.4 && pw < 2.6 && ph > 2.2 && ph < 3.8) {
      const dots = whole.filter((q) => q.px.length && q.x0 >= p.x1 - 2 && q.x0 < p.x1 + s && q.x1 - q.x0 < s * 0.6 && q.y1 - q.y0 < s * 0.6 && q.y0 > p.y0 && q.y1 < p.y1)
      const all = dots.length === 2 && box([p, ...dots].flatMap((q) => q.px), w)
      if (all && (matcher.match(gridOfPiece(all), ...size(all), (c) => c === 'fclef')?.cost ?? 1) < 0.3) {
        add(all)
        clefs.push(all)
        continue
      }
    }
    // the percussion clef is two thick strokes
    const two = ph > 1.6 && ph < 2.4 && pw > 0.25 && pw < 0.9 && p.px.length > (p.x1 - p.x0) * (p.y1 - p.y0) * 0.85 && whole.find((q) => q.x0 > p.x1 && q.x0 - p.x1 < s && Math.abs(q.y0 - p.y0) < 3 && Math.abs(q.y1 - p.y1) < 3)
    if (two) {
      add(box(p.px.concat(two.px), w))
      two.px = []
      continue
    }
    const m = matcher.match(gridOfPiece(p), pw, ph, (c) => !/^d\d|^[pmfsz]+$|trill|^t\d/.test(c))
    if (m && m.cost < 0.15 && !(m.cls === 'half' && ph > 1.4)) {
      add(p)
      continue
    }
    for (const q of withoutStems(p, w, s, art.v)) {
      const [qw, qh] = size(q)
      if (q.px.length < s * s * 0.05 || (qw < 0.2 && qh < 0.2)) continue
      for (const r of splitHeads(q, w, s)) (matcher.match(gridOfPiece(r), ...size(r))?.cost ?? 1) < 0.24 ? add(r) : odd.push(r)
    }
  }
  // hollow notes between two lines lose their top and bottom with them; look again with the lines in place
  const used = new Set<Piece>()
  odd.sort((a, c) => a.x0 - c.x0)
  odd.forEach((a, i) => {
    if (used.has(a)) return
    for (const c of [undefined, ...odd.slice(i + 1).filter((q) => q.x0 < a.x0 + s * 2)]) {
      const x0 = a.x0
      const x1 = Math.max(a.x1, c?.x1 ?? 0)
      const y = (Math.min(a.y0, c?.y0 ?? Infinity) + Math.max(a.y1, c?.y1 ?? 0)) / 2
      if (x1 - x0 < s * 1.05 || x1 - x0 > s * 2.1 || (c && (used.has(c) || Math.abs(c.y0 + c.y1 - a.y0 - a.y1) > s))) continue
      const top = art.h.filter((l) => l.x0 < x1 && l.x1 > x0 && Math.abs(l.y0 - y) < s * 0.75).map((l) => l.y0)
      if (top.length < 2) continue
      const [y0, y1] = [Math.round(Math.min(...top)), Math.round(Math.max(...top)) + 1]
      if (y1 - y0 > s * 1.3) continue
      const px: number[] = []
      for (let yy = y0; yy < y1; yy++) for (let x = x0; x < x1; x++) if (src[yy * w + x]) px.push(yy * w + x)
      const p = { x0, x1, y0, y1, px }
      const m = matcher.match(gridOfPiece(p), ...size(p), (k) => k === 'whole' || k === 'half')
      if (!m || m.cost > 0.24) continue
      used.add(a)
      if (c) used.add(c)
      add(p)
      return
    }
  })
  // notes with bits of staff line sticking to them: look for the shape of a head inside
  for (const p of odd) {
    const [pw, ph] = size(p)
    if (used.has(p) || pw < 0.9 || pw > 3 || ph < 0.7 || ph > 4 || !art.v.some((v) => v.y1 - v.y0 > s * 1.8 && v.x0 > p.x0 - 3 && v.x0 < p.x1 + 3 && v.y1 > p.y0 && v.y0 < p.y1)) continue
    const own = new Set(p.px)
    let best: { q: Piece; cost: number } | undefined
    const [bw, bh] = [Math.round(s * 1.2), Math.round(s)]
    for (let y0 = p.y0 - 2; y0 <= p.y1 - bh + 2; y0 += 2)
      for (let x0 = p.x0 - 2; x0 <= p.x1 - bw + 2; x0 += 2) {
        const px: number[] = []
        for (let y = y0; y < y0 + bh; y++) for (let x = x0; x < x0 + bw; x++) if (own.has(y * w + x) || (src[y * w + x] && y > y0 + bh * 0.2 && y < y0 + bh * 0.8)) px.push(y * w + x)
        if (px.length < bw * bh * 0.5) continue
        const q = { x0, x1: x0 + bw, y0, y1: y0 + bh, px }
        const m = matcher.match(gridOfPiece(q), ...size(q), (k) => k === 'black' || k === 'half')
        if (m && m.cost < (best?.cost ?? 0.17)) best = { q: { ...q, cls: m.cls }, cost: m.cost }
      }
    if (!best) continue
    used.add(p)
    add(best.q)
  }
  odd.filter((p) => !used.has(p)).forEach(add)
  // flags fall apart at the staff lines; put together what hangs on the free end of a stem
  const gone = new Set<Piece>()
  const flags = (k: string) => k.startsWith('flag')
  const strokes = (x: number, y0: number, y1: number, others: Piece[]) => {
    // separate strokes crossing a column, not counting staff lines
    let n = 0
    let y = Math.max(0, Math.round(y0))
    while (y < y1) {
      if (!src[y * w + x]) {
        y++
        continue
      }
      const a = y
      while (y < h && src[y * w + x]) y++
      const mid = (a + y - 1) / 2
      if (others.some((p) => p.x0 <= x && p.x1 >= x && p.y0 <= mid + 1 && p.y1 >= mid - 1)) continue
      if (y - a > heavy || !art.h.some((l) => l.x0 <= x && l.x1 >= x && Math.abs(l.y0 - mid) < t + 1)) n++
    }
    return n
  }
  for (const v of art.v.filter((q) => q.y1 - q.y0 > s * 1.9 && q.w < s * 0.4)) {
    for (const up of [true, false]) {
      const [a, z] = up ? [v.y0 - s * 0.3, v.y0 + s * 3.7] : [v.y1 - s * 3.7, v.y1 + s * 0.3]
      const near = done.filter((p) => !gone.has(p) && !p.cls && p.x0 > v.x0 - s * 0.2 && p.x0 < v.x0 + s * 0.75 && p.x1 < v.x0 + s * 1.5 && p.y0 > a && p.y1 < z)
      const parts = near.filter((p) => {
        const m = matcher.match(gridOfPiece(p), ...size(p))
        return !m || m.cost > 0.2 || flags(m.cls)
      })
      if (!parts.length || !parts.some((p) => p.x0 < v.x0 + s * 0.35)) continue
      const all = box(parts.flatMap((p) => p.px), w)
      const m = matcher.match(gridOfPiece(all), ...size(all), (k) => flags(k) && k.endsWith(up ? 'u' : 'd'))
      if (!m || m.cost > 0.27) continue
      const others = done.filter((p) => !parts.includes(p) && !gone.has(p) && p.x0 < v.x0 + s && p.x1 > v.x0 && p.y1 > a && p.y0 < z)
      const cols = [0.3, 0.36, 0.42, 0.48, 0.54].map((k) => strokes(Math.round(v.x0 + k * s), up ? v.y0 - s * 0.1 : v.y1 - s * 2.9, up ? v.y0 + s * 2.9 : v.y1 + s * 0.1, others))
      const n = Math.max(1, Math.min(3, median(cols)))
      parts.forEach((p) => gone.add(p))
      done.push({ ...all, cls: `flag${4 << n}${up ? 'u' : 'd'}` })
      break
    }
  }
  const crumb = (p: Piece) => !meters.includes(p) && meters.some((m) => p.x0 > m.x0 - s * 0.6 && p.x1 < m.x1 + s * 0.6 && p.y0 >= m.y0 - 2 && p.y1 <= m.y1 + 2)
  // letters: small pieces away from the staves and from notes on ledger lines
  const letters = new Uint8Array(w * h)
  const marks: NonNullable<PageArt['marks']> = []
  const ledgers = art.h.filter((l) => l.x1 - l.x0 < s * 6 && l.w === t)
  for (const p of whole) {
    const [pw, ph] = size(p)
    if (!p.px.length) continue
    const y = (p.y0 + p.y1) / 2
    if (y < staves[0].mid[0] - s * 9 ? ph > 7 || pw > 12 : ph > 2.6 || pw > 6) continue
    if (staves.some((l) => p.x1 > l.x0 - s && p.x0 < l.x1 + s && y > l.mid[0] - s * 2.4 && y < l.mid[0] + s * 2.4)) continue
    if (ledgers.some((l) => p.x1 > l.x0 - s * 1.6 && p.x0 < l.x1 + s * 0.6 && p.y1 > l.y0 - s * 1.2 && p.y0 < l.y0 + s * 1.2)) continue
    for (const i of p.px) letters[i] = 1
    marks.push({ x0: p.x0, y0: p.y0, x1: p.x1, y1: p.y1 })
  }
  art.letters = letters
  art.marks = marks
  done.filter((p) => !gone.has(p) && !crumb(p) && !clefs.some((c) => c !== p && p.x0 >= c.x0 && p.x1 <= c.x1 && p.y0 >= c.y0 && p.y1 <= c.y1)).forEach(emit)
  return art
}
const line = (p: Piece): Segment => ({ x0: (p.x0 + p.x1) / 2, x1: (p.x0 + p.x1) / 2, y0: p.y0, y1: p.y1, w: p.px.length / (p.y1 - p.y0) })

function box(px: number[], w: number): Piece {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -1, -1]
  for (const i of px) {
    const x = i % w
    const y = (i / w) | 0
    if (x < x0) x0 = x
    if (x > x1) x1 = x
    if (y < y0) y0 = y
    if (y > y1) y1 = y
  }
  return { x0, y0, x1: x1 + 1, y1: y1 + 1, px }
}
function pieces(d: Uint8Array, w: number, h: number): Piece[] {
  const seen = new Uint8Array(d.length)
  const out: Piece[] = []
  for (let i = 0; i < d.length; i++) {
    if (!d[i] || seen[i]) continue
    const px = [i]
    seen[i] = 1
    for (let k = 0; k < px.length; k++) {
      const x = px[k] % w
      const y = (px[k] / w) | 0
      for (let yy = Math.max(0, y - 1); yy <= Math.min(h - 1, y + 1); yy++)
        for (let xx = Math.max(0, x - 1); xx <= Math.min(w - 1, x + 1); xx++) {
          const j = yy * w + xx
          if (d[j] && !seen[j]) {
            seen[j] = 1
            px.push(j)
          }
        }
    }
    out.push(box(px, w))
  }
  return out
}
/** Taking the staff lines out cuts thin symbols in two; pieces that face each other across a line are one. */
function heal(list: Piece[], w: number, s: number, t: number): Piece[] {
  const gap = t * 1.6 + 2.5
  const byTop = list.filter((p) => p.px.length > 2).sort((a, b) => a.y0 - b.y0)
  const parent = new Map<Piece, Piece>()
  const root = (p: Piece): Piece => (parent.has(p) ? root(parent.get(p)!) : p)
  for (const a of byTop) {
    if (a.x1 - a.x0 > s * 8) continue
    for (const b of byTop) {
      if (b === a || b.y0 < a.y1 - 1 || b.y0 - a.y1 > gap || b.x1 - b.x0 > s * 8) continue
      const over = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)
      if (over < Math.min(a.x1 - a.x0, b.x1 - b.x0) * 0.4 || Math.max(b.y1, a.y1) - Math.min(a.y0, b.y0) > s * 9) continue
      if (!facing(a, b, gap, w)) continue
      const [p, q] = [root(a), root(b)]
      if (p !== q) parent.set(q, p)
    }
  }
  const groups = new Map<Piece, Piece[]>()
  for (const p of byTop) groups.set(root(p), [...(groups.get(root(p)) ?? []), p])
  return [...groups.values()].map((g) => (g.length === 1 ? g[0] : g.reduce((a, b) => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1), px: a.px.concat(b.px) }))))
}
/** Whether ink ends on one side of the gap right where it goes on at the other. */
function facing(a: Piece, b: Piece, gap: number, w: number): boolean {
  const low = new Set<number>()
  for (const i of a.px) if (((i / w) | 0) >= a.y1 - 2) low.add(i % w)
  let n = 0
  for (const i of b.px) if (((i / w) | 0) === b.y0 && [-1, 0, 1].some((k) => low.has((i % w) + k))) n++
  return n > 0 && b.y0 - a.y1 <= gap
}

/** Cuts vertical strokes out of a piece and reports them. */
function withoutStems(p: Piece, w: number, s: number, out: Segment[]): Piece[] {
  const pw = p.x1 - p.x0
  const ph = p.y1 - p.y0
  if (ph < s * 1.7) return [p]
  const own = new Uint8Array(pw * ph)
  for (const i of p.px) own[(((i / w) | 0) - p.y0) * pw + (i % w) - p.x0] = 1
  // longest stroke in every column, bridging small gaps
  const best = Array.from({ length: pw }, (_, x) => {
    let r = { a: 0, z: -1 }
    let a = -1
    let miss = 0
    for (let y = 0; y <= ph; y++) {
      if (y < ph && own[y * pw + x]) {
        if (a < 0) a = y
        miss = 0
      } else if (a >= 0 && (++miss > s * 0.22 || y === ph)) {
        const z = y - miss
        if (z - a > r.z - r.a) r = { a, z }
        a = -1
        miss = 0
      }
    }
    return r
  })
  const len = best.map((r) => r.z - r.a + 1)
  const cut: { a: number; b: number; y0: number; y1: number }[] = []
  for (let x = 0; x < pw; ) {
    if (len[x] < s * 1.7) {
      x++
      continue
    }
    let e = x
    while (e < pw && len[e] >= s * 1.7) e++
    let from = x
    x = e
    // the stroke itself is the tallest part of a wider block
    const top = Math.max(...len.slice(from, e))
    while (from < e && len[from] < top * 0.75) from++
    let to = e
    while (to > from && len[to - 1] < top * 0.75) to--
    if (to - from > s * 0.42) continue
    cut.push({ a: from, b: to, y0: Math.min(...best.slice(from, to).map((r) => r.a)), y1: Math.max(...best.slice(from, to).map((r) => r.z)) + 1 })
  }
  if (!cut.length) return [p]
  for (const c of cut) {
    out.push({ x0: p.x0 + (c.a + c.b) / 2, x1: p.x0 + (c.a + c.b) / 2, y0: p.y0 + c.y0, y1: p.y0 + c.y1, w: c.b - c.a })
    for (let y = c.y0; y < c.y1; y++) {
      // keep the stroke where it runs through a head or beam
      let l = c.a
      let r = c.b
      while (l > 0 && own[y * pw + l - 1]) l--
      while (r < pw && own[y * pw + r]) r++
      if (r - l <= (c.b - c.a) + s * 0.25) for (let x = c.a; x < c.b; x++) own[y * pw + x] = 0
    }
  }
  return pieces(own, pw, ph).map((q) => ({ x0: q.x0 + p.x0, x1: q.x1 + p.x0, y0: q.y0 + p.y0, y1: q.y1 + p.y0, px: q.px.map((i) => (((i / pw) | 0) + p.y0) * w + (i % pw) + p.x0) }))
}
/** Chords in thirds and seconds print as one shape; cut it into single heads. */
function splitHeads(p: Piece, w: number, s: number): Piece[] {
  const pw = (p.x1 - p.x0) / s
  const ph = (p.y1 - p.y0) / s
  const fill = p.px.length / ((p.x1 - p.x0) * (p.y1 - p.y0))
  const cut = (f: (x: number, y: number) => number) => {
    const g = new Map<number, number[]>()
    for (const i of p.px) {
      const k = f(i % w, (i / w) | 0)
      if (g.has(k)) g.get(k)!.push(i)
      else g.set(k, [i])
    }
    return [...g.values()].map((q) => box(q, w))
  }
  const n = Math.round(ph)
  if (pw > 0.95 && pw < 1.6 && n >= 2 && n < 7 && Math.abs(ph - n) < 0.3 && fill > 0.55) return cut((_, y) => Math.min(n - 1, Math.floor((y - p.y0) / ((p.y1 - p.y0) / n))))
  if (pw > 1.9 && pw < 2.8 && ph > 1.2 && ph < 1.8 && fill > 0.45) return cut((x) => (x < (p.x0 + p.x1) / 2 ? 0 : 1))
  return [p]
}
