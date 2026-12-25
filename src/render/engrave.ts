/** Verovio wrapper shared by the render worker, exporters and tests. */
import createVerovioModule from 'verovio/wasm'
import { VerovioToolkit } from 'verovio/esm'
import { capoChord, chordLabel, TUNINGS, voicingFor } from '../model/chords'
import type { ChordSym, Score } from '../model/types'
import { esc, toMei } from '../io/mei'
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
  t.setOptions({
    pageWidth: Math.round(width * 10 * k),
    pageHeight: o.continuous ? 60000 : Math.round(paper.height * 10 * k),
    pageMarginLeft: Math.round(margin * k),
    pageMarginRight: Math.round(margin * k),
    pageMarginTop: Math.round((o.continuous ? 60 : 110) * k),
    pageMarginBottom: Math.round((o.continuous ? 60 : 110) * k),
    scale: 40,
    breaks: s.measures.some((m) => m.break) ? 'line' : 'auto',
    header: 'auto',
    footer: s.copyright ? 'always' : 'none',
    adjustPageHeight: !!o.continuous,
    svgViewBox: true,
    svgHtml5: false,
    spacingSystem: 8,
    spacingStaff: 9,
    lyricSize: 4.2,
    lyricTopMinMargin: 3,
    justifyVertically: false,
    condense: 'none',
    smuflTextFont: 'none',
  })
  t.loadData(toMei(s, { parts: o.parts, diagrams: inline, topSpace: rows && rows * TOP_LINES + 1 }))
  const pages: string[] = []
  const n = t.getPageCount()
  for (let i = 1; i <= n; i++) pages.push(finish(t.renderToSVG(i), s, inline, i === 1 ? topList : [], perRow, innerWidth))
  return { pages, width, height: paper.height }
}
/** Cell width and text lines per row of the chord overview, in SVG units. */
const TOP_CELL = 1500
const TOP_LINES = 4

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

/** Verovio typesets accidentals in chord names with figured-bass glyphs; these are their text equivalents. */
const ACCIDENTALS = ['♭♭', '♭', '♮', '♯', '♯♯']

function finish(svg: string, s: Score, inline: boolean, top: { label: string; chord: ChordSym }[], perRow: number, inner: number): string {
  // accidentals and signs come from our own text font, which is also embedded in PDFs
  svg = svg.replace(/<tspan font-family="Leipzig"([^>]*?)font-size="([\d.]+)px">([\uEA63-\uEA67])/g, (_a, rest: string, size: string, c: string) => `<tspan font-family="Notalizer Text"${rest}font-size="${Math.round(+size * 0.525)}px">${ACCIDENTALS[c.charCodeAt(0) - 0xea63]}`)
  svg = svg.replaceAll('font-family="Leipzig"', 'font-family="Notalizer Text"')
  if (inline) {
    const chords = new Map(s.parts.flatMap((p) => p.measures.flatMap((m) => m.chords.map((c) => [c.id, c] as const))))
    svg = svg.replace(/<g id="fd-([^"]+)"[^>]*>[\s\S]*?<text x="(-?[\d.]+)" y="(-?[\d.]+)"[\s\S]*?<\/text>\s*<\/g>/g, (_all, id: string, x: string, y: string) => {
      const c = chords.get(id)
      const v = c && voicingFor(c, s.settings.tuning, s.settings.capo)
      return v ? `<g id="fd-${id}" class="fret">${fretDiagram(v, +x + 40, +y - 120, 105)}</g>` : ''
    })
  }
  if (top.length) {
    svg = svg.replace(/(<g [^>]*class="pgHead"[^>]*>)([\s\S]*?)<\/g>/, (_all, open: string, body: string) => {
      const ys = [...body.matchAll(/ x="0" y="([\d.]+)"/g)].map((m) => +m[1])
      const lines = Math.ceil(top.length / perRow) * TOP_LINES
      const y0 = (ys[ys.length - lines] ?? 1300) + 40
      const strings = TUNINGS[s.settings.tuning].length
      const boxes = top.map(({ chord }, i) => {
        const x = (i % perRow) * TOP_CELL + 200
        const y = y0 + Math.floor(i / perRow) * TOP_LINES * 386
        const v = voicingFor(chord, s.settings.tuning, s.settings.capo)
        const name = `<text x="${x + ((strings - 1) * 105) / 2}" y="${y}" text-anchor="middle" font-size="380px" font-family="Notalizer Text">${esc(chordLabel(capoChord(chord, s.settings.capo)))}</text>`
        return `<g class="fret overview" data-chord="${chord.id}">${name}${v ? fretDiagram(v, x, y + 300, 105) : ''}</g>`
      })
      const capo = s.settings.capo ? `<text x="${inner}" y="${y0}" text-anchor="end" font-size="340px" font-family="Notalizer Text">Capo ${s.settings.capo}</text>` : ''
      return open + body + boxes.join('') + capo + '</g>'
    })
  }
  return svg
}
