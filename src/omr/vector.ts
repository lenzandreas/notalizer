/** Reads the drawing operations of a PDF page: lines, outlines and text with their positions. */
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import type { Blob, PageArt, Word } from './page'
import { smuflClass } from './smufl'
import { boundsOf, curveTo, gridOf, type Rings } from './shape'

type M = [number, number, number, number, number, number]
const mul = (a: M, b: M): M => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]]
interface FontInfo {
  name: string
  fontMatrix: number[]
  bold?: boolean
  italic?: boolean
  vertical?: boolean
}
interface Glyph {
  unicode: string
  fontChar: string
  width: number
  isSpace?: boolean
}
const MUSIC_FONT = /bravura|leland|petaluma|emmentaler|feta|parmesan|maestro|opus(?!t)|petrucci|sonata|mscore|musejazz(?!text)|gonville|gootville|leipzig|broadway|ash(?!t)|sebastian|engraver|jazzfont|jazz(?!text)|inkpen|reprise|helsinki|norfolk|pori|nh?ota|musical|figurato|swing(?!text)/i
const TEXT_FONT = /text|std$|chord|times|arial/i

/** pdf.js draws paths as [op, ...coordinates] lists: move, line, cubic, quadratic, close. */
function toRings(d: ArrayLike<number>, m: M): { rings: Rings; curved: boolean; open: boolean } {
  const rings: Rings = []
  let curved = false
  let open = true
  const pt = (x: number, y: number) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
  for (let i = 0; i < d.length; ) {
    const op = d[i++]
    const last = rings[rings.length - 1]
    if (op === 0) rings.push(pt(d[i], d[i + 1]))
    else if (op === 1) last?.push(...pt(d[i], d[i + 1]))
    else if (op === 2) {
      curved = true
      if (last) curveTo(last, [...pt(d[i], d[i + 1]), ...pt(d[i + 2], d[i + 3]), ...pt(d[i + 4], d[i + 5])])
    } else if (op === 3) {
      curved = true
      if (last) curveTo(last, [...pt(d[i], d[i + 1]), ...pt(d[i + 2], d[i + 3])])
    } else open = false
    i += [2, 2, 6, 4, 0][op]
  }
  return { rings: rings.filter((r) => r.length >= 4), curved, open }
}

export async function readVector(pdfjs: typeof import('pdfjs-dist'), page: PDFPageProxy): Promise<PageArt> {
  const O = pdfjs.OPS
  const view = page.getViewport({ scale: 1 })
  const ops = await page.getOperatorList()
  const out: PageArt = { width: view.width, height: view.height, h: [], v: [], slants: [], blobs: [], words: [] }
  let ctm = view.transform as M
  let lw = 1
  const stack: { ctm: M; lw: number }[] = []
  let font: FontInfo | undefined
  let fontId = ''
  let size = 0
  let tm: M = [1, 0, 0, 1, 0, 0]
  let lm: M = tm
  let [cs, ws, hs, rise, leading, mode] = [0, 0, 1, 0, 0, 0]
  const runs: Word[] = []

  const addBlob = (rings: Rings, curved: boolean, base?: number, cls?: string, em?: number) => {
    const b = boundsOf(rings)
    let g: Float32Array | undefined
    if (Number.isFinite(b.x0)) out.blobs.push({ ...b, rings, curved, base, cls, em, grid: () => (g ??= gridOf(rings, b)) } satisfies Blob)
  }
  const line = (x0: number, y0: number, x1: number, y1: number, w: number) => {
    const dx = Math.abs(x1 - x0)
    const dy = Math.abs(y1 - y0)
    if (dy <= 0.02 * dx + 0.05 && dx > dy) out.h.push({ x0: Math.min(x0, x1), x1: Math.max(x0, x1), y0: (y0 + y1) / 2, y1: (y0 + y1) / 2, w })
    else if (dx <= 0.02 * dy + 0.05) out.v.push({ x0: (x0 + x1) / 2, x1: (x0 + x1) / 2, y0: Math.min(y0, y1), y1: Math.max(y0, y1), w })
    else out.slants.push(x0 < x1 ? { x0, y0, x1, y1, w } : { x0: x1, y0: y1, x1: x0, y1: y0, w })
  }
  const paint = (data: ArrayLike<number>, fill: boolean, stroke: boolean) => {
    const { rings, curved } = toRings(data, ctm)
    if (!rings.length) return
    if (stroke && !fill) {
      const w = lw * Math.sqrt(Math.abs(ctm[0] * ctm[3] - ctm[1] * ctm[2]))
      if (curved) {
        // a tie drawn as a single stroked curve
        for (const r of rings) addBlob([r], true)
        return
      }
      for (const r of rings) for (let i = 0; i + 3 < r.length; i += 2) line(r[i], r[i + 1], r[i + 2], r[i + 3], w)
      return
    }
    // a line that is filled as well as stroked has no area of its own, only the width of the stroke
    if (stroke && !curved) {
      const w = lw * Math.sqrt(Math.abs(ctm[0] * ctm[3] - ctm[1] * ctm[2]))
      const flat = rings.filter((r) => {
        const b = boundsOf([r])
        return Math.min(b.x1 - b.x0, b.y1 - b.y0) < 0.01
      })
      for (const r of flat) {
        const b = boundsOf([r])
        line(b.x0, b.y0, b.x1, b.y1, w)
      }
      if (flat.length === rings.length) return
      for (const r of flat) rings.splice(rings.indexOf(r), 1)
    }
    // Separate shapes painted together are common (dots of a repeat, all staff lines at once)
    const groups: Rings[] = []
    for (const r of rings) {
      const b = boundsOf([r])
      const host = groups.find((g) => {
        const c = boundsOf(g)
        return b.x0 <= c.x1 && b.x1 >= c.x0 && b.y0 <= c.y1 && b.y1 >= c.y0
      })
      if (host) host.push(r)
      else groups.push([r])
    }
    for (const g of groups) {
      const b = boundsOf(g)
      const w = b.x1 - b.x0
      const h = b.y1 - b.y0
      if (h < w / 6 && h < 1.4 && !(curved && h > 0.5 && (w < 8 || solid(g, b) < 0.7))) out.h.push({ x0: b.x0, x1: b.x1, y0: (b.y0 + b.y1) / 2, y1: (b.y0 + b.y1) / 2, w: h })
      else if (w < h / 2.5 && w < 4.5 && solid(g, b) > 0.45) out.v.push({ x0: (b.x0 + b.x1) / 2, x1: (b.x0 + b.x1) / 2, y0: b.y0, y1: b.y1, w })
      else addBlob(g, curved)
    }
  }
  const showText = (list: (Glyph | number | null)[]) => {
    if (!font || mode === 3) return
    const fm = font.fontMatrix
    const music = (MUSIC_FONT.test(font.name) && !TEXT_FONT.test(font.name.replace(/^[A-Z]{6}\+/, ''))) || list.every((g) => typeof g !== 'object' || !g || g.isSpace || /^[\uE000-\uF8FF\0]?$/.test(g.unicode))
    const dir = mul(ctm, tm)
    const px = Math.abs(size) * Math.hypot(dir[2], dir[3])
    const upright = Math.abs(dir[1]) < 0.02 * Math.abs(dir[0])
    let word: Word | undefined
    let x = 0
    const at = (dx: number, dy: number) => [dir[0] * dx + dir[2] * dy + dir[4], dir[1] * dx + dir[3] * dy + dir[5]]
    const flush = () => {
      if (word?.text.trim() && upright) runs.push(word)
      word = undefined
    }
    for (const g of list) {
      if (typeof g === 'number') {
        x -= (g * size * hs) / 1000
        continue
      }
      if (!g) continue
      const [gx, gy] = at(x, rise)
      const adv = g.width * fm[0] * size
      x += (adv + cs + (g.isSpace ? ws : 0)) * hs
      if (music || /[\uE000-\uF8FF]/.test(g.unicode)) {
        flush()
        const cls = smuflClass(font.name, g.unicode)
        if (cls === '') continue
        const key = `${fontId}_path_${g.fontChar}`
        const p = page.commonObjs.has(key) ? (page.commonObjs.get(key) as { path?: ArrayLike<number> } | null)?.path : undefined
        if (!p || !Object.keys(p).length) continue
        const { rings, curved } = toRings(p, mul(mul(dir, [size * hs, 0, 0, size, x - (adv + cs + (g.isSpace ? ws : 0)) * hs, rise]), [1, 0, 0, 1, 0, 0]))
        addBlob(rings, curved, gy, cls, px)
        continue
      }
      if (g.isSpace || !g.unicode.trim()) {
        flush()
        continue
      }
      const [ex] = at(x, rise)
      const gap = word ? gx - word.x1 : 0
      if (word && (gap > px * 0.22 || gap < -px * 0.6)) flush()
      word ??= { text: '', x0: gx, x1: gx, y: gy, size: px, bold: !!font.bold || /bold|black|heavy/i.test(font.name), italic: !!font.italic || /ital|obli/i.test(font.name), runs: [{ text: '', x0: gx, x1: ex }] }
      // tight lyrics: remember where the pieces are
      if (gap > px * 0.05) word.runs!.push({ text: '', x0: gx, x1: ex })
      const piece = word.runs![word.runs!.length - 1]
      word.text += g.unicode.replace(/[\uFB00-\uFB06]/g, (c) => c.normalize('NFKC'))
      piece.text += g.unicode.replace(/[\uFB00-\uFB06]/g, (c) => c.normalize('NFKC'))
      piece.x1 = word.x1 = ex
    }
    flush()
    tm = mul(tm, [1, 0, 0, 1, x, 0])
  }

  ops.fnArray.forEach((fn, i) => {
    const a = ops.argsArray[i] as never[]
    switch (fn) {
      case O.save:
        stack.push({ ctm, lw })
        break
      case O.restore:
        ;({ ctm, lw } = stack.pop() ?? { ctm, lw })
        break
      case O.transform:
        ctm = mul(ctm, a as unknown as M)
        break
      case O.paintFormXObjectBegin:
        stack.push({ ctm, lw })
        if (a[0]) ctm = mul(ctm, a[0] as unknown as M)
        break
      case O.paintFormXObjectEnd:
        ;({ ctm, lw } = stack.pop() ?? { ctm, lw })
        break
      case O.setLineWidth:
        lw = a[0]
        break
      case O.constructPath: {
        const op = a[0] as number
        const d = (a[1] as (ArrayLike<number> | null)[])[0]
        if (!d) break
        const fill = [O.fill, O.eoFill, O.fillStroke, O.eoFillStroke, O.closeFillStroke, O.closeEOFillStroke].includes(op as 22)
        const stroke = [O.stroke, O.closeStroke, O.fillStroke, O.eoFillStroke, O.closeFillStroke, O.closeEOFillStroke].includes(op as 20)
        if (fill || stroke) paint(d, fill, stroke)
        break
      }
      case O.beginText:
        tm = lm = [1, 0, 0, 1, 0, 0]
        break
      case O.setFont:
        fontId = a[0]
        size = a[1]
        font = page.commonObjs.has(fontId) ? (page.commonObjs.get(fontId) as FontInfo) : undefined
        break
      case O.setTextMatrix:
        tm = lm = [...((a[0] as { length?: number })?.length ? (a[0] as number[]) : (a as number[]))] as M
        break
      case O.setLeadingMoveText:
        leading = -a[1]
        tm = lm = mul(lm, [1, 0, 0, 1, a[0], a[1]])
        break
      case O.moveText:
        tm = lm = mul(lm, [1, 0, 0, 1, a[0], a[1]])
        break
      case O.nextLine:
        tm = lm = mul(lm, [1, 0, 0, 1, 0, -Math.abs(leading)])
        break
      case O.setLeading:
        leading = a[0]
        break
      case O.setCharSpacing:
        cs = a[0]
        break
      case O.setWordSpacing:
        ws = a[0]
        break
      case O.setHScale:
        hs = (a[0] as number) / 100
        break
      case O.setTextRise:
        rise = a[0]
        break
      case O.setTextRenderingMode:
        mode = a[0]
        break
      case O.showText:
      case O.showSpacedText:
        showText(a[0])
        break
    }
  })
  out.words = joinWords(runs)
  return out
}
/** Share of the bounding box that is filled. */
function solid(rings: Rings, b: { x0: number; x1: number; y0: number; y1: number }) {
  const g = gridOf(rings, b)
  return g.reduce((x, y) => x + y, 0) / g.length
}
/** Letters of one word may come in several pieces. */
export function joinWords(runs: Word[]): Word[] {
  const add = (p: Word, r: Word) => {
    p.runs = [...p.runs!, ...r.runs!]
    p.text += r.text
    p.x1 = Math.max(p.x1, r.x1)
  }
  const fits = (w: Word, r: Word, back: number) => Math.abs(w.y - r.y) < r.size * 0.12 && r.x0 - w.x1 < Math.min(r.size, w.size) * 0.07 && r.x0 - w.x1 > -r.size * back && Math.abs(w.size - r.size) < r.size * 0.25
  // first in the order of drawing, because words of two voices may lie on top of each other
  const drawn: Word[] = []
  for (const r of runs) {
    const p = drawn[drawn.length - 1]
    if (p && r.x0 > p.x0 && fits(p, r, 0.4)) add(p, r)
    else drawn.push({ ...r })
  }
  // some programs draw a text twice to make it look bold
  const once = drawn.filter((r, i) => !drawn.some((q, k) => k < i && q.text === r.text && Math.abs(q.x0 - r.x0) < r.size * 0.15 && Math.abs(q.y - r.y) < r.size * 0.15))
  const out: Word[] = []
  for (const r of once.sort((a, b) => a.y - b.y || a.x0 - b.x0)) {
    const p = out.findLast((w) => fits(w, r, 0.15))
    if (p) add(p, r)
    else out.push(r)
  }
  return out
}
export const isMusicPdf = (a: PageArt) => a.h.length >= 5 && (a.blobs.length > 3 || a.v.length > 3)
export type { PDFDocumentProxy }
