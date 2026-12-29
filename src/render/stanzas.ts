/** Prints the verses that do not stand under the notes as text after the music. */
import { esc } from '../io/xml'
import { furtherVerses } from '../model/verses'
import type { Score } from '../model/types'

/** Sizes in the units of the engraver for words of the usual size; those under the notes have the same size of letters */
const FONT = 405
const LINE = 510
const GAP = 420
const INDENT = 560
/** Least space between columns, and how far the rest of a line that is too long for its column is moved in */
const BETWEEN = 300
const HANG = 300
/** The narrowest column in which lines are broken, about 25 letters */
const NARROW = 4800
/** Width of a letter by itself, as a share of its size, rounded up a little */
const wide = (c: string) => (/[iljtfrI.,;:'’!|()[\]\- ]/.test(c) ? 0.3 : /[mwMW—…]/.test(c) ? 0.8 : /\p{Lu}/u.test(c) ? 0.68 : 0.47)
const widthOf = (t: string) => [...t].reduce((a, c) => a + wide(c), 0) * FONT

interface Block {
  no?: number
  lines: string[]
  /** The lines that go on with the one before */
  hang?: Set<number>
}
const heightOf = (list: Block[]) => list.reduce((a, b) => a + b.lines.length * LINE + GAP, 0) - (list.length ? GAP : 0)
/** Breaks lines that are wider than the column */
function wrap(line: string, room: number): string[] {
  const out = ['']
  for (const w of line.split(/\s+/)) {
    const now = out[out.length - 1]
    if (now && widthOf(`${now} ${w}`) > room) out.push(w)
    else out[out.length - 1] = now ? `${now} ${w}` : w
  }
  return out
}
/** As many verses as fit into the columns, in even columns if all do; a verse is only parted if a whole page is too short for it. */
function fill(rest: Block[], columns: number, room: number, fresh: boolean): Block[][] {
  const tryIn = (h: number) => {
    const cols: Block[][] = [[]]
    let i = 0
    for (; i < rest.length; i++) {
      if (heightOf([...cols[cols.length - 1], rest[i]]) <= h) cols[cols.length - 1].push(rest[i])
      else if (cols.length < columns && heightOf([rest[i]]) <= h) cols.push([rest[i]])
      else break
    }
    return { cols, n: i }
  }
  const all = tryIn(room)
  if (all.n === rest.length) for (let h = heightOf(rest) / columns; h < room; h += LINE / 2) if (tryIn(h).n === rest.length) return tryIn(h).cols
  if (all.n || !fresh) return all.cols
  const n = Math.max(1, Math.floor(room / LINE))
  const [b] = rest
  rest.splice(0, 1, { ...b, lines: b.lines.slice(0, n) }, { lines: b.lines.slice(n) })
  return [[rest[0]]]
}

/** Verses in columns, and where these begin */
interface Columns {
  cols: Block[][]
  left: number[]
}
/** All verses next to each other in a height that is too small for the usual columns, with whole lines if possible */
function sideBySide(list: Block[], width: number, room: number): Columns | undefined {
  const whole = [2, 3, 4].map((n) => ({ n, blocks: list }))
  const broken = [2, 3].flatMap((n) => {
    const own = width / n - BETWEEN - INDENT
    if (own < NARROW) return []
    const blocks = list.map(({ no, lines }): Block => {
      const hang = new Set<number>()
      const out: string[] = []
      for (const l of lines) (widthOf(l) > own ? wrap(l, own - HANG) : [l]).forEach((x, i) => (i && hang.add(out.length), out.push(x)))
      return { no, lines: out, hang }
    })
    return [{ n, blocks }]
  })
  for (const { n, blocks } of [...whole, ...broken]) {
    if (n > list.length) continue
    const cols = fill(blocks, n, room, false)
    if (cols.flat().length < blocks.length) continue
    const widths = cols.map((c) => INDENT + Math.max(...c.flatMap((b) => b.lines.map((l, i) => widthOf(l) + (b.hang?.has(i) ? HANG : 0)))))
    const space = (width - widths.reduce((a, w) => a + w, 0)) / cols.length
    if (space >= BETWEEN - 1) return { cols, left: widths.map((_, c) => space * (c + 0.5) + widths.slice(0, c).reduce((a, w) => a + w, 0)) }
  }
}

const numbers = (re: RegExp, svg: string) => [...svg.matchAll(re)].reduce((a, m) => Math.max(a, +m[1]), 0)
/** Lower end of what is on a page */
function bottomOf(svg: string): number {
  const body = svg.slice(svg.indexOf('class="page-margin"')).replace(/<g [^>]*class="pgFoot"[\s\S]*$/, '')
  return Math.max(numbers(/[ML]\s*-?[\d.]+[ ,](-?\d+)/g, body), numbers(/ y="(-?\d+)/g, body), numbers(/translate\(-?\d+, (-?\d+)\)/g, body))
}
/** The inner coordinates of a page */
const FRAME = /(<svg [^>]*class="definition-scale"[^>]*viewBox="0 0 )(\d+) (\d+)"|(<svg [^>]*viewBox="0 0 )(\d+) (\d+)("[^>]*class="definition-scale")/

export function addStanzas(pages: string[], s: Score, room: number, continuous?: boolean): string[] {
  const list = furtherVerses(s)
  if (!list.length || !pages.length) return pages
  // everything is laid out in the usual size, on a page that is wider the smaller the words are
  const f = s.settings.lyricsSize / 100
  const width = room / f
  const at = (n: number) => Math.round(n * f)
  const font = `font-size="${at(FONT)}px" font-family="Notalizer Text"`
  const longest = Math.max(...list.flatMap((v) => v.lines.map(widthOf)))
  const columns = list.length > 1 && longest + INDENT + 300 < width / 2 ? 2 : 1
  const column = width / columns
  const own = Math.min(longest, column - INDENT)
  let rest: Block[] = list.map((v) => ({ no: v.no, lines: v.lines.flatMap((l) => wrap(l, column - INDENT)) }))
  const usual = Array.from({ length: columns }, (_, c) => c * column + Math.max(0, (column - own - INDENT) / 2))
  const draw = (cols: Block[][], top: number, left = usual) => {
    return `<g class="stanzas">${cols
      .map((col, c) => {
        let y = top / f + FONT * 0.8
        return col
          .map((b) => {
            const x = Math.round(left[c])
            const text = b.lines
              .map((l, i) => `<text x="${at(x + INDENT + (b.hang?.has(i) ? HANG : 0))}" y="${at(y + i * LINE)}" ${font}>${esc(l)}</text>`)
              .join('')
            const no = b.no ? `<text x="${at(x + INDENT - 130)}" y="${at(y)}" text-anchor="end" ${font}>${b.no}.</text>` : ''
            y += b.lines.length * LINE + GAP
            return no + text
          })
          .join('')
      })
      .join('')}</g>`
  }
  const out = [...pages]
  const page = out[out.length - 1]
  const m = FRAME.exec(page)
  const margin = Number(/class="page-margin" transform="translate\(-?\d+, (\d+)\)"/.exec(page)?.[1])
  if (!m || !margin) return pages
  const [inner, high] = [Number(m[2] ?? m[5]), Number(m[3] ?? m[6])]
  const foot = /<g [^>]*class="pgFoot"[\s\S]*?<\/text>\s*<\/g>/.exec(page)?.[0] ?? ''
  const put = (svg: string, body: string) => (svg.includes('class="pgFoot"') ? svg.replace(/(\s*<g [^>]*class="pgFoot")/, (a) => body + a) : svg.replace(/(\s*<\/g>\s*<\/svg>\s*<\/svg>\s*)$/, (a) => body + a))
  const start = bottomOf(page) + 900
  if (continuous) {
    const cols = fill(rest, columns, 1e9, true)
    const more = Math.max(0, start + Math.max(...cols.map(heightOf)) * f + 2 * margin + (foot ? 900 : 0) - high)
    let svg = put(page, draw(cols, start))
    if (!more) return [...out.slice(0, -1), svg]
    // the page grows, and the footer moves down with its end
    const outer = Number(/viewBox="0 0 [\d.]+ ([\d.]+)"/.exec(svg)![1])
    svg = svg.replace(/(viewBox="0 0 [\d.]+ )[\d.]+"/, (_a, x: string) => `${x}${Math.ceil(outer * (1 + more / high))}"`)
    svg = svg.replace(FRAME, (a) => a.replace(` ${high}"`, ` ${Math.round(high + more)}"`))
    if (foot) svg = svg.replace(/(<g [^>]*class="pgFoot")/, (a) => `${a} transform="translate(0, ${Math.round(more)})"`)
    return [...out.slice(0, -1), svg]
  }
  const end = high - 2 * margin - (foot ? 700 : 0)
  const step = (top: number, fresh: boolean) => {
    const cols = fill(rest, columns, (end - top) / f, fresh)
    rest = rest.slice(cols.flat().length)
    return cols
  }
  // next to each other if that saves a page
  const here = (end - start) / f
  const beside = here > LINE && fill(rest, columns, here, false).flat().length < rest.length ? sideBySide(list, width, here) : undefined
  if (beside) return [...out.slice(0, -1), put(page, draw(beside.cols, start, beside.left))]
  if (end - start > LINE * 2 * f) {
    const cols = step(start, false)
    if (cols[0].length) out[out.length - 1] = put(page, draw(cols, start))
  }
  // an empty page like the others
  const head = page.slice(0, page.indexOf('>', page.indexOf('class="page-margin"')) + 1).replace(/<defs>[\s\S]*?<\/defs>/, '')
  while (rest.length && inner) out.push(`${head}${draw(step(0, true), 0)}${foot.replace(/ id="[^"]*"/g, '')}</g></svg></svg>`)
  return out
}
