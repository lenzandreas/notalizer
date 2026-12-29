/** Verovio wrapper shared by the render worker, exporters and tests. */
import createVerovioModule from 'verovio/wasm'
import { VerovioToolkit } from 'verovio/esm'
import { capoChord, chordLabel, voicingFor } from '../model/chords'
import { keyAt, measureLen } from '../model/score'
import { chooseLines } from './lines'
import { articId, diagramStrings, tabId } from '../model/tab'
import { asPrinted } from '../model/song-print'
import { voiceWithWords } from '../model/verses'
import type { Artic, ChordSym, Score } from '../model/types'
import { meiParts, TAB_DYN, TAB_HELD, TAB_SLASH, tabsOf, toMei, type Tabs } from '../io/mei'
import { once } from '../io/once'
import { esc } from '../io/xml'
import { fretDiagram } from './fretdiagram'
import { blocksIn, cut, signsIn, type Drawing, type Patch } from './sheet'
import { addStanzas } from './stanzas'

export interface EngraveOptions {
  parts?: number[]
  /** One endless page without breaks between pages */
  continuous?: boolean
  /** Page width in 1/10 mm when continuous */
  width?: number
  /** Omit ids and interaction hints */
  forExport?: boolean
}
export interface Engraving {
  pages: string[]
  /** Page size in mm */
  width: number
  height: number
  /** One page of any height */
  continuous?: boolean
}
export const PAPER = { a4: { width: 210, height: 297 }, letter: { width: 216, height: 279 } }

export const toolkit = once(async () => new VerovioToolkit(await createVerovioModule()))

/** What every way of engraving begins with */
function prepare(score: Score, o: EngraveOptions) {
  const s = asPrinted(score)
  const paper = PAPER[s.settings.paper]
  const width = o.continuous && o.width ? o.width / 10 : paper.width
  // on the screen a page that is as wide as the window needs no wide margin; on paper there is a little less above and below
  const margin = o.continuous ? 60 : s.settings.margin * 10
  const edge = o.continuous ? 60 : margin - 10
  const inline = s.settings.diagrams === 'inline'
  const topList = s.settings.diagrams === 'top' ? usedChords(s, o.parts) : []
  // Verovio's staff is 7.2 mm high in a page measured in 1/10 mm; smaller staves need a larger virtual page
  const k = 100 / s.settings.staffSize
  const innerWidth = (width * 10 - 2 * margin) * k * 10
  const perRow = Math.max(1, Math.floor(innerWidth / TOP_CELL))
  const rows = Math.ceil(topList.length / perRow)
  const tabs = tabsOf(s, o.parts)
  const mei = { tabs, parts: o.parts, diagrams: inline, topSpace: rows && rows * TOP_LINES + 1, headWidth: innerWidth / 10 }
  const words = { lyricSize: (4.2 * s.settings.lyricsSize) / 100 }
  const layout = {
    ...COMMON,
    ...words,
    adjustPageWidth: false,
    pageWidth: Math.round(width * 10 * k),
    pageHeight: o.continuous ? 60000 : Math.round(paper.height * 10 * k),
    pageMarginLeft: Math.round(margin * k),
    pageMarginRight: Math.round(margin * k),
    pageMarginTop: Math.round(edge * k),
    pageMarginBottom: Math.round(edge * k),
    breaks: 'line',
    header: 'auto',
    footer: s.copyright ? 'always' : 'none',
    adjustPageHeight: !!o.continuous,
    spacingSystem: Math.round((8 * s.settings.lineSpace) / 100),
    spacingStaff: 9,
  } as const
  return { s, paper, width, edge, inline, topList, k, innerWidth, perRow, tabs, mei, words, layout }
}
const COMMON = {
  scale: 40,
  svgViewBox: true,
  svgHtml5: false,
  svgFormatRaw: true,
  lyricTopMinMargin: 3,
  smuflTextFont: 'none',
  condense: 'none',
  justifyVertically: false,
} as const

export async function engrave(score: Score, o: EngraveOptions = {}): Promise<Engraving> {
  return (await layOut(score, o)).eng
}
async function layOut(score: Score, o: EngraveOptions) {
  const t = await toolkit()
  const { s, paper, width, edge, inline, topList, k, innerWidth, perRow, tabs, mei, words, layout } = prepare(score, o)
  // first pass: everything on one line, to learn how wide each measure wants to be
  const bare = { breaks: 'none', header: 'none', footer: 'none', pageMarginLeft: 0, pageMarginRight: 0 } as const
  t.setOptions({ ...COMMON, ...words, ...bare, adjustPageWidth: true, adjustPageHeight: true })
  t.loadData(toMei(s, { ...mei, breaks: new Map() }))
  const { widths, indent } = measureWidths(t.renderToSVG(1), s.measures.length)
  // chord names do not push notes apart in Verovio, so bars with several of them get more room
  s.parts.forEach((p, i) => {
    if (o.parts && !o.parts.includes(i)) return
    p.measures.forEach((pm, m) => {
      const len = measureLen(s, m)
      const need = Math.max(0, ...pm.chords.map((c, j) => (Math.max(inline ? 1000 : 0, chordLabel(capoChord(c, s.settings.capo)).length * 230 + 200) * len) / ((pm.chords[j + 1]?.tick ?? len) - c.tick || len)))
      widths[m] = Math.max(widths[m], need)
    })
  })
  const staves = s.parts.reduce((a, p, i) => a + (!o.parts || o.parts.includes(i) ? p.clefs.length : 0), [...tabs.values()].filter((x) => !x.only).length)
  const prefix = 700 + Math.abs(keyAt(s, 0).fifths) * 180
  const breaks: Breaks = new Map(chooseLines(s, widths, innerWidth - indent * 0.6, prefix, staves).map((m) => [m, 'system']))
  const load = (options: object) => {
    t.setOptions(options)
    const text = toMei(s, { ...mei, breaks })
    t.loadData(text)
    const own = idsIn(text)
    return Array.from({ length: t.getPageCount() }, (_, i) => steady(t.renderToSVG(i + 1), own, i))
  }
  let svgs = load(layout)
  if (!o.continuous && s.measures.some((m, i) => i && m.break === 'page')) {
    const pageInner = (paper.height * 10 - 2 * edge) * k * 10
    choosePages(s, svgs, breaks, pageInner, tabs)
    svgs = load({ ...layout, breaks: 'encoded' })
  }
  const finished = svgs.map((svg, i) => finish(finishTabs(svg, s, tabs), s, inline, i === 0 ? topList : [], perRow, innerWidth))
  // a part that is not sung needs no verses
  const singer = voiceWithWords(s)?.part
  const pages = !o.parts || singer === undefined || o.parts.includes(singer) ? addStanzas(finished, s, innerWidth, o.continuous) : finished
  const eng: Engraving = { pages, width, height: paper.height, continuous: o.continuous }
  return { eng, breaks }
}
type Breaks = Map<number, 'system' | 'page'>
const idsIn = (mei: string) => new Set([...mei.matchAll(/xml:id="([^"]+)"/g)].map((m) => m[1]))
/**
 * Verovio gives everything without an id a new one each time. Only ours are kept, so that what has not changed is
 * the same text again; signs are called by their code.
 */
function steady(svg: string, own: Set<string>, page: number): string {
  const root = /<svg [^>]*?\bid="([^"]+)"/.exec(svg)![1]
  return svg
    .replace(/ id="([^"]+)"/g, (all, id: string) => (id === root ? ` id="nz-page-${page}"` : own.has(id) ? all : id.endsWith(`-${root}`) ? ` id="${id.slice(0, -root.length - 1)}"` : ''))
    .replace(/ class="(\w+MilestoneEnd) [^"]*"/g, ' class="$1"')
    .replace(/( class="[^"]*?) id-[^" ]+/g, '$1')
    .replaceAll(`-${root}"`, '"')
    .replaceAll(`#${root} `, `#nz-page-${page} `)
}

/** What the last drawing for the screen was made of */
interface Memory {
  /** The options and settings it depends on */
  key: string
  open: string
  bars: string[]
  breaks: Breaks
  /** Where the lines stand, by their first bar, and the height of their first staff */
  lines: Map<number, { page: number; block: number; y: number }>
}
let memory: Memory | undefined
const keyOf = (s: Score, o: EngraveOptions) => JSON.stringify([o, s.settings, s.copyright])
/** The first bar of a line, and the height of the top line of its first staff */
const START = /<g [^>]*id="(?:st|tab)-(\d+)-\d+-\d+"[^>]*>\s*<path [^>]*\bd="M-?\d+ (-?\d+)/

/** Engraves the score for the screen. */
export async function draw(score: Score, o: EngraveOptions): Promise<Drawing> {
  memory = undefined
  const { eng, breaks } = await layOut(score, o)
  const { pages, ...rest } = eng
  const sheets = pages.map(cut)
  const lines: Memory['lines'] = new Map()
  sheets.forEach((q, page) =>
    q.blocks.forEach((b, block) => {
      const at = START.exec(b)
      if (at) lines.set(+at[1], { page, block, y: +at[2] })
    }),
  )
  const { s, mei } = prepare(score, o)
  const { open, bars } = meiParts(s, { ...mei, breaks })
  memory = { key: keyOf(s, o), open: open(0), bars, breaks, lines }
  return { ...rest, sheets }
}
/** Bars around a line that are engraved with it, for ties and slurs that come from there or go there */
const AROUND = 12
/**
 * Engraves only the lines with changed bars, as if all lines began and ended where they did before. Returns nothing
 * when more has changed, or when a line depends on bars far away.
 */
export async function redraw(score: Score, o: EngraveOptions): Promise<Patch | undefined> {
  const old = memory
  if (!old) return
  const { s, tabs, mei, inline, layout, perRow, innerWidth } = prepare(score, o)
  if (old.key !== keyOf(s, o) || old.bars.length !== s.measures.length) return
  const { open, bars, close } = meiParts(s, { ...mei, breaks: old.breaks })
  if (open(0) !== old.open) return
  const starts = [0, ...old.breaks.keys()].sort((a, b) => a - b)
  const changed = new Set(bars.flatMap((b, m) => (b === old.bars[m] ? [] : [starts.findLast((x) => x <= m)!])))
  if (!changed.size || changed.size > 2) return
  const t = await toolkit()
  const patch: Patch = { lines: [], signs: {} }
  for (const a of changed) {
    const at = old.lines.get(a)
    const end = starts.find((x) => x > a) ?? bars.length
    const range = at && around(s, o, a, end)
    if (!range) return
    const [from, to] = range
    const text = open(from) + bars.slice(from, to).join('').replace(/^<[sp]b\/>/, '').replaceAll('<pb/>', '<sb/>') + close
    t.setOptions({ ...layout, header: 'none', footer: 'none', pageHeight: 60000, adjustPageHeight: true })
    if (!t.loadData(text)) return
    const svg = finish(finishTabs(steady(t.renderToSVG(1), idsIn(text), 0), s, tabs), s, inline, [], perRow, innerWidth)
    const line = blocksIn(svg).map(([x, y]) => svg.slice(x, y)).find((b) => Number(START.exec(b)?.[1]) === a)
    if (!line) return
    const by = at.y - Number(START.exec(line)![2])
    patch.lines.push({ page: at.page, block: at.block, svg: by ? line.replace('<g ', `<g transform="translate(0, ${by})" `) : line })
    Object.assign(patch.signs, signsIn(svg))
  }
  memory = { ...old, bars }
  return patch
}
/** The bars to engrave with those from a to b, so that what crosses the ends of the line is whole */
function around(s: Score, o: EngraveOptions, a: number, b: number): [number, number] | undefined {
  let [from, to] = [Math.max(0, a - 1), Math.min(s.measures.length, b + 1)]
  s.parts.forEach((p, i) => {
    if (!p.spans.length || (o.parts && !o.parts.includes(i))) return
    const bar = new Map(p.measures.flatMap((pm, m) => pm.staves.flat(2).map((e) => [e.id, m] as const)))
    for (const sp of p.spans) {
      const [x, y] = [bar.get(sp.start), bar.get(sp.end)]
      if (x === undefined || y === undefined || y < a || x >= b) continue
      from = Math.min(from, x)
      to = Math.max(to, y + 1)
    }
  })
  // endings are not cut apart
  const volta = (m: number) => s.measures[m]?.volta?.join()
  while (from > 0 && volta(from) && volta(from) === volta(from - 1)) from--
  while (to < s.measures.length && volta(to) && volta(to) === volta(to - 1)) to++
  return a - from > AROUND || to - b > AROUND ? undefined : [from, to]
}
/** The lines of every staff on a page; those of tablature have gaps for the numbers */
const STAFF = /<g [^>]*id="(st|tab)-(\d+)-(\d+)-\d+"[^>]*>((?:\s*<path [^>]*\/>)+)/g
const linesOf = (paths: string) => [...paths.matchAll(/M(-?\d+) (-?\d+) L(-?\d+)/g)].map(([, a, y, b]) => ({ a: +a, b: +b, y: +y }))
function* staffLines(svg: string) {
  for (const [, kind, m, part, paths] of svg.matchAll(STAFF)) {
    const lines = linesOf(paths)
    yield { tab: kind === 'tab', m: +m, part: +part, a: lines[0].a, b: Math.max(...lines.map((l) => l.b)), y: lines[0].y }
  }
}

function measureWidths(svg: string, n: number) {
  const widths = Array<number>(n).fill(0)
  let indent = 0
  for (const { m, a, b } of staffLines(svg)) {
    widths[m] = Math.max(widths[m], b - a)
    if (m === 0) indent = a
  }
  return { widths, indent }
}
/** Turns line breaks into page breaks where the user asked for one or the page is full. */
function choosePages(s: Score, svgs: string[], breaks: Map<number, 'system' | 'page'>, room: number, tabs: Tabs) {
  const starts = [0, ...breaks.keys()]
  // vertical position of every line, and its distance to the next one
  const at = new Map<number, { page: number; y: number; bottom: number }>()
  // how far the words under a line reach, by its first bar
  const words = new Map<number, number>()
  svgs.forEach((svg, page) => {
    for (const [a, b] of blocksIn(svg)) {
      const block = svg.slice(a, b)
      const start = START.exec(block)
      if (start) words.set(+start[1], Math.max(0, ...[...block.matchAll(/<text [^>]*\by="(-?\d+)"/g)].map((x) => +x[1] + 120)))
    }
    for (const { m, part, y, tab } of staffLines(svg)) {
      const e = at.get(m) ?? { page, y: Infinity, bottom: 0 }
      at.set(m, { page, y: Math.min(e.y, y), bottom: Math.max(e.bottom, y + (tab ? (tabs.get(part)!.open.length - 1) * 315 : 720)) })
    }
  })
  const pitch = starts.map((m, i) => {
    const a = at.get(m)!
    const b = at.get(starts[i + 1])
    return b && b.page === a.page ? b.y - a.y : Math.max(a.bottom + 1700, (words.get(m) ?? 0) + 1300) - a.y + ((s.settings.lineSpace - 100) / 100) * 720
  })
  let y = at.get(0)!.y
  starts.forEach((m, i) => {
    const own = Math.max(at.get(m)!.bottom + 600, words.get(m) ?? 0) - at.get(m)!.y
    if (i && (s.measures[m].break === 'page' || y + own > room)) {
      breaks.set(m, 'page')
      y = 900
    }
    y += pitch[i]
  })
}
/** Cell width and text lines per row of the chord overview, in SVG units. */
const TOP_CELL = 1500
const TOP_LINES = 4
const TOP_GRID = 140

export function usedChords(s: Score, parts?: number[]) {
  const out = new Map<string, { label: string; chord: ChordSym }>()
  s.parts.forEach((p, i) => {
    if (parts && !parts.includes(i)) return
    for (const m of p.measures) for (const c of m.chords) {
      const cc = capoChord(c, s.settings.capo)
      const label = `${cc.root.step}${cc.root.alter}${cc.kind}/${cc.bass?.step ?? ''}${cc.bass?.alter ?? ''}`
      if (!out.has(label)) out.set(label, { label, chord: c })
    }
  })
  return [...out.values()]
}

/** Room for a number of 324 or 240 units on its line */
const half = (fret: number, small = false) => (small ? 30 + 60 * String(fret).length : 45 + 81 * String(fret).length)
interface TabStaff {
  /** Left and right end, and the height of every line from the top */
  a: number
  b: number
  ys: number[]
  /** Where the lines are broken for numbers and letters */
  gaps: [number, number][][]
  extra: string
}
const TAB_STAFF = /(<g [^>]*id="tab-(\d+)-(\d+)-0"[^>]*>)((?:\s*<path [^>]*\/>)+)/g
/**
 * What Verovio leaves to do in tablature: it gives grace notes a length of their own, so their small numbers are put in
 * afterwards, as are the signs for playing; tied notes and slashes come as placeholders; and lines are broken for words below them.
 */
function finishTabs(svg: string, s: Score, tabs: Tabs): string {
  if (!tabs.size) return svg
  const at = new Map<string, number>()
  for (const [, id, x] of svg.matchAll(/id="([^"]+)" class="note"[^>]*>\s*<text x="(-?\d+)"/g)) at.set(id, +x)
  for (const [, id, x] of svg.matchAll(/id="([^"]+)" class="note"[^>]*>\s*<g [^>]*class="notehead"[^>]*>\s*<use [^>]*translate\((-?\d+)/g)) at.set(id, +x + 95)
  const staves = new Map<string, TabStaff>()
  /** Where a number stands, and half its width */
  const spots = new Map<string, { staff: TabStaff; x: number; w: number }>()
  for (const [, , m, part, paths] of svg.matchAll(TAB_STAFF)) {
    const tab = tabs.get(+part)
    if (!tab) continue
    const old = linesOf(paths)
    const ys = [...new Set(old.map((l) => l.y))].sort((p, q) => p - q)
    const staff: TabStaff = { a: old[0].a, b: Math.max(...old.map((l) => l.b)), ys, gaps: ys.map(() => []), extra: '' }
    staves.set(`${m}.${part}`, staff)
    const put = (id: string, x: number, small = false) => {
      const { string, fret } = tab.frets.get(id)!
      const w = half(fret, small)
      staff.gaps[string - 1]?.push([x - w, x + w])
      spots.set(id, { staff, x, w })
      if (small) staff.extra += `<g id="${tabId(id)}" class="note"><text x="${x}" y="${ys[string - 1] + 80}" text-anchor="middle" font-size="0px"><tspan font-size="240px">${fret}</tspan></text></g>`
    }
    for (const e of s.parts[+part].measures[+m].staves[0].flat()) {
      for (const n of e.notes) if (at.has(tabId(n.id)) && tab.frets.has(n.id)) put(n.id, at.get(tabId(n.id))!)
      // without the notes above, grace notes stand in a row before the number
      let left = Math.min(...e.notes.flatMap((n) => (spots.has(n.id) ? [spots.get(n.id)!.x - spots.get(n.id)!.w] : [])))
      for (const g of [...(e.graces ?? [])].reverse()) {
        const notes = g.notes.filter((n) => tab.frets.has(n.id))
        const w = Math.max(0, ...notes.map((n) => half(tab.frets.get(n.id)!.fret, true)))
        for (const n of notes) {
          const x = tab.only ? left - w - 20 : at.get(n.id)
          if (x !== undefined && Number.isFinite(x)) put(n.id, x, true)
        }
        left -= 2 * w + 20
      }
    }
  }
  for (const tab of tabs.values())
    for (const sign of tab.signs) {
      const { string } = tab.frets.get(sign.id)!
      const [p, q] = [spots.get(sign.id), sign.to ? spots.get(sign.to) : undefined]
      if (typeof sign.kind === 'number') {
        if (p) p.staff.extra += bend(p.x + p.w + 20, p.staff.ys[string - 1], p.staff.ys[0], sign.kind)
        continue
      }
      const line = (staff: TabStaff, from: number, to: number, whole: boolean) => {
        const y = staff.ys[string - 1]
        const rise = tab.frets.get(sign.to!)!.fret > tab.frets.get(sign.id)!.fret ? 60 : -60
        if (sign.kind === 'S') staff.extra += `<path class="play" d="M${from} ${y + rise} L${to} ${y - rise}" stroke="currentColor" stroke-width="30" fill="none"/>`
        else {
          const mid = Math.round((from + to) / 2)
          staff.extra += `<path class="play" d="M${from} ${y - 135} Q${mid} ${y - 275} ${to} ${y - 135} Q${mid} ${y - 235} ${from} ${y - 135} Z" stroke="currentColor" stroke-width="10" fill="currentColor"/>`
          if (!whole) return
          staff.extra += `<text class="play" x="${mid}" y="${y - 245}" text-anchor="middle" font-size="210px" fill="currentColor">${sign.kind}</text>`
          staff.gaps[string - 2]?.push([mid - 90, mid + 90])
        }
      }
      // slides end at the numbers, arcs go from the middle of one to the other
      const [l, r] = sign.kind === 'S' ? [(p?.w ?? 0) + 25, (q?.w ?? 0) + 25] : [45, 45]
      if (p && q && p.staff.ys[0] === q.staff.ys[0] && q.x > p.x) line(p.staff, p.x + l, Math.max(p.x + l + 60, q.x - r), true)
      else {
        // the next note is on another line of the page, or on another page
        if (p) line(p.staff, p.x + l, Math.max(p.x + l + 200, p.staff.b - 30), true)
        if (q) line(q.staff, q.x - r - 330, q.x - r, false)
      }
    }
  const hyphen = Math.round(3.78 * s.settings.lyricsSize)
  const marked = new Map([...tabs.keys()].flatMap((i) => s.parts[i].measures.flatMap((pm) => pm.staves[0].flatMap((v, vi) => v.map((e) => [e.id, { artics: e.artics, below: vi % 2 > 0 }] as const)))))
  svg = svg.replace(TAB_STAFF, (all, open: string, m: string, part: string, paths: string) => {
    const staff = staves.get(`${m}.${part}`)
    if (!staff) return all
    const width = /stroke-width="(\d+)"/.exec(paths)![1]
    const lines = staff.ys.flatMap((y, i) => {
      let from = staff.a
      const out: string[] = []
      for (const [p, q] of [...staff.gaps[i].sort((g, h) => g[0] - h[0]), [staff.b, staff.b]]) {
        if (p > from) out.push(`<path d="M${from} ${y} L${p} ${y}" stroke-width="${width}" />`)
        from = Math.max(from, q)
      }
      return out
    })
    return open + lines.join('') + staff.extra
  })
  return svg
    .replace(new RegExp(`(<g id="(${TAB_SLASH}|${TAB_HELD})[^"]*"[^>]*>)\\s*<text x="(-?\\d+)" y="(-?\\d+)"[\\s\\S]*?</text>`, 'g'), (_all, open: string, kind: string, x: string, y: string) => open + (kind === TAB_SLASH ? `<path d="M${+x - 110} ${+y + 170} L${+x + 110} ${+y - 390}" stroke-width="80" />` : ''))
    .replace(new RegExp(`<g id="${TAB_DYN}[\\s\\S]*?</g>`, 'g'), (g) => g.replace(/scale\(([\d.]+), [\d.]+\)/g, (_a, n: string) => `scale(${(+n / 1.75).toFixed(2)}, ${(+n / 1.75).toFixed(2)})`))
    .replace(new RegExp(`(<g id="${articId('')}([^"]+)"[^>]*>)([\\s\\S]*?)</g>`, 'g'), (_all, open: string, id: string, body: string) => {
      const { artics = [], below } = marked.get(id)!
      const ys = [...body.matchAll(/ y="(-?\d+)"/g)].map((q) => +q[1])
      return open + articulations(artics, +/ x="(-?\d+)"/.exec(body)![1], below ? Math.min(...ys) - 130 : Math.max(...ys), below) + '</g>'
    })
    // hyphens between syllables, which are smaller elsewhere
    .replace(/font-size="(\d+)px">-</g, (all, n: string) => (+n > hyphen + 22 ? `font-size="${hyphen}px">-<` : all))
    // plain slashes have no rhythm
    .replace(/(<g id="sl-[^"]*" class="tabGrp"[^>]*>\s*)<g [^>]*class="tabDurSym"[^>]*>(?:\s*<g [^>]*class="stem"[^>]*>[\s\S]*?<\/g>)?\s*<\/g>/g, '$1')
}
/** Articulations over the end of a stem or under it, dots and lines next to it */
function articulations(list: Artic[], x: number, y: number, below: boolean): string {
  const out: string[] = []
  for (const a of ['stacc', 'ten', 'acc', 'marc'] as const) {
    if (!list.includes(a)) continue
    const h = { stacc: 80, ten: 34, acc: 160, marc: 200 }[a]
    const [top, end] = below ? [y, y + h] : [y - h, y]
    const mid = (top + end) / 2
    const line = (d: string, width: number) => `<path d="${d}" stroke="currentColor" stroke-width="${width}" fill="none"/>`
    if (a === 'stacc') out.push(`<path d="M${x - 40} ${mid} A40 40 0 1 1 ${x + 40} ${mid} A40 40 0 1 1 ${x - 40} ${mid} Z" stroke="none" fill="currentColor"/>`)
    else if (a === 'ten') out.push(line(`M${x - 115} ${mid} L${x + 115} ${mid}`, 34))
    else if (a === 'acc') out.push(line(`M${x - 125} ${top + 12} L${x + 125} ${mid} L${x - 125} ${end - 12}`, 26))
    else out.push(line(`M${x - 80} ${end} L${x} ${top + 30} L${x + 80} ${end}`, 36))
    y += (below ? 1 : -1) * (h + 70)
  }
  return out.join('')
}
/** An arrow from a number up over the staff, with how far to bend */
function bend(x: number, y: number, top: number, by: 1 | 2 | 3): string {
  const [tx, ty] = [x + 130, top - 210]
  return (
    `<path class="play" d="M${x} ${y} Q${tx} ${y} ${tx} ${Math.min(y - 130, ty + 90)} L${tx} ${ty + 70}" stroke="currentColor" stroke-width="25" fill="none"/>` +
    `<path class="play" d="M${tx - 48} ${ty + 95} L${tx + 48} ${ty + 95} L${tx} ${ty} Z" stroke="none" fill="currentColor"/>` +
    `<text class="play" x="${tx}" y="${ty - 45}" text-anchor="middle" font-size="210px" fill="currentColor">${{ 1: '½', 2: 'full', 3: '1½' }[by]}</text>`
  )
}
/** Verovio typesets accidentals in chord names with figured-bass glyphs; these are their text equivalents. */
const ACCIDENTALS = ['♭♭', '♭', '♮', '♯', '♯♯']

function finish(svg: string, s: Score, inline: boolean, top: { label: string; chord: ChordSym }[], perRow: number, inner: number): string {
  // accidentals and signs come from our own text font, which is also embedded in PDFs
  svg = svg.replace(/<tspan font-family="Leipzig"([^>]*?)font-size="([\d.]+)px">([\uEA63-\uEA67])/g, (_a, rest: string, size: string, c: string) => `<tspan font-family="Notalizer Text"${rest}font-size="${Math.round(+size * 0.525)}px">${ACCIDENTALS[c.charCodeAt(0) - 0xea63]}`)
  const strings = diagramStrings(s)
  svg = svg.replaceAll('font-family="Leipzig"', 'font-family="Notalizer Text"')
  if (inline) {
    const chords = new Map(s.parts.flatMap((p) => p.measures.flatMap((m) => m.chords.map((c) => [c.id, c] as const))))
    svg = svg.replace(/<g id="fd-([^"]+)"[^>]*>[\s\S]*?<text x="(-?[\d.]+)" y="(-?[\d.]+)"[\s\S]*?<\/text>\s*<\/g>/g, (_all, id: string, x: string, y: string) => {
      const c = chords.get(id)
      const v = c && voicingFor(c, strings, s.settings.capo)
      return v ? `<g id="fd-${id}" class="fret">${fretDiagram(v, +x + 40, +y - 120, 118)}</g>` : ''
    })
  }
  if (top.length) {
    svg = svg.replace(/(<g [^>]*class="pgHead"[^>]*>)([\s\S]*?)<\/g>/, (_all, open: string, body: string) => {
      const ys = [...body.matchAll(/ x="0" y="([\d.]+)"/g)].map((m) => +m[1])
      const lines = Math.ceil(top.length / perRow) * TOP_LINES
      const y0 = (ys[ys.length - lines] ?? 1300) + 40
      const boxes = top.map(({ chord }, i) => {
        const x = (i % perRow) * TOP_CELL + 200
        const y = y0 + Math.floor(i / perRow) * TOP_LINES * 386
        const v = voicingFor(chord, strings, s.settings.capo)
        const name = `<text x="${x + ((strings.length - 1) * TOP_GRID) / 2}" y="${y}" text-anchor="middle" font-size="380px" font-family="Notalizer Text">${esc(chordLabel(capoChord(chord, s.settings.capo)))}</text>`
        return `<g class="fret overview" data-chord="${chord.id}">${name}${v ? fretDiagram(v, x, y + 310, TOP_GRID) : ''}</g>`
      })
      const capo = s.settings.capo ? `<text x="${inner}" y="${y0}" text-anchor="end" font-size="340px" font-family="Notalizer Text">Capo ${s.settings.capo}</text>` : ''
      return open + body + boxes.join('') + capo + '</g>'
    })
  }
  return svg
}
