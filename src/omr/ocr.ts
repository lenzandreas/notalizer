/** Text in scans: titles, chord names and lyrics. */
import type { PageArt, Word } from './page'
import type { Matcher } from './shape'

interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
}
/** The parts of Tesseract's result that are used here */
export interface OcrLine {
  baseline: Box
  words: { confidence: number; symbols: { text: string; bbox: Box; confidence: number }[] }[]
}
export interface OcrPage {
  blocks: { paragraphs: { lines: OcrLine[] }[] }[] | null
}
type Reader = (image: Uint8Array<ArrayBuffer>, mode: string) => Promise<OcrPage>
const SPARSE = '11'
const BLOCK = '6'

/** Black letters on white, as a binary PGM picture */
function picture(w: number, h: number, dark: (i: number) => number): Uint8Array<ArrayBuffer> {
  const head = new TextEncoder().encode(`P5\n${w} ${h}\n255\n`)
  const out = new Uint8Array(head.length + w * h)
  out.set(head)
  for (let i = 0; i < w * h; i++) out[head.length + i] = dark(i) ? 0 : 255
  return out
}
export async function ocrPage(art: PageArt, matcher: Matcher, read: Reader): Promise<Word[]> {
  const words = ocrWords(await read(picture(art.width, art.height, (i) => art.letters![i]), SPARSE), art, matcher)
  // single letters standing alone are often skipped: read those again, moved together to lines of text
  const s = space(art)
  const lost: Box[] = []
  for (const m of [...art.marks!].sort((a, b) => a.x0 - b.x0)) {
    if (m.y1 - m.y0 < s * 0.9 || m.y1 - m.y0 > s * 2.4 || m.x1 - m.x0 > s * 3) continue
    if (words.some((w) => w.x0 < m.x1 && w.x1 > m.x0 && w.y > m.y0 && w.y - w.size < m.y1)) continue
    const g = lost.find((q) => m.x0 - q.x1 < s * 0.5 && m.x0 > q.x0 && m.y1 > q.y0 && m.y0 < q.y1)
    if (g) Object.assign(g, { x1: Math.max(g.x1, m.x1), y0: Math.min(g.y0, m.y0), y1: Math.max(g.y1, m.y1) })
    else lost.push({ x0: m.x0, y0: m.y0, x1: m.x1, y1: m.y1 })
  }
  if (!lost.length || lost.length > 300) return words
  const gap = Math.round(s)
  const row = Math.round(s * 4)
  const width = Math.round(s * 60)
  const spots: { from: Box; x: number; y: number }[] = []
  let [x, y] = [gap, gap]
  for (const b of lost.sort((a, c) => a.y1 - c.y1)) {
    if (x + b.x1 - b.x0 + gap > width) [x, y] = [gap, y + row]
    spots.push({ from: b, x, y: Math.round(y + s * 2.5 - (b.y1 - b.y0)) })
    x += b.x1 - b.x0 + gap
  }
  const height = y + row
  const px = new Uint8Array(width * height)
  for (const q of spots)
    for (let j = q.from.y0; j < q.from.y1; j++)
      for (let i = q.from.x0; i < q.from.x1; i++) if (art.letters![Math.floor(j) * art.width + Math.floor(i)]) px[(q.y + Math.floor(j - q.from.y0)) * width + q.x + Math.floor(i - q.from.x0)] = 1
  const got = new Map<Box, { text: string; sure: number[] }>()
  for (const l of (await read(picture(width, height, (i) => px[i]), BLOCK)).blocks?.flatMap((b) => b.paragraphs.flatMap((p) => p.lines)) ?? [])
    for (const q of l.words.flatMap((w) => w.symbols)) {
      const c = (q.bbox.x0 + q.bbox.x1) / 2
      const t = spots.find((t) => t.x <= c && t.x + t.from.x1 - t.from.x0 >= c && t.y < q.bbox.y1 && t.y + s * 2.5 > q.bbox.y0)
      if (!t) continue
      const g = got.get(t.from) ?? { text: '', sure: [] }
      g.text += q.text
      g.sure.push(q.confidence)
      got.set(t.from, g)
    }
  for (const [b, g] of got) {
    const text = tidy(g.text)
    if (text && Math.min(...g.sure) > 60) words.push({ text, x0: b.x0, x1: b.x1, y: b.y1, size: (b.y1 - b.y0) / 0.7, bold: false, italic: false })
  }
  return level(words)
}
/** Words of a line get the same baseline, hyphens that of their neighbours. */
function level(words: Word[]): Word[] {
  const rows: Word[][] = []
  for (const w of words.filter((q) => /[\p{L}\d]/u.test(q.text)).sort((a, b) => a.y - b.y)) {
    const r = rows.find((q) => Math.abs(median(q.map((t) => t.y)) - w.y) < w.size * 0.2)
    if (r) r.push(w)
    else rows.push([w])
  }
  for (const r of rows) {
    const y = median(r.map((w) => w.y))
    r.forEach((w) => (w.y = y))
  }
  for (const w of words) {
    if (w.text !== '-') continue
    const r = rows.map((q) => q[0]).filter((q) => w.y <= q.y + 2 && w.y > q.y - q.size * 0.6).sort((a, b) => a.y - b.y)[0]
    if (r) w.y = r.y
  }
  return words
}
function ocrWords(page: OcrPage, art: PageArt, matcher: Matcher): Word[] {
  const lines = (page.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines))
  const s = space(art)
  // sharps and flats of chord names are found by shape, the text recognition does not know them
  const signs = art.blobs
    .filter((b) => b.y1 - b.y0 > s * 0.8 && b.y1 - b.y0 < s * 3 && b.x1 - b.x0 < s * 1.4)
    .flatMap((b) => {
      const w = b.x1 - b.x0
      const h = b.y1 - b.y0
      // compared at the size it has next to a staff
      const m = matcher.match(b.grid(), (w * 2.5 * s) / h / s, 2.5, (c) => c === 'sharp' || c === 'flat')
      return m && m.cost < 0.16 ? [{ ...b, text: m.cls === 'sharp' ? '#' : 'b' }] : []
    })
  const out: Word[] = []
  for (const l of lines) {
    const syms = l.words.flatMap((w) => w.symbols.map((q, i) => ({ ...q, first: i === 0 }))).filter((q) => q.bbox.x1 > q.bbox.x0 && q.confidence > 20)
    if (!syms.length) continue
    const tall = syms.filter((q) => /[\p{Lu}\dbdfhklt]/u.test(q.text)).map((q) => q.bbox.y1 - q.bbox.y0)
    const small = syms.filter((q) => /[acemnorsuvwxz]/.test(q.text)).map((q) => q.bbox.y1 - q.bbox.y0)
    const size = tall.length ? median(tall) / 0.68 : small.length ? median(small) / 0.46 : s * 2
    const base = (x: number) => l.baseline.y0 + ((l.baseline.y1 - l.baseline.y0) * (x - l.baseline.x0)) / (l.baseline.x1 - l.baseline.x0 || 1)
    // words pushed together keep their parts, so that they can be shared out among the notes
    const gaps = syms.slice(1).flatMap((q, i) => (q.first ? [] : [q.bbox.x0 - syms[i].bbox.x1]))
    const wide = Math.max(size * 0.09, (gaps.length ? median(gaps) : 0) + size * 0.055)
    let cur: Word | undefined
    const flush = () => {
      if (cur) out.push(cur)
      cur = undefined
    }
    for (const q of syms) {
      const sign = signs.find((g) => Math.min(g.x1, q.bbox.x1) - Math.max(g.x0, q.bbox.x0) > (g.x1 - g.x0) * 0.5 && Math.min(g.y1, q.bbox.y1) - Math.max(g.y0, q.bbox.y0) > (g.y1 - g.y0) * 0.5)
      const text = sign && cur && /^[A-H]$|\/[A-H]$|\d$/.test(cur.text) ? sign.text : q.text
      const dash = /^[-–—_~]$/.test(text)
      const at: Word = { text: dash ? '-' : text, x0: q.bbox.x0, x1: q.bbox.x1, y: base(q.bbox.x0), size, bold: false, italic: false }
      if (q.first || dash || cur?.text === '-') flush()
      if (cur) {
        const last = cur.runs!.at(-1)!
        if (q.bbox.x0 - cur.x1 > wide) cur.runs!.push({ text, x0: at.x0, x1: at.x1 })
        else Object.assign(last, { text: last.text + text, x1: at.x1 })
        cur.text += text
        cur.x1 = q.bbox.x1
      } else cur = { ...at, runs: [{ text: at.text, x0: at.x0, x1: at.x1 }] }
    }
    flush()
  }
  return level(out.map((w) => ({ ...w, text: tidy(w.text) })).filter((w) => w.text))
}
/** Undoes typical misreadings of chord names. */
function tidy(t: string): string {
  if (/^[Cc]{2}$/.test(t)) return 'C'
  if (/^[Gg6]{2}$/.test(t)) return 'G'
  // small raised figures
  const up = /^([A-H][#b]?m?)([T’'‘?SsZz>®©])$/.exec(t)
  if (up) return up[1] + (/[T’'‘?Zz]/.test(up[2]) ? '7' : /[Ss]/.test(up[2]) ? '5' : '')
  const c = /^([A-H])([gfyi¥$4f]?)((?:m|maj|dim|sus|add|M)?\d{0,2}(?:sus[24])?(?:b5|#5|b9|#9)?)(\/[A-H][#b]?)?[gfy]?$/.exec(t)
  if (c && c[2] && (c[3] || c[4])) return `${c[1]}#${c[3]}${c[4] ?? ''}`
  return t.replace(/(\/[A-H])[gfy4¥]$/, '$1#')
}
const median = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1]
function space(art: PageArt): number {
  const long = art.h.filter((l) => l.x1 - l.x0 > art.width / 4).map((l) => l.y0)
  const gaps = long.slice(1).map((y, i) => y - long[i]).filter((g) => g > 3)
  return gaps.length ? median(gaps) : 20
}

/** Runs the text recognition in the browser. The program and its data are only loaded here. */
export async function readText(arts: PageArt[], matcher: Matcher, progress: (x: number) => void) {
  const [{ createWorker, OEM }, worker, core] = await Promise.all([
    import('tesseract.js'),
    import('tesseract.js/dist/worker.min.js?url'),
    import('tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url'),
  ])
  const abs = (u: string) => new URL(u, document.baseURI).href
  // the language files are put into public/ocr by vite.config.ts
  const w = await createWorker(['eng', 'deu'], OEM.LSTM_ONLY, { workerPath: abs(worker.default), corePath: abs(core.default), langPath: abs('./ocr'), workerBlobURL: false, cacheMethod: 'none' })
  try {
    for (const [i, a] of arts.entries()) {
      progress(i / arts.length)
      a.words = await ocrPage(a, matcher, async (image, mode) => {
        await w.setParameters({ tessedit_pageseg_mode: mode as never })
        return (await w.recognize(new Blob([image]), {}, { text: false, blocks: true })).data as never as OcrPage
      })
      a.letters = undefined
    }
  } finally {
    await w.terminate()
  }
}
