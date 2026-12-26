/** Turns the drawing of a score back into music. */
import { parseChord } from '../model/chords'
import { durTicks } from '../model/duration'
import { likelyMeter, makeMeasureVoice, type Written } from './rhythm'
import { CLEF_MID, diaOf, keyAlter, midiOf, pitchFromDia } from '../model/pitch'
import { DEFAULT_SETTINGS, emptyMeasure, INSTRUMENTS, newPart, uid, validate, type Instrument } from '../model/score'
import type { Artic, Base, ClefName, Dynamic, Ev, Jump, MeasureInfo, Meter, Note, Part, Score, SylType } from '../model/types'
import { PPQ } from '../model/types'
import { printed, type Curve, type PageArt, type Segment, type Word } from './page'
import type { Matcher } from './shape'
import { findBars, findStaves, findSystems, type Bar, type Staff, type System } from './staves'

interface Sym {
  cls: string
  x0: number
  x1: number
  y0: number
  y1: number
  /** Centre and reference height */
  x: number
  y: number
  small: boolean
  cost: number
  used?: boolean
}
interface Head {
  x0: number
  x1: number
  y: number
  kind: 'black' | 'half' | 'whole' | 'x'
  small: boolean
  staff: Staff
  dia: number
  stem?: Stem
  alter?: number
  /** Octaves up or down by an 8va line */
  octave: number
  /** Heights of its augmentation dots */
  dotAt: number[]
  id: string
}
interface Stem extends Segment {
  heads: Head[]
  up: boolean
  beams: Segment[]
  /** The first beam of all that belong together */
  group?: Segment
}
interface Group extends Written {
  heads: Head[]
  y: number
  up?: boolean
  artics: Artic[]
}
export interface Recognised {
  score: Score
  /** Bars whose note values did not add up */
  doubtful: number[]
}

const HEADS = new Set(['black', 'half', 'whole', 'x'])
const CLEFS: Record<string, ClefName> = { gclef: 'G', gclef8: 'G8vb', fclef: 'F', cclef: 'C', perc: 'perc' }
const DYN = new Set(['p', 'f', 'mp', 'mf', 'pp', 'ff', 'ppp', 'fff'])
const near = (a: number, b: number, t: number) => Math.abs(a - b) <= t

interface Page {
  art: PageArt
  syms: Sym[]
  systems: System[]
  /** Thick slanted or flat bars */
  beams: Segment[]
  curves: Curve[]
  /** Symbols that did not match anything, e.g. braces */
  other: Sym[]
}

/** First pass over a page: staves, symbols, beams and curves. */
export function analysePage(art: PageArt, matcher: Matcher, index: number): Page | undefined {
  art = withoutDiagrams(printed(art))
  const staves = findStaves(art)
  if (!staves.length) return
  const space = (y: number) => staves.reduce((a, b) => (Math.abs(b.lines[2] - y) < Math.abs(a.lines[2] - y) ? b : a)).s
  const syms: Sym[] = []
  const other: Sym[] = []
  const beams: Segment[] = []
  const curves = [...(art.curves ?? [])]
  const stems = art.v.filter((v) => v.y1 - v.y0 > space(v.y0) * 1.4)
  const byStem = (x0: number, x1: number, y0: number, y1: number, s: number) => stems.filter((v) => v.x0 > x0 - s * 0.3 && v.x0 < x1 + s * 0.3 && v.y1 > y0 - s * 0.3 && v.y0 < y1 + s * 0.3)
  for (const b of art.blobs) {
    const s = space((b.y0 + b.y1) / 2)
    const w = (b.x1 - b.x0) / s
    const h = (b.y1 - b.y0) / s
    // a beam may be as long as the line
    if ((w > 60 && (b.curved || art.raster)) || h > 60 || w < 0.12 || h < 0.12) continue
    const base = { x0: b.x0, x1: b.x1, y0: b.y0, y1: b.y1, x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2, small: false, cost: 0 }
    if (b.cls) {
      // four staff spaces are the full size of a music font
      const small = b.em ? b.em < s * 3.3 : false
      if (/^(gclef|fclef)8$/.test(b.cls)) syms.push({ ...base, cls: b.cls.slice(0, -1), small, y: b.base ?? base.y }, { ...base, cls: 'd8', small, y0: b.y1 - s, y: b.y1 - s / 2 })
      // dots are drawn from different origins; their middle is what counts
      else syms.push({ ...base, cls: b.cls, small, y: b.cls === 'dot' ? base.y : (b.base ?? base.y) })
      continue
    }
    if (!b.grid) continue
    // a bar with straight edges: beam or rest
    const g = b.grid()
    {
      const slope = edgeSlope(g)
      if (slope) {
        const rise = slope.rise * (b.y1 - b.y0)
        const thick = (b.y1 - b.y0 - Math.abs(rise)) / s
        if ((!b.curved || w > 1.6 || art.raster) && thick > 0.2 && thick < 0.95 && w > 0.45 && byStem(b.x0, b.x1, b.y0, b.y1, s).some((v) => near(v.x0, b.x0, s * 0.35) || near(v.x0, b.x1, s * 0.35)) && !(w < 1.45 && Math.abs(rise) < s * 0.05 && isRestBar(b, staves) && !byStem(b.x0, b.x1, b.y0, b.y1, s).some((v) => near(v.x0, b.x0, s * 0.15) || near(v.x0, b.x1, s * 0.15)))) {
          const c0 = rise > 0 ? b.y0 + (thick * s) / 2 : b.y1 - (thick * s) / 2
          beams.push({ x0: b.x0, x1: b.x1, y0: c0, y1: c0 + rise, w: thick * s })
          continue
        }
        if (w > 0.7 && w < 2 && h > 0.35 && h < 0.75 && near(slope.rise, 0, 0.15)) {
          syms.push({ ...base, cls: 'bar' })
          continue
        }
      }
    }
    if (near(w, h, 0.12) && w > 0.22 && w < 0.62 && g.reduce((a, x) => a + x, 0) / g.length > 0.68) {
      syms.push({ ...base, cls: 'dot' })
      continue
    }
    const m = matcher.match(g, w, h)
    if (m && m.cost < (art.raster ? 0.27 : 0.24)) syms.push({ ...base, cls: m.cls, small: m.small, cost: m.cost, y: b.base ?? b.y0 + m.ref * (b.y1 - b.y0) })
    else if (b.curved && w > 0.9 && h / w < 1.2) {
      const c = curveEnds(b.rings, g, b)
      if (c) curves.push(c)
      else other.push({ ...base, cls: '?' })
    } else other.push({ ...base, cls: '?' })
  }
  for (const q of art.slants) {
    const s = space(q.y0)
    if (q.w > s * 0.25 && q.w < s * 0.95 && q.x1 - q.x0 > s * 0.4) beams.push(q)
  }
  // in a drawing, flat beams are lines like all others
  for (const q of art.raster ? [] : art.h) {
    const s = space(q.y0)
    if (q.w > s * 0.25 && q.w < s * 0.95 && q.x1 - q.x0 > s * 0.4) {
      if (q.x1 - q.x0 < s * 1.6 && isRestBar({ x0: q.x0, x1: q.x1, y0: q.y0 - q.w / 2, y1: q.y0 + q.w / 2 }, staves) && !byStem(q.x0, q.x1, q.y0, q.y0, s).length) syms.push({ cls: 'bar', x0: q.x0, x1: q.x1, y0: q.y0 - q.w / 2, y1: q.y0 + q.w / 2, x: (q.x0 + q.x1) / 2, y: q.y0, small: false, cost: 0 })
      else beams.push(q)
    }
  }
  // crosses: note heads have a stem, double sharps a note to their right
  for (const q of syms.filter((c) => c.cls === 'x')) {
    const s = space(q.y)
    if (byStem(q.x0, q.x1, q.y0, q.y1, s).some((v) => near(v.x0, q.x0, s * 0.3) || near(v.x0, q.x1, s * 0.3))) continue
    q.cls = syms.some((h) => (h.cls === 'black' || h.cls === 'half' || h.cls === 'whole') && h.x0 > q.x1 - s * 0.2 && h.x0 - q.x1 < s * 3 && near((h.y0 + h.y1) / 2, q.y, s * 0.35)) ? 'dsharp' : '?'
  }
  // the little note of a tempo mark is not music
  for (const w of art.words.filter((q) => /^[^\p{L}\d]*=/u.test(q.text))) {
    const s = space(w.y)
    const top = staves.find((t) => t.lines[4] > w.y && t.x0 < w.x0 && t.x1 > w.x0)?.lines[0] ?? Infinity
    const mark = (q: Sym) => (q.y0 + q.y1) / 2 < top - s * 0.3 && /^(black|half|whole|flag|dot)/.test(q.cls) && q.x1 <= w.x0 + s * 0.3 && q.x0 > w.x0 - s * 4 && q.y1 > w.y - w.size * 1.6 && (q.y0 + q.y1) / 2 < w.y + s * 0.3
    for (let i = syms.length - 1; i >= 0; i--) if (mark(syms[i])) syms.splice(i, 1)
  }
  if (art.raster) {
    // digits in a row of letters are text, not tuplets or voltas
    for (const q of syms.filter((c) => /^d\d$|^[pmfsz]+$/.test(c.cls))) {
      const s = space(q.y)
      const inStaff = staves.some((t) => q.y0 > t.lines[0] - s * 0.4 && q.y1 < t.lines[4] + s * 0.4)
      if (!inStaff && art.blobs.some((b) => (b.x1 <= q.x0 + 1 || b.x0 >= q.x1 - 1) && Math.max(b.x0 - q.x1, q.x0 - b.x1) < s * 0.9 && Math.min(b.y1, q.y1) - Math.max(b.y0, q.y0) > (q.y1 - q.y0) * 0.4 && b.y1 - b.y0 > s * 0.6 && b.x1 - b.x0 < s * 1.9)) q.cls = '?'
    }
  }
  const systems = findSystems(art, staves, index)
  const heads = syms.filter((q) => HEADS.has(q.cls))
  const dots = syms.filter((q) => q.cls === 'dot')
  for (const sys of systems) findBars(art, sys, heads, dots)
  return { art, syms, systems, beams, curves, other }
}
/** Guitar chord diagrams would look like tiny staves full of dots. Everything in them goes, and drawings made twice. */
function withoutDiagrams(art: PageArt): PageArt {
  const boxes: { x0: number; x1: number; y0: number; y1: number }[] = []
  const v = art.v.filter((q) => q.y1 - q.y0 > 8 && q.y1 - q.y0 < 60 && q.w < 2).sort((a, b) => a.x0 - b.x0)
  const done = new Set<Segment>()
  for (const a of v) {
    if (done.has(a)) continue
    let row = v.filter((q) => near(q.y0, a.y0, 1) && near(q.y1, a.y1, 1) && q.x0 >= a.x0 && q.x0 - a.x0 < 60)
    let xs = row.map((q) => q.x0).filter((x, i, l) => !i || x - l[i - 1] > 1)
    // the next diagram may stand close by
    const end = xs.findIndex((x, i) => i > 1 && x - xs[i - 1] > (xs[1] - xs[0]) * 1.5)
    if (end > 0) {
      row = row.filter((q) => q.x0 < xs[end] - 0.5)
      xs = xs.slice(0, end)
    }
    if (xs.length < 4 || xs.length > 8) continue
    const gap = (xs[xs.length - 1] - xs[0]) / (xs.length - 1)
    if (gap > 12 || xs.some((x, i) => i && !near(x - xs[i - 1], gap, gap * 0.2))) continue
    const rows = art.h.filter((q) => near(q.x0, xs[0], gap * 0.4) && near(q.x1, xs[xs.length - 1], gap * 0.4) && q.y0 > a.y0 - gap && q.y0 < a.y1 + gap)
    if (rows.length < 3) continue
    row.forEach((q) => done.add(q))
    boxes.push({ x0: xs[0] - gap, x1: xs[xs.length - 1] + gap * 2.6, y0: a.y0 - gap * 1.8, y1: a.y1 + gap * 1.8 })
  }
  const out = (x: number, y: number) => !boxes.some((b) => x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1)
  const seg = (q: Segment) => !boxes.some((b) => q.x0 > b.x0 && q.x1 < b.x1 && Math.min(q.y0, q.y1) > b.y0 && Math.max(q.y0, q.y1) < b.y1)
  // A legend of all diagrams at the top: its names are followed by more chord names before any staff comes. Names over diagrams in the music are chords.
  const name = (w: { text: string }) => !!parseChord(w.text)
  const legend = boxes.filter((b) => {
    const row = boxes.filter((q) => near(q.y0, b.y0, 2))
    const h = b.y1 - b.y0
    const next = Math.min(b.y1 + h * 2, ...art.h.filter((q) => q.x1 - q.x0 > 60 && q.y0 > b.y1).map((q) => q.y0))
    return art.words.some((w) => name(w) && w.y > b.y1 && w.y < next && w.size > 8.5 && !row.some((q) => w.x0 > q.x0 && w.x1 < q.x1 && w.y < q.y1))
  })
  const listed = (w: { text: string; x0: number; x1: number; y: number }) => name(w) && legend.some((b) => w.x1 > b.x0 && w.x0 < b.x1 && w.y < b.y0 + (b.y1 - b.y0) * 0.3 && w.y > b.y0 - (b.y1 - b.y0))
  const seen = new Set<string>()
  const once = (b: { x0: number; y0: number; x1: number; y1: number }) => {
    const k = [b.x0, b.y0, b.x1, b.y1].map((x) => x.toFixed(1)).join()
    return !seen.has(k) && !!seen.add(k)
  }
  return { ...art, h: art.h.filter(seg), v: art.v.filter(seg), slants: art.slants.filter(seg), blobs: art.blobs.filter((b) => once(b) && out((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2)), words: art.words.filter((w) => !listed(w) && (w.size > 8.5 || out((w.x0 + w.x1) / 2, w.y - w.size * 0.3))) }
}
/** Top and bottom edge of a straight bar as a slope, or nothing if the shape is not a bar. */
function edgeSlope(g: Float32Array): { rise: number } | undefined {
  const N = 16
  const top: number[] = []
  const bot: number[] = []
  for (let c = 1; c < N - 1; c++) {
    let a = 0
    let ink = 0
    let first = -1
    let last = -1
    for (let r = 0; r < N; r++) {
      const v = g[r * N + c]
      ink += v
      a += v * r
      if (v > 0.5) {
        if (first < 0) first = r
        last = r
      }
    }
    if (first < 0 || last - first + 1 - ink > 1.6) return
    top.push(a / ink - ink / 2)
    bot.push(a / ink + ink / 2)
  }
  const fit = (v: number[]) => {
    const n = v.length
    const mx = (n - 1) / 2
    const my = v.reduce((a, b) => a + b, 0) / n
    const k = v.reduce((a, y, i) => a + (i - mx) * (y - my), 0) / v.reduce((a, _, i) => a + (i - mx) ** 2, 0)
    return { k, err: Math.max(...v.map((y, i) => Math.abs(y - my - k * (i - mx)))) }
  }
  const a = fit(top)
  const b = fit(bot)
  if (a.err > 1.1 || b.err > 1.1 || Math.abs(a.k - b.k) > 0.12) return
  return { rise: (((a.k + b.k) / 2) * N) / N }
}
/** Whole and half rests hang from or sit on a staff line. */
function isRestBar(b: { x0: number; x1: number; y0: number; y1: number }, staves: Staff[]) {
  return staves.some((st) => b.x0 >= st.x0 && b.x1 <= st.x1 && near(b.y1 - b.y0, st.s / 2, st.s * 0.22) && st.lines.some((l) => near(b.y0, l, st.s * 0.16) || near(b.y1, l, st.s * 0.16)))
}
function curveEnds(rings: number[][] | undefined, g: Float32Array, b: { x0: number; x1: number; y0: number; y1: number }) {
  const N = 16
  const ink = g.reduce((a, x) => a + x, 0) / g.length
  if (ink > 0.6) return
  const yAt = (c: number) => {
    let a = 0
    let n = 0
    for (let r = 0; r < N; r++) {
      a += g[r * N + c] * (r + 0.5)
      n += g[r * N + c]
    }
    return n ? b.y0 + ((a / n) * (b.y1 - b.y0)) / N : undefined
  }
  let l = yAt(0)
  let r = yAt(N - 1)
  const m = yAt(8)
  if (rings) {
    const pts = rings.flatMap((q) => Array.from({ length: q.length / 2 }, (_, i) => [q[2 * i], q[2 * i + 1]]))
    l = pts.reduce((a, p) => (p[0] < a[0] ? p : a))[1]
    r = pts.reduce((a, p) => (p[0] > a[0] ? p : a))[1]
  }
  if (l === undefined || r === undefined || m === undefined) return
  const up = m < (l + r) / 2
  if (Math.abs(m - (l + r) / 2) < (b.x1 - b.x0) * 0.015) return
  return { x0: b.x0, x1: b.x1, y0: l, y1: r, up }
}

// ---------------------------------------------------------------- music
interface BarData {
  groups: Group[][]
  clef: (ClefName | undefined)[]
  meter?: Meter
  keys: (number | undefined)[]
  info: Partial<MeasureInfo>
  /** x → ticks for text placement, per staff */
  chords: { tick: number; text: string }[]
  x0: number
  x1: number
  sys: number
  page: number
}

export function reconstruct(pages: Page[]): Recognised {
  const count = Math.max(...pages.flatMap((p) => p.systems.map((s) => s.staves.length)))
  const clefs: ClefName[] = Array(count).fill('G')
  const keys: number[] = Array(count).fill(0)
  const bars: BarData[] = []
  let meter: Meter = { beats: 4, unit: 4 }
  let sysNo = 0
  const ties: { from: Group; to: Group; heads: [Head, Head][] }[] = []
  const slurs: { part: number; a: Group; b: Group }[] = []
  let braces: number[] = []
  const names: (string | undefined)[] = Array(count).fill(undefined)
  const heading = { title: '', subtitle: '', composer: '', lyricist: '' }
  const tempoAt: { bar: number; bpm: number }[] = []
  const lyricsOf = new Map<Group, ({ text: string; syl: SylType } | null)[]>()
  const carry: boolean[][] = []
  const eventsOf: Group[][] = Array.from({ length: count }, () => [])

  pages.forEach((page, pageNo) => {
    const { art, systems } = page
    if (pageNo === 0) readHeading(art, systems[0], heading)
    // chord names are claimed first, so that they are not mistaken for lyrics of the line above
    const chordRows = systems.map((sys, si) => {
      const rows = findChords(page, sys, si ? systems[si - 1].staves[systems[si - 1].staves.length - 1].lines[4] : -Infinity)
      if (rows.length || art.raster) return rows
      // some scores print them lower down
      const ends = [...sys.staves.slice(1).map((st) => st.lines[0]), Math.min(sys.staves[sys.staves.length - 1].lines[4] + sys.staves[0].s * 14, (systems[si + 1]?.staves[0].lines[0] ?? Infinity) - sys.staves[0].s * 6)]
      for (const [k, st] of sys.staves.entries()) {
        const found = findChords(page, { ...sys, staves: [{ ...st, lines: st.lines.map((y) => y + ends[k] - st.lines[0]) }] }, st.lines[4] - st.s, 0.8)
        if (found.length) return found
      }
      return []
    })
    systems.forEach((sys, si) => {
      const n = sys.staves.length
      const above = si ? systems[si - 1].staves[systems[si - 1].staves.length - 1].lines[4] : -Infinity
      const below = si + 1 < systems.length ? systems[si + 1].staves[0].lines[0] : Infinity
      if (!sysNo) {
        braces = findBraces(page, sys)
        sys.staves.forEach((st, k) => {
          const w = art.words.filter((q) => q.x1 < st.x0 && q.y > st.lines[0] - st.s && q.y < st.lines[4] + st.s * 2)
          if (w.length) names[k] = w.sort((a, b) => a.y - b.y || a.x0 - b.x0).map((q) => q.text).join(' ')
        })
      }
      const st0 = sys.staves[0]
      const home = homes(page, sys)
      // every symbol belongs to one staff of the system
      const mine = sys.staves.map((_, k) => {
        const lo = k ? (sys.staves[k - 1].lines[4] + sys.staves[k].lines[0]) / 2 : Math.max(above === -Infinity ? -Infinity : (above + sys.staves[k].lines[0]) / 2, st0.lines[0] - st0.s * 16)
        const hi = k + 1 < n ? (sys.staves[k].lines[4] + sys.staves[k + 1].lines[0]) / 2 : Math.min(below === Infinity ? Infinity : (sys.staves[k].lines[4] + below) / 2, sys.staves[k].lines[4] + st0.s * 16)
        const inside = (q: { x0: number; x1: number; y0: number; y1: number; cls?: string; y?: number }) => {
          const y = q.cls && q.y !== undefined ? q.y : (q.y0 + q.y1) / 2
          const h = home.get(q)
          return (h === undefined ? y > lo && y <= hi : h === k) && q.x1 > sys.staves[k].x0 - st0.s && q.x0 < sys.staves[k].x1 + st0.s
        }
        return { syms: page.syms.filter(inside), beams: page.beams.filter(inside), curves: page.curves.filter(inside), lo, hi }
      })
      const edges = sys.bars.filter((b) => b.x0 > st0.x0 + st0.s * 0.5)
      if (!edges.length || edges[edges.length - 1].x1 < st0.x1 - st0.s * 3) edges.push({ x0: st0.x1, x1: st0.x1, thick: false, double: false, startRepeat: false, endRepeat: false })
      // a beam between two staves carries stems of both
      const sysBeams = page.beams.filter((q) => q.y0 > mine[0].lo && q.y0 < mine[n - 1].hi)
      const staffHeads = sys.staves.map((st, k) => collectHeads(art, st, mine[k].syms, art.raster ? mine[k].beams : sysBeams))
      sys.staves.forEach((st, k) => octaveLines(art, st, mine[k], staffHeads[k]))
      const first = bars.length
      let from = st0.x0
      let pendingRepeat = sys.bars.some((b) => b.x0 <= st0.x0 + st0.s * 0.5 && b.startRepeat)
      let prevEdge: Bar | undefined
      const newClef: (ClefName | undefined)[] = Array(n).fill(undefined)
      let newMeter: Meter | undefined
      const newKeys: (number | undefined)[] = Array(n).fill(undefined)
      edges.forEach((edge) => {
        const x0 = from
        const x1 = edge.x0
        // the dots of a repeat sign lengthen no note
        for (const [on, a, b] of [[edge.endRepeat, edge.x0 - st0.s * 1.5, edge.x0], [edge.startRepeat, edge.x1, edge.x1 + st0.s * 1.5]] as const)
          if (on) for (const q of page.syms) if (q.cls === 'dot' && q.x > a && q.x < b && sys.staves.some((st) => near(Math.abs(q.y - st.lines[2]), st.s / 2, st.s * 0.35))) q.used = true
        const atStart = x0 === st0.x0
        const data = sys.staves.map((st, k) => {
          const syms = mine[k].syms.filter((q) => q.x > x0 && q.x < x1 + st.s * 0.2)
          const heads = staffHeads[k].filter((h) => (h.x0 + h.x1) / 2 > x0 && (h.x0 + h.x1) / 2 < x1)
          const rests = syms.filter((q) => (/^rest/.test(q.cls) && q.y0 > st.lines[0] - st.s * (art.raster ? 1.6 : 6) && q.y1 < st.lines[4] + st.s * (art.raster ? 1.6 : 6)) || (q.cls === 'bar' && isRestBar(q, [st])))
          return { st, k, syms, heads, rests, firstX: Math.min(...heads.map((h) => h.x0), ...rests.map((r) => r.x0)) }
        })
        const firstX = Math.min(...data.map((d) => d.firstX))
        // clefs in the middle or at the end of the bar
        const later: { x: number; clef: ClefName }[][] = data.map(() => [])
        // clef, key and time come before the first note
        for (const d of data) {
          const { st, k } = d
          for (const c of d.syms.filter((q) => CLEFS[q.cls] && q.y1 > st.lines[0] && q.y0 < st.lines[4]).sort((a, b) => a.x - b.x)) {
            const eight = [...d.syms.filter((q) => q.cls === 'd8').map((q) => ({ x: q.x, y: q.y1 })), ...art.words.filter((w) => w.text === '8').map((w) => ({ x: (w.x0 + w.x1) / 2, y: w.y }))].some((q) => c.cls === 'gclef' && near(q.x, c.x, st.s * 1.2) && q.y > st.lines[4] + st.s && q.y < st.lines[4] + st.s * 4.5)
            const v = eight ? 'G8vb' : CLEFS[c.cls]
            if (c.x < d.firstX) {
              if (clefs[k] !== v || !bars.length) newClef[k] = v
              clefs[k] = v
            } else if (c.x > x0) later[k].push({ x: c.x, clef: v })
          }
          const head = d.syms.filter((q) => q.x < Math.min(d.firstX, firstX + st.s * 3))
          const m = readMeter(head, st)
          if (m) newMeter = m
          const sig = readKey(d.syms, d.heads, st, clefs[k], atStart || !!prevEdge?.double || !!prevEdge?.thick)
          if (sig) {
            sig.used.forEach((q) => (q.used = true))
            newKeys[k] = sig.fifths
          } else if (atStart && head.some((q) => CLEFS[q.cls]) && clefs[k] !== 'perc') newKeys[k] = 0
          if (newKeys[k] !== undefined) keys[k] = newKeys[k]!
        }
        const passOn = () => later.forEach((l, k) => l.length && l[l.length - 1].clef !== clefs[k] && (newClef[k] = clefs[k] = l[l.length - 1].clef))
        const empty = data.every((d) => !d.heads.length && !d.rests.length)
        // room for music besides clef, key and time
        const signs = atStart ? Math.max(x0, ...data.flatMap((d) => d.syms.filter((q) => CLEFS[q.cls] || /^(sharp|flat|natural|common|cut|d\d)$/.test(q.cls)).map((q) => q.x1))) : x0
        const narrow = art.raster ? x1 - x0 < st0.s * (atStart ? 14 : 5) : x1 - signs < st0.s * (atStart ? 4 : 5)
        // only a chord symbol, the rests were left out
        const named = !art.raster && chordRows[si].some((w) => w.x0 > x0 - st0.s && w.x0 < x1 - st0.s)
        if (empty && !named && (narrow || edge === edges[edges.length - 1])) {
          if (edge.startRepeat) pendingRepeat = true
          passOn()
          from = edge.x1
          prevEdge = edge
          return
        }
        if (newMeter) meter = newMeter
        const bar: BarData = { groups: [], clef: [...newClef], keys: [...newKeys], meter: newMeter, info: {}, chords: [], x0, x1, sys: sysNo, page: pageNo }
        if (pendingRepeat) bar.info.repeatStart = true
        pendingRepeat = edge.startRepeat
        if (edge.endRepeat) bar.info.repeatEnd = 2
        else if (edge.thick && edge.double) bar.info.barline = 'final'
        else if (edge.double && !edge.startRepeat) bar.info.barline = 'double'
        newClef.fill(undefined)
        newMeter = undefined
        newKeys.fill(undefined)
        for (const d of data) {
          resolvePitches(d.st, d.heads, d.syms, clefs[d.k], keys[d.k], later[d.k])
          const groups = makeGroups(d.st, d.heads, d.rests, d.syms)
          markTuplets(groups, d.syms, art.words.filter((w) => w.x0 > x0 && w.x1 < x1 && w.y - w.size * 0.35 > mine[d.k].lo && w.y - w.size * 0.35 < mine[d.k].hi), d.st)
          bar.groups[d.k] = groups
          eventsOf[d.k].push(...groups.filter((g) => g.heads.length))
        }
        const lead = atStart ? Infinity : st0.s * 2.5
        const words = art.words.filter((w) => w.y < st0.lines[0] && w.y > mine[0].lo - st0.s * 3 && (JUMPS.some(([re]) => re.test(w.text)) ? w.x1 > x0 + st0.s && w.x1 <= x1 + st0.s * 2 : w.x0 > x0 - lead && (w.x0 < x1 - st0.s * 2.5 || edge === edges[edges.length - 1])))
        readMarks(bar, words, mine[0].syms.filter((q) => q.x > x0 && q.x < x1), tempoAt, bars.length, st0)
        bars.push(bar)
        passOn()
        from = edge.x1
        prevEdge = edge
      })
      // voltas run over several bars
      const top = Math.max(st0.lines[0] - st0.s * 30, above + st0.s * 2)
      readVoltas(art, page.syms.filter((q) => q.y0 > top), st0, bars.slice(first), top, bars[first - 1]?.info.volta)
      readSections(art, st0, bars.slice(first), top)
      sys.staves.forEach((st, k) => {
        const evs = bars.slice(first).flatMap((b) => b.groups[k])
        linkCurves(mine[k].curves, evs, st, k, ties, slurs)
        const text = art.words.filter((w) => w.y > st.lines[4] + st.s * 0.8 && w.size > 0 && w.y < (k + 1 < n ? sys.staves[k + 1].lines[0] - st.s * 0.5 : Math.min(st.lines[4] + st.s * 22, below - st.s * 1.5)) && w.x1 > st.x0 && w.x0 < st.x1)
        carry[k] = readLyrics(text, dashes(page, st, text), evs, st, lyricsOf, carry[k] ?? [], art.raster)
      })
      for (const w of chordRows[si]) placeChord(w, bars.slice(first), st0.s)
      sysNo++
    })
  })
  return assemble({ raster: pages.some((p) => p.art.raster), bars, count, braces, names, heading, ties, slurs, tempoAt, lyricsOf, meter0: bars.find((b) => b.meter)?.meter ?? likelyMeter(bars.flatMap((b) => b.groups)) ?? meter })
}

/** Between two staves, the ledger lines tell where a note belongs. */
function homes(page: Page, sys: System): Map<object, number> {
  const out = new Map<object, number>()
  const s = sys.staves[0].s
  const ledgers = page.art.h.filter((q) => q.x1 - q.x0 < s * 6 && q.w < s * 0.35)
  for (const h of page.syms.filter((q) => HEADS.has(q.cls)))
    for (let k = 0; k + 1 < sys.staves.length; k++) {
      const a = sys.staves[k].lines[4]
      const b = sys.staves[k + 1].lines[0]
      if (h.y < a + s * 0.8 || h.y > b - s * 0.8) continue
      const has = (y: number) => ledgers.some((q) => near(q.y0, y, s * 0.2) && q.x0 < h.x && q.x1 > h.x)
      const [up, down] = [has(a + s), has(b - s)]
      if (up === down) continue
      out.set(h, up ? k : k + 1)
      for (const c of page.syms) if ((/sharp|flat|natural/.test(c.cls) && c.x < h.x0 && h.x0 - c.x1 < s * 1.6 && near(c.y, h.y, s * 0.4)) || (c.cls === 'dot' && c.x > h.x1 && c.x - h.x1 < s * 1.5 && near(c.y, h.y, s * 0.7))) out.set(c, up ? k : k + 1)
    }
  return out
}
function findBraces(page: Page, sys: System): number[] {
  const out: number[] = []
  const tall = [...page.other, ...page.syms]
  for (let k = 0; k + 1 < sys.staves.length; k++) {
    const a = sys.staves[k]
    const b = sys.staves[k + 1]
    const s = a.s
    const hit = tall.some((o) => o.x1 < a.x0 + s && o.x1 > a.x0 - s * 4 && near(o.y0, a.lines[0], s * 1.5) && near(o.y1, b.lines[4], s * 1.5))
    if (hit) out.push(k)
  }
  return out
}

function readHeading(art: PageArt, sys: System | undefined, h: { title: string; subtitle: string; composer: string; lyricist: string }) {
  if (!sys) return
  const top = sys.staves[0].lines[0] - sys.staves[0].s * 5
  const rows: Word[][] = []
  for (const w of art.words.filter((q) => q.y < top).sort((a, b) => a.y - b.y || a.x0 - b.x0)) {
    const r = rows.find((q) => near(q[0].y, w.y, w.size * 0.3) && w.x0 - q[q.length - 1].x1 < w.size * 2.5 && w.x0 >= q[q.length - 1].x0)
    if (r) r.push(w)
    else rows.push([w])
  }
  const mid = art.width / 2
  const lines = rows.map((r) => ({ text: r.map((w) => w.text).join(' '), size: r[0].size, c: (r[0].x0 + r[r.length - 1].x1) / 2, x0: r[0].x0, x1: r[r.length - 1].x1 })).filter((l) => !(l.text.split(' ').every((t) => parseChord(t)) && l.text.length < 8 && l.size < 16))
  const centred = lines.filter((l) => near(l.c, mid, art.width * 0.07)).sort((a, b) => b.size - a.size)
  h.title = centred[0]?.text ?? [...lines].sort((a, b) => b.size - a.size)[0]?.text ?? ''
  h.subtitle = centred[1]?.text ?? ''
  h.composer = lines.filter((l) => l.x0 > mid && l.text !== h.title && l.text !== h.subtitle).map((l) => l.text)[0] ?? ''
  h.lyricist = (lines.filter((l) => l.x1 < mid && l.x0 < art.width * 0.3 && l.text !== h.title && /[a-z]{3}/i.test(l.text) && !/=/.test(l.text)).map((l) => l.text)[0] ?? '').replace(/^(words|lyrics|text)( by)?:?\s*/i, '')
}

function collectHeads(art: PageArt, st: Staff, syms: Sym[], beams: Segment[]): Head[] {
  const s = st.s
  const heads = syms
    .filter((q) => HEADS.has(q.cls))
    // far from the staff there are ledger lines; what has none belongs to a tempo mark
    .filter((q) => {
      const [from, to] = q.y < st.lines[0] ? [q.y - s * 0.7, st.lines[0] - s * 0.5] : [st.lines[4] + s * 0.5, q.y + s * 0.7]
      return to - from < s * 1.8 || art.h.some((l) => l.x0 < q.x1 && l.x1 > q.x0 && l.x1 - l.x0 < s * 8 && l.y0 > from && l.y0 < to)
    })
    .map((q): Head => ({ x0: q.x0, x1: q.x1, y: (q.y0 + q.y1) / 2, kind: q.cls as 'black', small: q.small, staff: st, dia: 0, octave: 0, dotAt: [], id: uid('n') }))
  const reach = (h: Head) => (h.small ? 1.1 : 1.6) * s
  const stems = art.v.filter((v) => v.y1 - v.y0 > s * 1.1 && v.w < s * 0.4 && v.y1 > st.lines[0] - 14 * s && v.y0 < st.lines[4] + 14 * s).map((v): Stem => ({ ...v, heads: [], up: true, beams: [] }))
  for (const h of heads) {
    if (h.kind === 'whole') continue
    let best: Stem | undefined
    let cost = s * 0.42
    for (const v of stems) {
      const d = Math.min(Math.abs(v.x0 - h.x0), Math.abs(v.x0 - h.x1))
      if (d < cost && h.y > v.y0 - s * 0.7 && h.y < v.y1 + s * 0.7 && v.y1 - v.y0 > reach(h)) {
        cost = d
        best = v
      }
    }
    if (best) {
      h.stem = best
      best.heads.push(h)
    }
  }
  for (const v of stems) {
    if (!v.heads.length) continue
    const y = v.heads.reduce((a, h) => a + h.y, 0) / v.heads.length
    v.up = y > (v.y0 + v.y1) / 2
    for (const b of beams) {
      if (v.x0 < b.x0 - s * 0.25 || v.x0 > b.x1 + s * 0.25) continue
      const t = b.x1 > b.x0 ? (v.x0 - b.x0) / (b.x1 - b.x0) : 0
      const by = b.y0 + t * (b.y1 - b.y0)
      const tip = v.up ? v.y0 : v.y1
      // beams stack from the end of the stem towards the head
      const d = v.up ? by - tip : tip - by
      if (d > -s * 1.2 && d < Math.min(s * 3.4, v.y1 - v.y0) && !v.beams.some((q) => near(q.y0 + (q.y1 - q.y0) * ((v.x0 - q.x0) / (q.x1 - q.x0 || 1)), by, s * 0.45))) v.beams.push(b)
    }
  }
  // stems that share any beam form a group, which goes by the first one's name
  for (const v of stems) {
    const joined = stems.filter((q) => q.group && q.beams.some((b) => v.beams.includes(b))).map((q) => q.group)
    v.group = joined[0] ?? v.beams[0]
    for (const q of stems) if (q.group && joined.includes(q.group)) q.group = v.group
  }
  // stems left without beams in a cross-staff beam keep their plain value
  return heads
}

/** Notes under an "8va" line sound an octave higher, those over an "8vb" lower. */
function octaveLines(art: PageArt, st: Staff, mine: { syms: Sym[]; lo: number; hi: number }, heads: Head[]) {
  const s = st.s
  const signs = [
    ...mine.syms.filter((q) => q.cls.startsWith('ottava')).map((q) => ({ x: q.x0, x1: q.x1, y: (q.y0 + q.y1) / 2, down: q.cls === 'ottavab' })),
    ...art.words.filter((w) => /^\(?8(va|vb|ba)?\)?$/.test(w.text) && w.size > 0 && w.y > mine.lo && w.y < mine.hi && (w.text.length > 1 || w.italic)).map((w) => ({ x: w.x0, x1: w.x1, y: w.y - w.size * 0.3, down: /b/.test(w.text) })),
  ]
  for (const q of signs) {
    const above = q.y < st.lines[0]
    if (!above && q.y < st.lines[4]) continue
    // dashes follow each other; some programs draw them as one line
    let end = q.x1
    let y = q.y
    for (const l of art.h.filter((h) => near(h.y0, q.y, s * 1.6) && h.x1 > q.x).sort((a, b) => a.x0 - b.x0)) {
      if (l.x0 - end > s * 2.5) break
      if (end > q.x1 && !near(l.y0, y, s * 0.3)) continue
      end = Math.max(end, l.x1)
      y = l.y0
    }
    if (end < q.x1 + s) continue
    for (const h of heads) if ((h.x0 + h.x1) / 2 > q.x - s * 0.5 && h.x0 < end + s * 0.3) h.octave = q.down || !above ? -1 : 1
  }
}

function readMeter(syms: Sym[], st: Staff): Meter | undefined {
  const on = syms.filter((q) => q.x > st.x0)
  if (on.some((q) => q.cls === 'common' && near((q.y0 + q.y1) / 2, st.lines[2], st.s))) return { beats: 4, unit: 4 }
  if (on.some((q) => q.cls === 'cut' && near((q.y0 + q.y1) / 2, st.lines[2], st.s))) return { beats: 2, unit: 2 }
  const digits = on.filter((q) => /^d\d$/.test(q.cls) && q.y1 - q.y0 > st.s * 1.5).sort((a, b) => a.x - b.x)
  const row = (y: number) => digits.filter((q) => near((q.y0 + q.y1) / 2, y, st.s * 0.45)).map((q) => q.cls[1]).join('')
  const beats = Number(row(st.lines[1]))
  const unit = Number(row(st.lines[3]))
  return beats > 0 && beats < 33 && [1, 2, 4, 8, 16].includes(unit) ? { beats, unit } : undefined
}

const SHARPS = [3, 0, 4, 1, 5, 2, 6] // F C G D A E B as step indices
function readKey(syms: Sym[], heads: Head[], st: Staff, clef: ClefName, change: boolean): { fifths: number; used: Sym[] } | undefined {
  const firstHead = Math.min(Infinity, ...heads.map((h) => h.x0), ...syms.filter((q) => /^rest|^bar$/.test(q.cls)).map((q) => q.x0))
  const acc = syms.filter((q) => ['sharp', 'flat', 'natural'].includes(q.cls) && !q.small && q.x1 < firstHead + st.s * 0.1).sort((a, b) => a.x - b.x)
  if (!acc.length || clef === 'perc') return
  // the order of the signs is known, so each only has to be near its place, in any octave
  const fits = (q: Sym, step: number) => {
    const off = CLEF_MID[clef] + (st.lines[2] - q.y) / (st.s / 2) - step
    return Math.abs(off - 7 * Math.round(off / 7)) < 0.8
  }
  const naturals = acc.filter((q) => q.cls === 'natural')
  const signs = acc.filter((q) => q.cls !== 'natural')
  const kind = signs[0]?.cls
  let n = 0
  const used: Sym[] = []
  const order = kind === 'flat' ? [...SHARPS].reverse() : SHARPS
  for (const q of signs) {
    if (q.cls !== kind || !fits(q, order[n]) || (used.length && q.x0 - used[used.length - 1].x1 > st.s * 1.2)) break
    used.push(q)
    n++
  }
  // a lone accidental right before a note belongs to the note
  const next = used.length && Math.min(firstHead, ...signs.slice(used.length).map((q) => q.x0)) - used[used.length - 1].x1
  const clefFirst = syms.some((q) => CLEFS[q.cls] && q.x < acc[0].x)
  if (n && (n === 1 || (!clefFirst && !change)) && next < st.s * 1.1 && heads.some((h) => used.some((q) => near(h.y, q.y, st.s * 0.4) && h.x0 - q.x1 < st.s * 1.5))) return
  if (!n) return naturals.length && change && (naturals.length > 1 || firstHead - naturals[0].x1 > st.s * 1.1) ? { fifths: 0, used: naturals } : undefined
  if (!clefFirst && !change && n < 2) return
  return { fifths: kind === 'flat' ? -n : n, used: [...used, ...naturals.filter((q) => q.x < used[used.length - 1].x1 + st.s)] }
}

function resolvePitches(st: Staff, heads: Head[], syms: Sym[], clef: ClefName, fifths: number, later: { x: number; clef: ClefName }[]) {
  const s = st.s
  for (const h of heads) h.dia = CLEF_MID[later.findLast((c) => c.x < h.x0)?.clef ?? clef] + Math.round((st.lines[2] - h.y) / (s / 2)) + 7 * h.octave
  const ALTER: Record<string, number> = { sharp: 1, flat: -1, natural: 0, dsharp: 2, dflat: -2 }
  for (const a of syms.filter((q) => !q.used && q.cls in ALTER)) {
    const cand = heads.filter((h) => h.x0 > a.x1 - s * 0.35 && h.x0 - a.x1 < s * 4.2 && near(h.y, a.y, s * 0.42)).sort((p, q) => p.x0 - q.x0)[0]
    if (cand && cand.alter === undefined) {
      cand.alter = ALTER[a.cls]
      a.used = true
    }
  }
  const memory = new Map<number, number>()
  for (const h of [...heads].sort((a, b) => a.x0 - b.x0)) {
    if (h.alter !== undefined) memory.set(h.dia, h.alter)
    else h.alter = memory.get(h.dia) ?? (clef === 'perc' ? 0 : keyAlter(fifths, pitchFromDia(h.dia).step))
  }
  // augmentation dots
  for (const d of syms.filter((q) => q.cls === 'dot' && !q.used)) {
    const cand = heads.filter((h) => d.x0 > h.x1 - s * 0.1 && d.x0 - h.x1 < s * 2.2 && near(h.y, d.y, s * 0.78)).sort((p, q) => q.x1 - p.x1 || Math.abs(p.y - d.y) - Math.abs(q.y - d.y))[0]
    if (!cand) continue
    d.used = true
    cand.dotAt.push(d.y)
  }
}

function makeGroups(st: Staff, heads: Head[], rests: Sym[], syms: Sym[]): Group[] {
  const s = st.s
  const sets: Head[][] = []
  for (const h of [...heads].sort((a, b) => a.x0 - b.x0)) {
    const g = sets.find((q) => (h.stem ? q[0].stem === h.stem : !q[0].stem && q[0].kind === h.kind && near(q[0].x0, h.x0, s * 1.3)))
    if (g) g.push(h)
    else sets.push([h])
  }
  // stems of two voices may lie on top of each other; a chord has heads of one kind only
  const twoVoices = new Map<Head[], boolean>()
  for (const g of [...sets]) {
    const [open, full] = [g.filter((h) => h.kind === 'half'), g.filter((h) => h.kind === 'black')]
    if (!open.length || !full.length || g.some((h) => h.small)) continue
    sets.splice(sets.indexOf(g), 1, open, full)
    const upper = Math.min(...open.map((h) => h.y)) < Math.min(...full.map((h) => h.y))
    twoVoices.set(open, upper).set(full, !upper)
  }
  const flags = syms.filter((q) => q.cls.startsWith('flag'))
  const out: Group[] = []
  const graces: { x: number; heads: Head[]; base: Base }[] = []
  for (const g of sets) {
    const h = g[0]
    const v = h.stem
    const x = Math.min(...g.map((q) => q.x0))
    let base: Base = h.kind === 'whole' ? 1 : h.kind === 'half' ? 2 : 4
    if (base === 4 && v) {
      const f = flags.find((q) => near(q.x0, v.x0, s * 0.4) && q.y1 > v.y0 - s && q.y0 < v.y1 + s)
      const k = f ? { flag8: 1, flag16: 2, flag32: 3, flag64: 4 }[f.cls.slice(0, -1)]! : v.beams.length
      base = (4 << Math.min(4, k)) as Base
    }
    if (g.every((q) => q.small)) {
      graces.push({ x, heads: g, base: base < 8 ? 8 : base })
      continue
    }
    // every head of a chord may carry its dot; count them once
    const rows = g.flatMap((q) => q.dotAt)
    const dots = Math.min(2, Math.max(0, ...rows.map((y) => rows.filter((q) => near(q, y, s * 0.3)).length)))
    out.push({ x, xc: (h.x0 + h.x1) / 2, x1: Math.max(...g.map((q) => q.x1)), heads: g.sort((a, b) => b.y - a.y), base, dots, y: g.reduce((a, q) => a + q.y, 0) / g.length, up: twoVoices.get(g) ?? v?.up, beam: v?.group, artics: [] })
  }
  for (const r of rests) {
    let base: Base
    if (r.cls === 'bar') base = st.lines.some((l) => near(r.y0, l, s * 0.2)) && !st.lines.some((l) => near(r.y1, l, s * 0.12) && near(r.y1, st.lines[2], s * 0.2)) ? 1 : 2
    else base = Number(r.cls.slice(4)) as Base
    const dots = syms.filter((d) => d.cls === 'dot' && !d.used && d.x0 > r.x1 - s * 0.1 && d.x0 - r.x1 < s * 1.6 && d.y > r.y0 - s * 0.6 && d.y < r.y1 + s * 0.6)
    dots.forEach((d) => (d.used = true))
    out.push({ x: r.x0, xc: r.x, x1: r.x1, heads: [], base, dots: Math.min(2, dots.length), y: (r.y0 + r.y1) / 2, artics: [] })
  }
  out.sort((a, b) => a.x - b.x)
  for (const g of graces.reverse()) {
    const host = out.find((q) => q.heads.length && q.x > g.x)
    if (host) (host.graces ??= []).unshift({ id: uid(), notes: g.heads.map(toNote), base: g.base, slash: true })
  }
  for (const q of syms) {
    const kind: Artic | undefined = q.cls === 'staccato' || (q.cls === 'dot' && !q.used) ? 'stacc' : q.cls === 'tenuto' ? 'ten' : q.cls === 'accent' ? 'acc' : q.cls === 'marcato' ? 'marc' : q.cls.startsWith('fermata') ? 'fermata' : undefined
    if (!kind) continue
    const host = out.filter((g) => near((g.x + g.x1) / 2, q.x, s * 0.6) && (g.heads.length || kind === 'fermata')).sort((a, b) => Math.abs(a.y - q.y) - Math.abs(b.y - q.y))[0]
    if (host && !host.artics.includes(kind) && Math.abs(host.y - q.y) < s * (kind === 'stacc' ? 2.2 : 9)) host.artics.push(kind)
  }
  // dynamics made of single letters
  const letters = syms.filter((q) => DYN.has(q.cls) || q.cls === 'm').sort((a, b) => a.x - b.x)
  for (let i = 0; i < letters.length; ) {
    let t = letters[i].cls
    let j = i + 1
    while (j < letters.length && letters[j].x0 - letters[j - 1].x1 < s * 0.6 && near(letters[j].y, letters[i].y, s * 0.5)) t += letters[j++].cls
    const host = DYN.has(t) && out.filter((g) => g.heads.length).sort((a, b) => Math.abs(a.xc - letters[i].x) - Math.abs(b.xc - letters[i].x))[0]
    if (host && Math.abs(host.xc - letters[i].x) < s * 4) host.dyn = t as Dynamic
    i = j
  }
  return out
}
const toNote = (h: Head): Note => ({ ...pitchFromDia(h.dia), alter: h.alter ?? 0, id: h.id })

/** Applies printed tuplet numbers to the notes they stand over. */
function markTuplets(groups: Group[], syms: Sym[], words: Word[], st: Staff) {
  const nums = [
    ...syms.filter((q) => /^d[3567]$/.test(q.cls) && !(q.x < (groups[0]?.x ?? 0) && q.y1 - q.y0 > st.s * 1.6)).map((q) => ({ n: Number(q.cls[1]), x: q.x, y: (q.y0 + q.y1) / 2 })),
    ...words.filter((w) => /^[3567]$/.test(w.text) && w.size > 0 && w.size < st.s * 3 && !words.some((q) => q !== w && w.x0 - q.x1 < w.size * 0.4 && w.x0 - q.x1 > -w.size * 0.3 && near(q.y, w.y, w.size))).map((w) => ({ n: Number(w.text), x: (w.x0 + w.x1) / 2, y: w.y - w.size * 0.35 })),
  ]
  for (const t of nums) {
    let best: { list: Group[]; cost: number } | undefined
    const seqs = [groups, groups.filter((g) => !g.heads.length || g.up !== false), groups.filter((g) => !g.heads.length || g.up !== true)]
    for (const seq of seqs)
      for (let i = 0; i < seq.length; i++) {
        let sum = 0
        for (let j = i; j < seq.length && j < i + 2 * t.n; j++) {
          if (seq[j].tup) break
          sum += durTicks(seq[j])
          const unit = sum / t.n
          if (j === i || ![PPQ * 2, PPQ, PPQ / 2, PPQ / 4, PPQ / 8].includes(unit)) continue
          if (Math.max(...seq.slice(i, j + 1).map((g) => durTicks(g))) > unit * 2) continue
          const c = (seq[i].x + seq[j].x1) / 2
          const y = seq.slice(i, j + 1).reduce((a, g) => a + g.y, 0) / (j - i + 1)
          const sameBeam = seq.slice(i, j + 1).every((g) => g.beam && g.beam === seq[i].beam)
          const cost = Math.abs(c - t.x) / st.s + Math.abs(y - t.y) / st.s / 12 - (sameBeam ? 1 : 0)
          if (Math.abs(c - t.x) < st.s * 2.6 && (!best || cost < best.cost)) best = { list: seq.slice(i, j + 1), cost }
        }
      }
    if (!best) continue
    const tup = { id: uid('t'), num: t.n, den: t.n === 3 ? 2 : 4 }
    for (const g of best.list) g.tup = tup
  }
}

const JUMPS: [RegExp, Jump][] = [
  [/^d\.?\s*c\.?\s*al\s*fine/i, 'dcFine'],
  [/^d\.?\s*s\.?\s*al\s*fine/i, 'dsFine'],
  [/^d\.?\s*c\.?\s*al\s*coda/i, 'dcCoda'],
  [/^d\.?\s*s\.?\s*al\s*coda/i, 'dsCoda'],
  [/^(d\.\s*c\.|da capo)$/i, 'dc'],
  [/^(d\.\s*s\.|dal segno)$/i, 'ds'],
  [/^to coda/i, 'toCoda'],
  [/^fine$/i, 'fine'],
]
function readMarks(bar: BarData, words: Word[], syms: Sym[], tempos: { bar: number; bpm: number }[], index: number, st: Staff) {
  const lines = words
    .filter((w) => w.y > st.lines[0] - st.s * 14)
    .sort((a, b) => a.y - b.y || a.x0 - b.x0)
    .reduce<Word[][]>((a, w) => {
      const l = a.find((q) => near(q[0].y, w.y, 1) && w.x0 - q[q.length - 1].x1 < w.size)
      if (l) l.push(w)
      else a.push([w])
      return a
    }, [])
  for (const l of lines) {
    const t = l.map((w) => w.text).join(' ').trim()
    const bpm = /=\s*(?:c\.?\s*)?(\d{2,3})/.exec(t)
    if (bpm) tempos.push({ bar: index, bpm: Number(bpm[1]) })
    const j = JUMPS.find(([re]) => re.test(t))
    if (j) bar.info.jump = j[1]
  }
  // lines of the last bar of a system may be right-aligned to its end
  if (syms.some((q) => q.cls === 'segno' && q.y1 < st.lines[0])) bar.info.jump ??= 'segno'
  if (syms.some((q) => q.cls === 'coda' && q.y1 < st.lines[0])) bar.info.jump ??= 'coda'
}
/** Names of sections, in a frame or well-known words, centred on or starting at a bar line. */
function readSections(art: PageArt, st: Staff, bars: BarData[], lo: number) {
  for (const w of art.words.filter((q) => q.size > 0 && q.y < st.lines[0] - st.s && q.y > lo)) {
    const next = art.words.find((q) => q.size > 0 && near(q.y, w.y, 1) && q.x0 > w.x1 && q.x0 - w.x1 < w.size * 0.6 && q.text.length < 12)
    const t = next ? `${w.text} ${next.text}` : w.text
    const x1 = next?.x1 ?? w.x1
    const box = [w.y - w.size * 1.8, w.y - w.size * 0.6, w.y + w.size * 0.05, w.y + w.size].reduce((n, y, i, l) => n + (i % 2 ? 0 : +art.h.some((q) => near(q.x0, w.x0, st.s * 1.3) && near(q.x1, x1, st.s * 1.3) && q.y0 > y && q.y0 < l[i + 1])), 0) === 2
    if (!(/^(verse|chorus|refrain|bridge|intro|outro|solo|interlude|pre-?chorus|strophe|ending|tag|vamp|instrumental)\b[\s\d]*$/i.test(t) || (box && /^[\p{Lu}\d][\p{L}\d' ]*$/u.test(t)))) continue
    const mid = (w.x0 + x1) / 2
    const dist = (b: BarData, i: number) => (i ? Math.min(Math.abs(b.x0 - w.x0), Math.abs(b.x0 - mid)) : Math.max(0, Math.min(w.x0, mid) - (b.groups.flat()[0]?.x ?? b.x0) + st.s * 3))
    const host = bars.map((b, i) => ({ b, d: dist(b, i) })).sort((p, q) => p.d - q.d)[0]?.b
    if (!host) continue
    host.info.section = t
    w.size = 0
    if (next) next.size = 0
  }
}
function readVoltas(art: PageArt, syms: Sym[], st: Staff, bars: BarData[], lo: number, before: number[] | undefined) {
  const digits = syms.filter((q) => /^d[1-4]$/.test(q.cls) && q.y1 < st.lines[0]).map((q): Word => ({ text: q.cls[1], x0: q.x0, x1: q.x1, y: q.y1, size: (q.y1 - q.y0) * 1.4, bold: true, italic: false }))
  const cover = (line: Segment, nums: number[]) => {
    for (const b of bars) if ((Math.min(b.x1, line.x1) - Math.max(b.x0, line.x0)) / (b.x1 - b.x0) > 0.5) b.info.volta = nums
  }
  // a bracket from the line above goes on without a number
  const first = before && art.h.find((h) => h.x1 - h.x0 > st.s * 4 && h.y0 < st.lines[0] - st.s && h.y0 > lo && h.x0 < (bars[0]?.groups.flat()[0]?.x ?? 0) && ![...art.words, ...digits].some((w) => w.y > h.y0 && w.y < h.y0 + st.s * 4 && w.x0 >= h.x0 - 1 && w.x0 < h.x0 + st.s * 3 && /^[1-4]/.test(w.text)))
  if (first) cover(first, before)
  for (const w of [...art.words, ...digits]) {
    const m = /^([1-4])[.,]?(?:\s*[,-]?\s*([2-4])\.?)?$/.exec(w.text)
    if (!m || w.y > st.lines[0] || w.y < lo) continue
    const line = art.h.find((h) => h.y0 < w.y && h.y0 > w.y - w.size * 2.2 && h.x0 < w.x0 + 1 && h.x0 > w.x0 - st.s * 3 && h.x1 - h.x0 > st.s * 4)
    if (!line) continue
    const nums = m[2] ? Array.from({ length: +m[2] - +m[1] + 1 }, (_, i) => +m[1] + i) : [+m[1]]
    cover(line, nums)
    w.size = 0
  }
}

function linkCurves(curves: Page['curves'], evs: Group[], st: Staff, k: number, ties: { from: Group; to: Group; heads: [Head, Head][] }[], slurs: { part: number; a: Group; b: Group }[]) {
  const s = st.s
  const notes = evs.filter((g) => g.heads.length)
  if (!notes.length) return
  const last = notes[notes.length - 1]
  const match = (a: Group, b: Group): [Head, Head][] => a.heads.flatMap((h) => b.heads.filter((q) => q.dia === h.dia).map((q) => [h, q] as [Head, Head]))
  for (const c of curves) {
    if (Math.min(...notes.map((g) => Math.abs(g.y - c.y0) + Math.abs(g.xc - c.x0))) > s * 9) continue
    const y = (g: Group, cy: number) => Math.min(...g.heads.map((h) => Math.abs(h.y - cy)))
    const left = notes.filter((g) => near(g.xc, c.x0, s * 2.2) || near(g.x1, c.x0, s * 1.2)).sort((a, b) => Math.abs(a.xc - c.x0) + y(a, c.y0) * 0.5 - Math.abs(b.xc - c.x0) - y(b, c.y0) * 0.5)[0]
    const right = notes.filter((g) => near(g.xc, c.x1, s * 2.2) || near(g.x, c.x1, s * 1.2)).filter((g) => g !== left && (!left || g.x > left.x)).sort((a, b) => Math.abs(a.xc - c.x1) + y(a, c.y1) * 0.5 - Math.abs(b.xc - c.x1) - y(b, c.y1) * 0.5)[0]
    if (left && right) {
      const between = notes.filter((g) => g.x > left.x + s && g.x < right.x - s && (g.up === undefined || left.up === undefined || g.up === left.up))
      const same = match(left, right).filter(([h]) => near(h.y, c.y0, s * 1.5) && near(h.y, c.y1, s * 1.5))
      if (same.length && !between.length) {
        same.sort((p, q) => Math.abs(p[0].y - c.y0) - Math.abs(q[0].y - c.y0))
        ties.push({ from: left, to: right, heads: [same[0]] })
      } else slurs.push({ part: k, a: left, b: right })
    } else if (left && left === last && c.x1 > last.x1 + s) ties.push({ from: left, to: left, heads: left.heads.filter((h) => near(h.y, c.y0, s * 1.6)).map((h) => [h, h]) })
  }
}

/** Hyphens and extender lines are often drawn as strokes. */
function dashes(page: Page, st: Staff, words: Word[]): Word[] {
  const s = st.s
  const rows = words.filter((w) => w.size > 0)
  const at = (x0: number, x1: number, y: number): Word[] => {
    const w = rows.find((q) => y < q.y - q.size * 0.12 && y > q.y - q.size * 0.5)
    return w && x1 - x0 < s * 1.8 ? [{ text: '-', x0, x1, y: w.y, size: w.size, bold: false, italic: false }] : []
  }
  return [...page.art.h.filter((h) => h.x1 - h.x0 > s * 0.2 && h.y0 > st.lines[4]).flatMap((h) => at(h.x0, h.x1, h.y0)), ...[...page.syms, ...page.other, ...(page.art.marks ?? [])].filter((b) => b.y0 > st.lines[4] && b.y1 - b.y0 < s * 0.4 && b.x1 - b.x0 > (b.y1 - b.y0) * 1.8).flatMap((b) => at(b.x0, b.x1, (b.y0 + b.y1) / 2))]
}
/** Syllables below a staff; each belongs to the note above it. */
function readLyrics(words: Word[], dash: Word[], evs: Group[], st: Staff, out: Map<Group, ({ text: string; syl: SylType } | null)[]>, open: boolean[], raster = false): boolean[] {
  const notes = evs.filter((g) => g.heads.length)
  if (!notes.length) return open
  const rows: Word[][] = []
  for (const w of words.filter((q) => q.size > 0 && !(q.italic && raster)).sort((a, b) => a.y - b.y || a.x0 - b.x0)) {
    const r = rows.find((q) => near(q[0].y, w.y, w.size * 0.25))
    if (r) r.push(w)
    else rows.push([w])
  }
  // texts of two voices printed on top of each other are two lines
  if (!raster)
    for (const r of [...rows]) {
      r.sort((a, b) => a.x0 - b.x0)
      const under: Word[] = []
      let p: Word | undefined
      for (const w of [...r]) {
        if (p && p.x1 - w.x0 > Math.min(p.x1 - p.x0, w.x1 - w.x0) * 0.3 && /\p{L}/u.test(w.text) && /\p{L}/u.test(p.text)) {
          under.push(w)
          r.splice(r.indexOf(w), 1)
        } else p = w
      }
      if (under.length) rows.push(under)
    }
  let verse = 0
  for (const r of rows) {
    r.sort((a, b) => a.x0 - b.x0)
    const real = r.filter((w) => /[\p{L}\d]/u.test(w.text))
    if (!real.some((w) => /\p{L}/u.test(w.text)) || r[0].size < st.s * 1.2) continue
    // bracket corners beside a tuplet number
    if (real.some((w) => /^\d/.test(w.text)) && !real.some((w) => /\p{L}{2}/u.test(w.text))) continue
    // a lyric line follows the notes
    const fits = real.filter((w) => notes.some((g) => near(g.xc, (w.x0 + w.x1) / 2, st.s * 2.2) || near(g.x, w.x0, st.s * 1.5)))
    if (fits.length < real.length * 0.6 || (real.length < (raster ? 2 : 4) && notes.length > 6 && !out.size) || (real.length < 2 && notes.length > 3 && !out.size)) continue
    // syllables are centred on their notes or begin with them; other text meets the notes by chance
    const exact = real.filter((w) => notes.some((g) => near(g.xc, (w.x0 + w.x1) / 2, st.s * 0.55) || near(g.x, w.x0, st.s * 0.45)))
    if (!raster && real.length > 2 && exact.length < real.length * 0.45) continue
    // every other verse may be in italics, but so are playing instructions
    if (r.filter((w) => w.italic).length > r.length / 2 && (real.length < 4 || exact.length < real.length * 0.7)) continue
    if (/public domain|copyright|©|all rights|https?:|www\./i.test(real.map((w) => w.text).join(' '))) continue
    // chord names below the staff
    if (!raster && real.length > 2 && real.filter((w) => /^[A-H]/.test(w.text) && parseChord(w.text)).length > real.length * 0.7) continue
    let prev: { text: string; syl: SylType } | undefined
    for (const w of [...r]) {
      // syllables printed without a gap, one per note
      if (!w.runs || w.runs.length < 2 || /^[-–\d]/.test(w.text)) continue
      const own = w.runs.map((q) => notes.reduce((a, g) => (Math.abs(g.xc - (q.x0 + q.x1) / 2) < Math.abs(a.xc - (q.x0 + q.x1) / 2) ? g : a)))
      if (own.some((g, i) => i && g.xc - own[i - 1].xc < st.s * (raster ? 1.8 : 1)) || (!raster && own.some((g, i) => Math.abs(g.xc - (w.runs![i].x0 + w.runs![i].x1) / 2) > st.s * 2))) continue
      r.splice(r.indexOf(w), 1, ...w.runs.flatMap((q, i) => [{ ...w, ...q, runs: undefined }, ...(i + 1 < w.runs!.length && !/[^\p{L}\p{N}]$/u.test(q.text) && w.runs![i + 1].x0 - q.x1 < w.size * 0.09 ? [{ ...w, text: '-', x0: q.x1, x1: q.x1, runs: undefined }] : [])]))
    }
    r.push(...dash.filter((d) => near(d.y, r[0].y, r[0].size * 0.25)))
    r.sort((a, b) => a.x0 - b.x0)
    for (const w of r) {
      if (/^[-–‐‑—]+$/.test(w.text)) {
        if (prev) prev.syl = prev.syl === 'end' ? 'middle' : prev.syl === 'single' ? 'begin' : prev.syl
        // long words get several hyphens; one at the start of a line repeats the last one
        if (prev || open[verse]) open[verse] = true
        continue
      }
      if (/^_+$/.test(w.text) || (/^\d+\.?$/.test(w.text) && w.x1 < notes[0].xc)) continue
      let text = w.text
      const tail = /^(.*\p{L})[-–‐]$/u.exec(text)
      if (tail) text = tail[1]
      const c = (w.x0 + w.x1) / 2
      const g = notes.filter((q) => !out.get(q)?.[verse]).sort((a, b) => Math.min(Math.abs(a.xc - c), Math.abs(a.x - w.x0)) - Math.min(Math.abs(b.xc - c), Math.abs(b.x - w.x0)))[0]
      if (!g || Math.abs(g.xc - c) > st.s * 5) {
        if (prev) prev.text += ' ' + text
        continue
      }
      const syl = { text, syl: (open[verse] ? 'end' : 'single') as SylType }
      open[verse] = !!tail
      if (tail) syl.syl = syl.syl === 'end' ? 'middle' : 'begin'
      const list = out.get(g) ?? []
      while (list.length < verse) list.push(null)
      list[verse] = syl
      out.set(g, list)
      prev = syl
    }
    verse++
  }
  return open
}

const CHORDISH = (t: string) => parseChord(t.replace(/^\(|\)$/g, '').replaceAll('ø', 'm7b5').replaceAll('°', 'dim').replaceAll('−', '-'))
/** Chord names stand in a row above the top staff. */
function findChords({ art, syms, other }: Page, sys: System, above: number, share = 0): Word[] {
  const st = sys.staves[0]
  const s = st.s
  const area = art.words.filter((w) => w.size > 0 && w.y < st.lines[0] + s * 0.5 && w.y > Math.max(above + s * 2, st.lines[0] - s * 20) && w.x1 > st.x0 - s && w.x0 < st.x1 + s)
  // accidentals may come from the music font, and superscripts sit higher
  const pieces = [
    ...area.map((w) => ({ ...w, from: [w] })),
    ...syms.filter((q) => (q.cls === 'sharp' || q.cls === 'flat') && q.y < st.lines[0] && q.y > st.lines[0] - s * 20).map((q) => ({ text: q.cls === 'sharp' ? '#' : 'b', x0: q.x0, x1: q.x1, y: q.y1, size: 0, bold: false, italic: false, from: [] as Word[], sym: q as Sym | undefined })),
    // the triangle of a major seventh
    ...other.filter((q) => q.y1 < st.lines[0] && q.y1 > st.lines[0] - s * 20 && near(q.x1 - q.x0, q.y1 - q.y0, s * 0.35) && q.x1 - q.x0 > s * 0.7 && q.x1 - q.x0 < s * 2).map((q) => ({ text: 'maj7', x0: q.x0, x1: q.x1, y: q.y1, size: 0, bold: false, italic: false, from: [] as Word[], sym: undefined })),
  ].sort((a, b) => a.x0 - b.x0)
  type Token = Word & { from: Word[]; sym?: Sym }
  const tokens: Token[] = []
  const signs: [Token, Sym][] = []
  for (const w of pieces) {
    const p = tokens.findLast((t) => w.x0 - t.x1 < t.size * (w.size > t.size * 0.9 ? 0.1 : 0.35) && w.x0 - t.x1 > -t.size * 0.3 && w.y <= t.y + t.size * (w.size ? 0.3 : 0.5) && w.y > t.y - t.size * 0.9)
    if (p && (w.size === 0 || w.size < p.size * 1.05) && !(/^[A-H]/.test(w.text) && !/[/(]$/.test(p.text))) {
      p.text += w.text
      p.x1 = w.x1
      p.from.push(...w.from)
      if ('sym' in w && w.sym) signs.push([p, w.sym])
    } else if (w.size) tokens.push(w)
  }
  const rows: Token[][] = []
  for (const w of tokens) {
    const r = rows.find((q) => near(q[0].y, w.y, w.size * 0.4))
    if (r) r.push(w)
    else rows.push([w])
  }
  // the row with the most chord names wins; the others are titles, tempo marks, expressions
  const score = (r: Word[]) => r.filter((w) => CHORDISH(w.text)).length - r.filter((w) => !CHORDISH(w.text)).length * 0.45
  const best = rows.sort((a, b) => score(b) - score(a))[0]
  if (!best || score(best) <= 0.5) return []
  // where lyrics may stand, a row must consist of chord names
  if (share && (best.length < 3 || best.filter((w) => CHORDISH(w.text)).length < best.length * share || !best.some((w) => /^[A-H][^\p{L}]*(m|b|♭|#|♯|\d|maj|sus|dim|\/)/u.test(w.text)))) return []
  const size = Math.max(...best.filter((w) => CHORDISH(w.text)).map((w) => w.size))
  const out: Word[] = []
  // names are moved up one by one where notes are in the way
  for (const r of rows)
    for (const w of r) {
      if (!CHORDISH(w.text) || (score(r) <= 0.5 && !near(w.size, size, size * 0.04)) || out.some((q) => near(q.x0, w.x0, s))) continue
      out.push({ ...w })
      w.from.forEach((q) => (q.size = 0))
      signs.forEach(([t, q]) => t === w && (q.used = true))
    }
  return out
}
function placeChord(w: Word, bars: BarData[], s: number) {
  const b = bars.find((q) => w.x0 < q.x1 - s * 0.6 && w.x0 >= q.x0 - s * 2) ?? bars[bars.length - 1]
  b?.chords.push({ tick: w.x0, text: w.text })
}

// ---------------------------------------------------------------- assembling the score
function assemble(d: {
  raster: boolean
  bars: BarData[]
  count: number
  braces: number[]
  names: (string | undefined)[]
  heading: { title: string; subtitle: string; composer: string; lyricist: string }
  ties: { from: Group; to: Group; heads: [Head, Head][] }[]
  slurs: { part: number; a: Group; b: Group }[]
  tempoAt: { bar: number; bpm: number }[]
  lyricsOf: Map<Group, ({ text: string; syl: SylType } | null)[]>
  meter0: Meter
}): Recognised {
  const { bars } = d
  if (!bars.length) throw new Error('Staves were found, but no notes.')
  const doubtful: number[] = []
  // which staves belong together
  const parts: number[][] = []
  const clef0 = (k: number) => bars.find((b) => b.clef[k])?.clef[k] ?? 'G'
  for (let k = 0; k < d.count; k++) {
    const pair = d.braces.includes(k) || (d.count === 2 && clef0(0) === 'G' && clef0(1) === 'F' && !d.names[1])
    if (pair && k + 1 < d.count) {
      parts.push([k, k + 1])
      k++
    } else parts.push([k])
  }
  const infos: MeasureInfo[] = bars.map((b) => ({ id: uid('m'), ...b.info }))
  const key0 = parts.map((p) => bars.find((b) => b.keys[p[0]] !== undefined)?.keys[p[0]] ?? 0)
  // most parts sound as written; the odd ones out are transposing instruments
  const plain = parts.map((_, i) => i).filter((i) => clef0(parts[i][0]) !== 'perc')
  const inst = parts.map((p, i) => pickInstrument(d.names[p[0]] ?? d.names[p[1]], p.map(clef0), plain.length > 1 ? key0[i] : undefined, mode(plain.map((q) => key0[q]))))
  const lead = plain.find((i) => !(inst[i].transpose && inst[i].transpose.chrom % 12)) ?? plain[0] ?? 0
  const leadShift = inst[lead]?.transpose && inst[lead].transpose.chrom % 12 ? inst[lead].transpose : undefined
  const concert = (f: number) => (leadShift ? f - ((-leadShift.chrom * 7) % 12 > 6 ? ((-leadShift.chrom * 7) % 12) - 12 : (-leadShift.chrom * 7) % 12) : f)
  infos[0].meter = d.meter0
  infos[0].key = { fifths: concert(key0[lead] ?? 0) }
  infos[0].tempo = 100
  let curKey = key0[lead] ?? 0
  let curMeter = d.meter0
  const meters: Meter[] = []
  bars.forEach((b, m) => {
    if (m && b.meter && (b.meter.beats !== curMeter.beats || b.meter.unit !== curMeter.unit)) infos[m].meter = curMeter = b.meter
    const k = b.keys[parts[lead][0]]
    if (m && k !== undefined && k !== curKey) infos[m].key = { fifths: concert((curKey = k)) }
    meters.push(curMeter)
  })
  for (const t of d.tempoAt) infos[t.bar].tempo = t.bpm

  const evOf = new Map<Group, Ev>()
  const score: Score = {
    title: d.heading.title,
    subtitle: d.heading.subtitle,
    composer: d.heading.composer,
    lyricist: d.heading.lyricist,
    copyright: '',
    settings: { ...DEFAULT_SETTINGS },
    measures: infos,
    parts: parts.map((staves, i): Part => {
      const p = newPart({ ...inst[i], clefs: staves.map(clef0) }, 0)
      p.measures = bars.map(() => emptyMeasure(staves.length))
      return p
    }),
  }
  // length of an incomplete first bar
  const full = (m: number) => (PPQ * 4 * meters[m].beats) / meters[m].unit
  const lenOf = (m: number, limit: number) => Math.max(0, ...bars[m].groups.map((g) => (g.some((q) => q.heads.length) ? makeMeasureVoice(g, limit).used : 0)))
  const lens = bars.map((_, m) => full(m))
  const l0 = lenOf(0, full(0))
  const end = bars.length - 1
  // in a scan a value may have been misread instead, which must not move the whole piece
  const upbeat = !d.raster || l0 <= full(0) / 2 || lenOf(end, full(end)) + l0 === full(end)
  if (l0 > 0 && l0 < full(0) && upbeat) {
    infos[0].length = l0
    lens[0] = l0
  }
  // a drawing is read without mistakes, so bars that are too long or too short were written that way
  if (!d.raster)
    bars.forEach((b, m) => {
      const wants = b.groups.filter((g) => g.some((q) => q.heads.length)).map((g) => makeMeasureVoice(g, full(m), [], true).want)
      const most = Math.round(Math.max(0, ...wants))
      const agree = wants.every((w) => Math.abs(w - most) < 2)
      if (!wants.length || Math.abs(most - lens[m]) < 2) return
      // one staff that fits the metre is enough to keep it; a shorter bar must be short in every staff
      if (most < full(m) ? !agree || wants.length < d.count : wants.some((w) => Math.abs(w - full(m)) < 2)) return
      infos[m].length = lens[m] = most
      if (Math.abs(most - full(m)) < 2) delete infos[m].length
    })
  bars.forEach((b, m) => {
    // staves that add up tell where the notes of the others stand
    const sure = b.groups.filter((g) => g.some((q) => q.heads.length) && Math.abs(makeMeasureVoice(g, lens[m], [], true).want - lens[m]) < 2).flat()
    parts.forEach((staves, i) => {
      const pm = score.parts[i].measures[m]
      staves.forEach((k, si) => {
        const groups = b.groups[k] ?? []
        if (m && b.clef[k]) {
          pm.clefs ??= staves.map(() => null)
          pm.clefs[si] = b.clef[k]!
        }
        const r = makeMeasureVoice(groups, lens[m], sure.includes(groups[0]) ? [] : sure, !d.raster)
        // after an upbeat the last bar is shorter by as much
        const closing = m === end && lens[0] < full(0) && r.used + lens[0] === full(m)
        if (!r.ok && !closing && !doubtful.includes(m)) doubtful.push(m)
        if (r.voices.length)
          pm.staves[si] = r.voices.map((v) =>
            v.map((w): Ev => {
              const g = w.g as Group | undefined
              const e: Ev = { id: uid(), dur: { base: w.base, dots: w.dots }, notes: (g?.heads ?? []).map(toNote).sort((x, y) => midiOf(x) - midiOf(y)) }
              if (w.full) e.full = true
              if (w.tup) e.tuplet = w.tup
              if (g) {
                if (g.artics.length) e.artics = g.artics
                if (g.dyn) e.dyn = g.dyn
                if (g.graces) e.graces = g.graces
                const ly = d.lyricsOf.get(g)
                if (ly?.some(Boolean)) e.lyrics = Array.from(ly, (x) => x ?? null)
                evOf.set(g, e)
              }
              return e
            }),
          )
      })
      if (i === 0) {
        for (const c of b.chords.sort((x, y) => x.tick - y.tick)) {
          const parsed = CHORDISH(c.text)!
          const tick = tickAt(c.tick, b, lens[m], meters[m])
          if (!pm.chords.some((q) => q.tick === tick)) pm.chords.push({ id: uid('c'), tick, ...parsed })
        }
      }
    })
  })
  // ties: curves inside a line, and those that run over its end
  const order = parts.flatMap((staves) => staves.map((k) => bars.flatMap((b) => b.groups[k] ?? []).filter((g) => g.heads.length)))
  for (const t of d.ties) {
    let target = t.to
    if (t.from === t.to) {
      const row = order.find((o) => o.includes(t.from))!
      const nx = row[row.indexOf(t.from) + 1]
      if (!nx) continue
      target = nx
    }
    const a = evOf.get(t.from)
    const b = evOf.get(target)
    if (!a || !b) continue
    for (const [h] of t.heads) {
      const n = a.notes.find((q) => q.id === h.id)
      const to = b.notes.find((q) => diaOf(q) === h.dia)
      if (n && to) {
        n.tie = true
        to.alter = n.alter
      }
    }
  }
  // accidentals do not carry over a tie's bar line, but the tied note keeps them
  for (const q of d.slurs) {
    const a = evOf.get(q.a)
    const b = evOf.get(q.b)
    const part = parts.findIndex((p) => p.includes(q.part))
    if (a && b && a !== b) score.parts[part].spans.push({ id: uid('s'), start: a.id, end: b.id, kind: 'slur' })
  }
  const last = infos[infos.length - 1]
  if (!last.repeatEnd) last.barline ??= undefined
  const problems = validate(score)
  if (problems.length) console.warn('Recognised score is inconsistent', problems.slice(0, 5))
  return { score, doubtful }
}
function tickAt(x: number, b: BarData, len: number, meter: Meter): number {
  const pts: [number, number][] = []
  for (const g of b.groups) for (const q of g) if (q.at !== undefined && !(q.heads.length === 0 && q.base === 1)) pts.push([q.x, q.at])
  pts.sort((p, q) => p[0] - q[0] || p[1] - q[1])
  const beat = (PPQ * 4) / meter.unit
  const s = b.groups.flat().find((g) => g.heads.length)?.heads[0].staff.s ?? 5
  const hit = pts.filter((p) => near(p[0], x, s * 1.6)).sort((p, q) => Math.abs(p[0] - x) - Math.abs(q[0] - x))[0]
  if (hit) return hit[1]
  if (!pts.length || x < pts[0][0]) {
    const start = pts[0]?.[0] ?? b.x0
    if (pts.length || x - start < (b.x1 - start) * 0.3) return 0
  }
  const all: [number, number][] = [...(pts.length ? pts : ([[b.x0, 0]] as [number, number][])), [b.x1, len]]
  let i = 0
  while (i + 2 < all.length && all[i + 1][0] < x) i++
  const t = all[i][1] + ((x - all[i][0]) / (all[i + 1][0] - all[i][0] || 1)) * (all[i + 1][1] - all[i][1])
  return Math.max(0, Math.min(len - beat, Math.round(t / beat) * beat))
}
const mode = (v: number[]) => [...v].sort((a, b) => v.filter((x) => x === b).length - v.filter((x) => x === a).length || Math.abs(a) - Math.abs(b))[0] ?? 0

const plainName = (t: string) => t.toLowerCase().replace(/♭|\bflat\b/g, 'b').replace(/[^a-z]/g, '')
function pickInstrument(name: string | undefined, clefs: ClefName[], key: number | undefined, common: number): Instrument {
  if (clefs[0] === 'perc') return { ...INSTRUMENTS.find((i) => i.percussion)!, ...(name && { name }) }
  const n = name ? plainName(name) : ''
  // singers, not saxophones
  if (/^(mezzo)?(soprano|alto|tenor|baritone|bass|sopran|alt|bariton|bas|sop|ten|bar)[iv\d]*(solo|voice)?$/.test(n) && clefs.length === 1) return { ...INSTRUMENTS.find((i) => i.name === 'Voice')!, name: name!, abbr: name!.slice(0, 1).toUpperCase() + '.', clefs }
  const found = n ? (INSTRUMENTS.find((i) => plainName(i.name) === n) ?? INSTRUMENTS.find((i) => plainName(i.abbr) === n) ?? INSTRUMENTS.find((i) => n.length > 3 && !i.percussion && ((plainName(i.name).startsWith(n) && !(i.transpose && i.transpose.chrom % 12 && !plainName(i.name).replace(/in[bef]b?$/, '').startsWith(n) && n.length < 6)) || n.startsWith(plainName(i.name).replace(/in[bef]b?$/, ''))))) : undefined
  let inst: Instrument = found ?? (clefs.length === 2 ? INSTRUMENTS.find((i) => i.name === 'Piano')! : clefs[0] === 'G8vb' ? INSTRUMENTS.find((i) => i.name === 'Acoustic Guitar')! : { ...INSTRUMENTS[0], name: 'Melody', abbr: 'Mel.', program: clefs[0] === 'F' ? 32 : 52 })
  if (!found && name) inst = { ...inst, name, abbr: name.slice(0, 4) + '.' }
  const t = inst.transpose
  if (key !== undefined && (!found || !t || t.chrom % 12 === 0)) {
    const d = key - common
    const by: Record<number, { dia: number; chrom: number }> = { 2: { dia: -1, chrom: -2 }, 3: { dia: -5, chrom: -9 }, 1: { dia: -4, chrom: -7 } }
    if (by[d]) inst = { ...inst, transpose: by[d] }
  }
  return inst
}
