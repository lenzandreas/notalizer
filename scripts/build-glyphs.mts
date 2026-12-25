/** Step 2 of the symbol templates: coverage grids of the glyphs. */
import fs from 'node:fs'
import { boundsOf, curveTo, gridOf, type Rings, type Template } from '../src/omr/shape'

const SPACE = 250 // font units per staff space
const out: (Template & { f: string })[] = []
function add(c: string, f: string, rings: Rings) {
  const b = boundsOf(rings)
  if (!Number.isFinite(b.x0)) return
  const r2 = (n: number) => +n.toFixed(2)
  const g = [...gridOf(rings, b)].map((v) => Math.min(15, Math.round(v * 15)).toString(16)).join('')
  if (out.some((t) => t.c === c && [...t.g].reduce((a, x, i) => a + Math.abs(parseInt(x, 16) - parseInt(g[i], 16)), 0) / 256 / 15 < 0.03 && Math.abs(t.w * SPACE - (b.x1 - b.x0)) < 25)) return
  out.push({ c, f, w: r2((b.x1 - b.x0) / SPACE), h: r2((b.y1 - b.y0) / SPACE), o: r2(-b.y0 / SPACE), g })
}
for (const { c, font, ops } of JSON.parse(fs.readFileSync(process.argv[2], 'utf8')) as { c: string; font: string; ops: (string | number)[][] }[]) {
  const rings: Rings = []
  for (const [op, ...a] of ops) {
    const n = (a as number[]).map((v, i) => (i % 2 ? -v : v))
    if (op === 'moveTo') rings.push(n)
    else if (op === 'lineTo') rings[rings.length - 1].push(...n)
    else if (op === 'curveTo') curveTo(rings[rings.length - 1], n)
    else if (op === 'qCurveTo') throw new Error('TrueType outlines are not supported')
  }
  add(c, font, rings)
}
fs.writeFileSync('src/omr/glyphs.json', '[\n' + out.map(({ f: _f, ...x }) => JSON.stringify(x)).join(',\n') + '\n]\n')
const count: Record<string, number> = {}
for (const x of out) count[x.c] = (count[x.c] ?? 0) + 1
console.log(out.length, count)
