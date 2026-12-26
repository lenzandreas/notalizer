/**
 * Makes training pages for the network that reads scans: a picture of every page and, from the drawing in the PDF, what is
 * where in it. Usage: npx tsx tests/omr/train/label.ts <directory for the pages> <pdf> …
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import glyphs from '../../../src/omr/glyphs.json'
import type { PageArt } from '../../../src/omr/page'
import { analysePage } from '../../../src/omr/reconstruct'
import { Matcher } from '../../../src/omr/shape'
import type { Staff } from '../../../src/omr/staves'
import { readVector } from '../../../src/omr/vector'

/** Distance of the staff lines in the pictures, in pixels */
const SPACE = 20
const matcher = new Matcher(glyphs)
const round = (x: number) => Math.round(x * 100) / 100

function labels(art: PageArt, file: string) {
  // without the words, so that the notes of tempo marks stay
  const p = analysePage({ ...art, words: [] }, matcher, 0)
  const staves = p?.systems.flatMap((s) => s.staves) ?? []
  if (!p || staves.length < 2) return
  const s = staves.map((t) => t.s).sort((a, b) => a - b)[staves.length >> 1]
  if (s < 3 || s > 12) return
  const k = SPACE / s
  const px = (...v: number[]) => v.map((x) => round(x * k))
  const inStaff = (q: { x0: number; x1: number; y0: number }, t: Staff) => q.y0 > t.lines[0] - t.s * 0.5 && q.y0 < t.lines[4] + t.s * 0.5 && q.x0 > t.x0 - t.s && q.x1 < t.x1 + t.s
  const nearest = (y: number) => staves.reduce((a, b) => (Math.abs(b.lines[2] - y) < Math.abs(a.lines[2] - y) ? b : a))
  const signs = p.syms
    .filter((q) => q.cls !== '?')
    .map((q) => {
      // whole rests hang from a line, half rests lie on one
      const t = nearest(q.y)
      const cls = q.cls === 'bar' ? (t.lines.some((l) => Math.abs(q.y0 - l) < t.s * 0.16) ? 'rest1' : 'rest2') : q.cls
      return [cls, ...px(q.x0, q.y0, q.x1, q.y1, q.y)]
    })
  for (const q of p.other) {
    const [w, h] = px(q.x1 - q.x0, q.y1 - q.y0)
    // LilyPond's classical quarter rest, which no template knows
    if (path.basename(file).startsWith('LilyC') && Math.abs(w - 20.24) < 0.5 && Math.abs(h - 37.2) < 0.6) signs.push(['rest4', ...px(q.x0, q.y0, q.x1, q.y1, q.y)])
  }
  const rings = (c: { x0: number; x1: number }) => p.art.blobs.find((b) => b.x0 === c.x0 && b.x1 === c.x1 && b.rings && !b.cls)?.rings
  return {
    scale: k,
    page: {
      s: SPACE,
      staves: staves.map((t) => px(t.x0, t.x1, ...t.lines)),
      ledger: p.art.h.filter((q) => q.w < s * 0.28 && q.x1 - q.x0 < s * 6 && q.x1 - q.x0 > s && !staves.some((t) => inStaff(q, t))).map((q) => px(q.x0, q.x1, q.y0, q.w)),
      vert: p.art.v.filter((q) => q.y1 - q.y0 > s * 0.8).map((q) => px(q.x0, q.y0, q.y1, q.w)),
      beams: p.beams.map((q) => px(q.x0, q.y0, q.x1, q.y1, q.w)),
      curves: p.curves.flatMap((c) => (rings(c) ? [rings(c)!.map((r) => px(...r))] : [])),
      other: p.other.map((q) => px(q.x0, q.y0, q.x1, q.y1)),
      words: art.words.map((w) => px(w.x0, w.y - w.size * 0.75, w.x1, w.y + w.size * 0.22)),
      syms: signs,
    },
  }
}

const [out, ...files] = process.argv.slice(2)
fs.mkdirSync(out, { recursive: true })
for (const f of files) {
  try {
    const doc = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(f)), fontExtraProperties: true, disableFontFace: true, verbosity: 0 }).promise
    const n = doc.numPages
    for (const i of new Set(n <= 3 ? Array.from({ length: n }, (_, k) => k + 1) : [1, Math.floor(n / 2) + 1, n])) {
      const got = labels(await readVector(pdfjs as never, (await doc.getPage(i)) as never), f)
      if (!got) continue
      const base = path.join(out, `${path.basename(f, '.pdf').slice(0, 34)}_${i - 1}`)
      execFileSync('pdftoppm', ['-gray', '-png', '-singlefile', '-r', (72 * got.scale).toFixed(2), '-f', String(i), '-l', String(i), f, base])
      fs.writeFileSync(base + '.json', JSON.stringify(got.page))
    }
  } catch (e) {
    console.log(f, e instanceof Error ? e.message : e)
  }
}
