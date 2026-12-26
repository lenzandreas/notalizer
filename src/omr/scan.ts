/** Reads a scanned page. The result has the same form as the drawing of a PDF, so that the music is put together in the same way. */
import type { Runtime } from '../nets/runtime'
import type { Curve, PageArt, Segment } from './page'
import { inkOf, levelPage, type Pixels } from './raster'
import { findSigns, SPACE, SURE, type Sign } from './symbols'

export async function readBitmap(img: Pixels, r: Runtime, progress?: (x: number) => void): Promise<PageArt | undefined> {
  const page = levelPage(img)
  if (!page) return
  const { w, h, s, t } = page
  const k = SPACE / s
  const ink = inkOf(page, k)
  const { signs: seen, layers } = await findSigns(r, ink, progress)
  const signs = seen.filter((q) => q.sure >= SURE)
  // every staff begins with a clef, so there the likeliest one counts even if it is hard to read
  for (const st of page.staves) {
    const here = (q: Sign) => /clef/.test(q.cls) && Math.abs(q.x0 / k - st.x0) < s * 3 && q.y1 / k > st.lines[1] && q.y0 / k < st.lines[3]
    if (!signs.some(here)) signs.push(...seen.filter(here).slice(0, 1))
  }
  const size = (v: Segment): Segment => ({ x0: v.x0 / k, y0: v.y0 / k, x1: v.x1 / k, y1: v.y1 / k, w: v.w / k })
  const art: PageArt = {
    width: w,
    height: h,
    raster: true,
    h: [
      ...page.staves.flatMap((st) => st.lines.map((y) => ({ x0: st.x0, x1: st.x1, y0: y, y1: y, w: t }))),
      ...strokes(layers.ledger, ink.w, ink.h).map((v) => ({ ...size({ ...v, y0: (v.y0 + v.y1) / 2, y1: (v.y0 + v.y1) / 2 }), w: t })),
    ],
    // the network was shown thin lines a little thicker than they are
    v: uprights(layers.vertical, ink.w, ink.h).map((v) => size({ ...v, w: Math.max(1, v.w - 1) })),
    slants: strokes(layers.beam, ink.w, ink.h, true).map(size),
    curves: strokes(layers.curve, ink.w, ink.h).filter((c) => c.x1 - c.x0 > SPACE * 0.8).map((c): Curve => ({ x0: c.x0 / k, y0: c.y0 / k, x1: c.x1 / k, y1: c.y1 / k, up: c.mid < (c.y0 + c.y1) / 2 })),
    blobs: signs.map((q) => ({
      cls: q.cls,
      x0: q.x0 / k,
      x1: q.x1 / k,
      y0: q.y0 / k,
      y1: q.y1 / k,
      base: q.base / k,
      curved: true,
      // the size of the font follows from the height of a note head, which is one space
      em: /^(black|half|x)$/.test(q.cls) && q.y1 - q.y0 < SPACE * 0.8 ? s * 2.7 : undefined,
    })),
    words: [],
  }
  // the sharps and flats of chord names belong to the text as well
  for (const q of signs) if (q.cls === 'sharp' || q.cls === 'flat') if (page.staves.every((st) => q.y1 / k < st.lines[0] - s || q.y0 / k > st.lines[4] + s)) for (let y = Math.max(0, Math.floor(q.y0)); y < Math.min(ink.h, q.y1); y++) layers.text.fill(1, y * ink.w + Math.max(0, Math.floor(q.x0)), y * ink.w + Math.min(ink.w, Math.ceil(q.x1)))
  return { ...art, ...lettersOf(layers.text, ink, w, h, k) }
}

interface Stroke extends Segment {
  /** Height in the middle */
  mid: number
}
/** Beams are half a space thick with a quarter of a space between them. */
const [BEAM, NEXT] = [SPACE * 0.5, SPACE * 0.75]
/**
 * Follows lines, beams and curves from column to column. Strokes on top of each other stay apart, small gaps are bridged.
 * Beams that the ink has joined are told by their thickness.
 */
function strokes(d: Uint8Array, w: number, h: number, beams = false): Stroke[] {
  interface Track {
    x0: number
    /** Centre and thickness for every column */
    y: number[]
    n: number[]
    last: number
  }
  const GAP = SPACE * 0.5
  const done: Track[] = []
  let open: Track[] = []
  for (let x = 0; x < w; x++) {
    const free = new Set(open)
    const add = (c: number, thick: number) => {
      let best: Track | undefined
      for (const q of free) {
        // where it should be if it goes on as before
        const n = q.y.length
        const k = Math.min(n - 1, 8)
        const at = q.y[n - 1] + (k > 3 ? ((q.y[n - 1] - q.y[n - 1 - k]) / k) * (x - q.last) : 0)
        const far = Math.abs(at - c)
        if (far < SPACE * 0.22 + (x - q.last - 1) * 0.3 && (!best || far < Math.abs(best.y[best.y.length - 1] - c))) best = q
      }
      if (best) {
        free.delete(best)
        for (let q = best.last + 1; q < x; q++) best.y.push(c)
        best.y.push(c)
        best.n.push(thick)
        best.last = x
      } else open.push({ x0: x, y: [c], n: [thick], last: x })
    }
    for (let y = 0; y < h; y++) {
      if (!d[y * w + x]) continue
      const a = y
      while (y < h && d[y * w + x]) y++
      const n = beams ? Math.max(1, Math.round((y - a - BEAM) / NEXT) + 1) : 1
      for (let i = 0; i < n; i++) add((a + y - 1) / 2 + (i - (n - 1) / 2) * ((y - a) / n), (y - a) / n)
    }
    const over = open.filter((q) => x - q.last > GAP)
    done.push(...over)
    if (over.length) open = open.filter((q) => x - q.last <= GAP)
  }
  return [...done, ...open]
    .filter((q) => q.last - q.x0 >= SPACE * 0.35)
    .map((q) => {
      const n = q.y.length
      const part = (a: number, b: number) => q.y.slice(a, b).reduce((u, v) => u + v, 0) / (b - a)
      const e = Math.max(1, Math.round(n * 0.08))
      return { x0: q.x0, x1: q.last + 1, y0: part(0, e), y1: part(n - e, n), mid: part(Math.floor(n * 0.4), Math.max(Math.floor(n * 0.4) + 1, Math.ceil(n * 0.6))), w: [...q.n].sort((a, b) => a - b)[q.n.length >> 1] }
    })
}
/** Stems and bar lines are strokes of the page turned on its side. */
function uprights(d: Uint8Array, w: number, h: number): Segment[] {
  const side = new Uint8Array(d.length)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) side[x * h + y] = d[y * w + x]
  return strokes(side, h, w).map((v) => ({ x0: (v.y0 + v.y1) / 2, x1: (v.y0 + v.y1) / 2, y0: v.x0, y1: v.x1, w: v.w }))
}
/** The letters as a picture of their own in the size of the page, and the box of each */
function lettersOf(text: Uint8Array, ink: { w: number; h: number; d: Float32Array }, w: number, h: number, k: number): Pick<PageArt, 'letters' | 'marks'> {
  const letters = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) {
    const b = Math.min(ink.h - 1, Math.floor(y * k))
    for (let x = 0; x < w; x++) {
      const i = b * ink.w + Math.min(ink.w - 1, Math.floor(x * k))
      if (text[i] && ink.d[i] > 0.3) letters[y * w + x] = 1
    }
  }
  return { letters, marks: boxes(letters, w, h) }
}
function boxes(d: Uint8Array, w: number, h: number): { x0: number; y0: number; x1: number; y1: number }[] {
  const seen = new Uint8Array(d.length)
  const out: { x0: number; y0: number; x1: number; y1: number }[] = []
  for (let i = 0; i < d.length; i++) {
    if (!d[i] || seen[i]) continue
    const b = { x0: w, y0: h, x1: 0, y1: 0 }
    const todo = [i]
    seen[i] = 1
    for (let j; (j = todo.pop()) !== undefined; ) {
      const [x, y] = [j % w, Math.floor(j / w)]
      Object.assign(b, { x0: Math.min(b.x0, x), x1: Math.max(b.x1, x + 1), y0: Math.min(b.y0, y), y1: Math.max(b.y1, y + 1) })
      for (let yy = Math.max(0, y - 1); yy <= Math.min(h - 1, y + 1); yy++)
        for (let xx = Math.max(0, x - 1); xx <= Math.min(w - 1, x + 1); xx++) {
          const n = yy * w + xx
          if (d[n] && !seen[n]) {
            seen[n] = 1
            todo.push(n)
          }
        }
    }
    out.push(b)
  }
  return out
}
