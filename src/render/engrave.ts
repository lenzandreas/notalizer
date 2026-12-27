/** Verovio wrapper shared by the render worker, exporters and tests. */
import createVerovioModule from 'verovio/wasm'
import { VerovioToolkit } from 'verovio/esm'
import { capoChord, chordLabel, voicingFor } from '../model/chords'
import { keyAt, measureLen } from '../model/score'
import { chooseLines } from './lines'
import { diagramStrings, tabId } from '../model/tab'
import type { ChordSym, Score } from '../model/types'
import { esc, TAB_DYN, TAB_HELD, TAB_SLASH, tabsOf, toMei, type Tabs } from '../io/mei'
import { fretDiagram } from './fretdiagram'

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

let tk: Promise<VerovioToolkit> | undefined
export const toolkit = () => (tk ??= createVerovioModule().then((m) => new VerovioToolkit(m)))

export async function engrave(s: Score, o: EngraveOptions = {}): Promise<Engraving> {
  const t = await toolkit()
  const paper = PAPER[s.settings.paper]
  const width = o.continuous && o.width ? o.width / 10 : paper.width
  const margin = o.continuous ? 60 : 120
  const inline = s.settings.diagrams === 'inline'
  const topList = s.settings.diagrams === 'top' ? usedChords(s, o.parts) : []
  // Verovio's staff is 7.2 mm high in a page measured in 1/10 mm; smaller staves need a larger virtual page
  const k = 100 / s.settings.staffSize
  const innerWidth = (width * 10 - 2 * margin) * k * 10
  const perRow = Math.max(1, Math.floor(innerWidth / TOP_CELL))
  const rows = Math.ceil(topList.length / perRow)
  const tabs = tabsOf(s, o.parts)
  const mei = { tabs, parts: o.parts, diagrams: inline, topSpace: rows && rows * TOP_LINES + 1, headWidth: innerWidth / 10 }
  const common = {
    scale: 40,
    svgViewBox: true,
    svgHtml5: false,
    lyricSize: 4.2,
    lyricTopMinMargin: 3,
    smuflTextFont: 'none',
    condense: 'none',
    justifyVertically: false,
  } as const
  // first pass: everything on one line, to learn how wide each measure wants to be
  t.setOptions({ ...common, breaks: 'none', header: 'none', footer: 'none', adjustPageWidth: true, adjustPageHeight: true, pageMarginLeft: 0, pageMarginRight: 0 })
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
  const breaks = new Map<number, 'system' | 'page'>(chooseLines(s, widths, innerWidth - indent * 0.6, prefix, staves).map((m) => [m, 'system']))
  const layout = {
    ...common,
    adjustPageWidth: false,
    pageWidth: Math.round(width * 10 * k),
    pageHeight: o.continuous ? 60000 : Math.round(paper.height * 10 * k),
    pageMarginLeft: Math.round(margin * k),
    pageMarginRight: Math.round(margin * k),
    pageMarginTop: Math.round((o.continuous ? 60 : 110) * k),
    pageMarginBottom: Math.round((o.continuous ? 60 : 110) * k),
    breaks: 'line',
    header: 'auto',
    footer: s.copyright ? 'always' : 'none',
    adjustPageHeight: !!o.continuous,
    spacingSystem: 8,
    spacingStaff: 9,
  } as const
  t.setOptions(layout)
  t.loadData(toMei(s, { ...mei, breaks }))
  let svgs = Array.from({ length: t.getPageCount() }, (_, i) => t.renderToSVG(i + 1))
  if (!o.continuous && s.measures.some((m, i) => i && m.break === 'page')) {
    const pageInner = (paper.height * 10 - 220) * k * 10
    choosePages(s, svgs, breaks, pageInner, tabs)
    t.setOptions({ ...layout, breaks: 'encoded' })
    t.loadData(toMei(s, { ...mei, breaks }))
    svgs = Array.from({ length: t.getPageCount() }, (_, i) => t.renderToSVG(i + 1))
  }
  const pages = svgs.map((svg, i) => finish(finishTabs(svg, s, tabs), s, inline, i === 0 ? topList : [], perRow, innerWidth))
  return { pages, width, height: paper.height, continuous: o.continuous }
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
  svgs.forEach((svg, page) => {
    for (const { m, part, y, tab } of staffLines(svg)) {
      const e = at.get(m) ?? { page, y: Infinity, bottom: 0 }
      at.set(m, { page, y: Math.min(e.y, y), bottom: Math.max(e.bottom, y + (tab ? (tabs.get(part)!.open.length - 1) * 315 : 720)) })
    }
  })
  const pitch = starts.map((m, i) => {
    const a = at.get(m)!
    const b = at.get(starts[i + 1])
    return b && b.page === a.page ? b.y - a.y : a.bottom - a.y + 1700
  })
  let y = at.get(0)!.y
  starts.forEach((m, i) => {
    const own = at.get(m)!.bottom - at.get(m)!.y
    if (i && (s.measures[m].break === 'page' || y + own + 600 > room)) {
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
/**
 * What Verovio leaves to do in tablature: it gives grace notes a length of their own, so their small numbers are put in
 * afterwards; tied notes and slashes come as placeholders; and lines are broken for words below them.
 */
function finishTabs(svg: string, s: Score, tabs: Tabs): string {
  if (!tabs.size) return svg
  const at = new Map<string, { x: number; y: number }>()
  for (const [, id, x, y] of svg.matchAll(/id="([^"]+)" class="note"[^>]*>\s*<text x="(-?\d+)" y="(-?\d+)"/g)) at.set(id, { x: +x, y: +y })
  for (const [, id, x] of svg.matchAll(/id="([^"]+)" class="note"[^>]*>\s*<g [^>]*class="notehead"[^>]*>\s*<use [^>]*translate\((-?\d+)/g)) at.set(id, { x: +x + 95, y: 0 })
  svg = svg.replace(/(<g [^>]*id="tab-(\d+)-(\d+)-0"[^>]*>)((?:\s*<path [^>]*\/>)+)/g, (all, open: string, m: string, part: string, paths: string) => {
    const tab = tabs.get(+part)
    if (!tab) return all
    const old = linesOf(paths)
    const [a, b] = [old[0].a, Math.max(...old.map((l) => l.b))]
    const ys = [...new Set(old.map((l) => l.y))].sort((p, q) => p - q)
    const gaps = ys.map(() => [] as [number, number][])
    let graces = ''
    for (const e of s.parts[+part].measures[+m].staves[0].flat()) {
      const own = e.notes.flatMap((n) => {
        const f = at.has(tabId(n.id)) ? tab.frets.get(n.id) : undefined
        if (!f) return []
        const { x } = at.get(tabId(n.id))!
        gaps[f.string - 1]?.push([x - half(f.fret), x + half(f.fret)])
        return [x - half(f.fret)]
      })
      const small = (e.graces ?? []).flatMap((g) => g.notes.filter((n) => tab.frets.has(n.id)).map((n) => ({ n, g, ...tab.frets.get(n.id)! })))
      // without the notes above, they stand in a row before the number
      const row = new Map<string, number>()
      let left = Math.min(...own)
      for (const g of [...(e.graces ?? [])].reverse()) {
        const wide = Math.max(0, ...small.filter((q) => q.g === g).map((q) => half(q.fret, true)))
        row.set(g.id, left - wide - 20)
        left -= 2 * wide + 20
      }
      for (const q of small) {
        const x = (tab.only ? row.get(q.g.id) : at.get(q.n.id)?.x) ?? NaN
        const y = ys[q.string - 1]
        if (!Number.isFinite(x) || y === undefined) continue
        gaps[q.string - 1].push([x - half(q.fret, true), x + half(q.fret, true)])
        graces += `<g id="${tabId(q.n.id)}" class="note"><text x="${x}" y="${y + 80}" text-anchor="middle" font-size="0px"><tspan font-size="240px">${q.fret}</tspan></text></g>`
      }
    }
    const width = /stroke-width="(\d+)"/.exec(paths)![1]
    const lines = ys.flatMap((y, i) => {
      let from = a
      const out: string[] = []
      for (const [p, q] of [...gaps[i].sort((g, h) => g[0] - h[0]), [b, b]]) {
        if (p > from) out.push(`<path d="M${from} ${y} L${p} ${y}" stroke-width="${width}" />`)
        from = Math.max(from, q)
      }
      return out
    })
    return open + lines.join('') + graces
  })
  return svg
    .replace(new RegExp(`(<g id="(${TAB_SLASH}|${TAB_HELD})[^"]*"[^>]*>)\\s*<text x="(-?\\d+)" y="(-?\\d+)"[\\s\\S]*?</text>`, 'g'), (_all, open: string, kind: string, x: string, y: string) => open + (kind === TAB_SLASH ? `<path d="M${+x - 110} ${+y + 170} L${+x + 110} ${+y - 390}" stroke-width="80" />` : ''))
    .replace(new RegExp(`<g id="${TAB_DYN}[\\s\\S]*?</g>`, 'g'), (g) => g.replace(/scale\(([\d.]+), [\d.]+\)/g, (_a, n: string) => `scale(${(+n / 1.75).toFixed(2)}, ${(+n / 1.75).toFixed(2)})`))
    // hyphens between syllables, which are 378 units elsewhere
    .replace(/font-size="(\d+)px">-</g, (all, n: string) => (+n > 400 ? 'font-size="378px">-<' : all))
    // plain slashes have no rhythm
    .replace(/(<g id="sl-[^"]*" class="tabGrp"[^>]*>\s*)<g [^>]*class="tabDurSym"[^>]*>(?:\s*<g [^>]*class="stem"[^>]*>[\s\S]*?<\/g>)?\s*<\/g>/g, '$1')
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
