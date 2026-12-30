/** Where things are on the engraved pages, in CSS pixels relative to the pages container (unzoomed). */
import { measureLen } from '../../model/score'
import { slashAt, slashBeats, slashId } from '../../model/slash'
import type { Score } from '../../model/types'

export interface Box {
  x: number
  y: number
  w: number
  h: number
}
export interface StaffBox {
  m: number
  part: number
  staff: number
  x: number
  w: number
  top: number
  /** Distance between two staff lines */
  gap: number
  /** Last line, of the tablature if there is one */
  bottom: number
  /** The tablature, below the staff or alone in its place */
  tab?: { top: number; gap: number; only?: boolean }
  page: number
}
export const AFTER = 'after'
export interface Geometry {
  staves: StaffBox[]
  /** Boxes by event, note, chord id; `after` is the text after the music */
  items: Map<string, Box>
}
/** Places in a block of a page (a line of music, the heading), measured from the corner of a page of this width */
let known = new WeakMap<Element, Geometry & { width: number }>()
/** Lets everything be measured again, as when the font of the score has arrived. */
export const forgetPlaces = () => void (known = new WeakMap())

export function measureGeometry(root: HTMLElement, zoom: number): Geometry {
  const o = root.getBoundingClientRect()
  const staves: StaffBox[] = []
  const items = new Map<string, Box>()
  root.querySelectorAll<HTMLElement>('.page').forEach((pg, page) => {
    const c = pg.getBoundingClientRect()
    const [left, top, width] = [(c.left - o.left) / zoom, (c.top - o.top) / zoom, Math.round((c.width / zoom) * 10)]
    for (const block of pg.querySelector('.page-margin')?.children ?? []) {
      let g = known.get(block)
      if (!g || g.width !== width) {
        g = { ...measureBlock(block, c, zoom), width }
        known.set(block, g)
      }
      for (const s of g.staves) staves.push({ ...s, x: s.x + left, top: s.top + top, bottom: s.bottom + top, tab: s.tab && { ...s.tab, top: s.tab.top + top }, page })
      for (const [id, b] of g.items) items.set(id, { x: b.x + left, y: b.y + top, w: b.w, h: b.h })
    }
  })
  return { staves, items }
}
function measureBlock(block: Element, o: DOMRect, zoom: number): Geometry {
  const box = (e: Element): Box => {
    const r = e.getBoundingClientRect()
    return { x: (r.left - o.left) / zoom, y: (r.top - o.top) / zoom, w: r.width / zoom, h: r.height / zoom }
  }
  const page = 0
  const staves: StaffBox[] = []
  const items = new Map<string, Box>()
  block.querySelectorAll('g.staff').forEach((g) => {
    const k = /^st-(\d+)-(\d+)-(\d+)$/.exec(g.id)
    const lines = [...g.children].filter((c) => c.localName === 'path')
    if (!k || lines.length < 5) return
    const a = box(lines[0])
    const b = box(lines[4])
    const top = a.y + a.h / 2
    const bottom = b.y + b.h / 2
    staves.push({ m: +k[1], part: +k[2], staff: +k[3], x: a.x, w: a.w, top, bottom, gap: (bottom - top) / 4, page })
  })
  // tablature belongs to the staff above; its lines have gaps for the numbers
  block.querySelectorAll('g.staff[id^="tab-"]').forEach((g) => {
    const [, m, part] = g.id.split('-').map(Number)
    const sb = staves.findLast((s) => s.m === m && s.part === part)
    const paths = [...g.children].filter((c) => c.localName === 'path').map(box)
    const ys = paths.map((b) => b.y + b.h / 2).sort((a, b) => a - b)
    const lines = ys.filter((y, i) => !i || y - ys[i - 1] > 1)
    if (lines.length < 2) return
    const bottom = lines[lines.length - 1]
    const tab = { top: lines[0], gap: (bottom - lines[0]) / (lines.length - 1) }
    if (sb) return void Object.assign(sb, { bottom, tab })
    const x = Math.min(...paths.map((b) => b.x))
    // its lines are 1.75 times as far apart as those of a staff
    staves.push({ m, part, staff: 0, x, w: Math.max(...paths.map((b) => b.x + b.w)) - x, top: tab.top, bottom, gap: tab.gap / 1.75, tab: { ...tab, only: true }, page })
  })
  block.querySelectorAll('g.chord, g.tabGrp, g.rest, g.mRest, g.note, g.harm, g.fret, g.verse').forEach((g) => {
    if (!g.id) return
    const head = g.classList.contains('note') ? (g.querySelector('.notehead') ?? g) : g
    items.set(g.id, box(head))
  })
  if (block.classList.contains('stanzas')) items.set(AFTER, box(block))
  return { staves, items }
}
/** The one of these whose box is around a point: heads are hollow, and an x has more gaps than lines */
export const itemAt = (g: Geometry, ids: string[], x: number, y: number) =>
  ids.find((id) => {
    const b = g.items.get(id)
    return b && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h
  })
/** Staff nearest to a point, preferring the measure that contains it. */
export function staffAt(g: Geometry, x: number, y: number): StaffBox | undefined {
  let best: StaffBox | undefined
  let cost = Infinity
  for (const s of g.staves) {
    const dx = x < s.x ? s.x - x : x > s.x + s.w ? x - s.x - s.w : 0
    const mid = s.top + 2 * s.gap
    const dy = Math.min(Math.max(0, Math.abs(y - mid) - 2 * s.gap), s.tab ? Math.max(0, s.tab.top - y, y - s.bottom) : Infinity)
    const c = dy + dx * 3
    if (c < cost) {
      cost = c
      best = s
    }
  }
  return best && cost < best.gap * 9 ? best : undefined
}
/** The same staff in the bar of its line that is nearest to a point */
export function alongRow(g: Geometry, row: StaffBox, x: number): StaffBox {
  const off = (s: StaffBox) => Math.max(0, s.x - x, x - s.x - s.w)
  return g.staves.filter((s) => s.part === row.part && s.staff === row.staff && s.page === row.page && Math.abs(s.top - row.top) < row.gap).reduce((a, b) => (off(b) < off(a) ? b : a), row)
}
/** Whether a point is on the tablature rather than on the staff above it */
export const onTab = (s: StaffBox, y: number) => !!s.tab && (s.tab.only || y - s.top - 4 * s.gap > s.tab.top - y)
/** The slashes of a bar that shows one for each beat, with their places */
export const slashesOf = (g: Geometry, s: Score, sb: StaffBox) =>
  slashAt(s, sb.part, sb.staff, sb.m) === 'beats' ? slashBeats(s, sb.m).map((b, i) => ({ ...b, x: g.items.get(slashId(sb.m, sb.part, sb.staff, i))?.x ?? sb.x + (b.tick / measureLen(s, sb.m)) * sb.w })) : undefined
/** Horizontal position of a tick, interpolated between the engraved events of the measure. */
export function xOfTick(g: Geometry, s: Score, sb: StaffBox, tick: number, len: number, ticksOf: (e: Score['parts'][0]['measures'][0]['staves'][0][0][0]) => number): number {
  const pts: [number, number][] = []
  const pm = s.parts[sb.part]?.measures[sb.m]
  const slashes = pm && slashesOf(g, s, sb)
  slashes?.forEach((b) => pts.push([b.tick, b.x]))
  for (const v of (!slashes && pm?.staves[sb.staff]) || []) {
    let t = 0
    for (const e of v) {
      const b = g.items.get(e.id)
      if (b && !e.full) pts.push([t, b.x])
      else if (b) pts.push([0, sb.x + Math.min(sb.w * 0.2, sb.gap * 3)])
      t += ticksOf(e)
    }
  }
  pts.sort((a, b) => a[0] - b[0])
  if (!pts.length) return sb.x + (tick / len) * sb.w
  let a = pts[0]
  let b: [number, number] = [len, sb.x + sb.w]
  for (const p of pts) {
    if (p[0] <= tick) a = p
    else {
      b = p
      break
    }
  }
  return a[1] + ((tick - a[0]) / (b[0] - a[0] || 1)) * (b[1] - a[1])
}

/** Scrolls so that a place is in view. */
export function reveal(el: HTMLElement, y: number, h: number) {
  const top = el.scrollTop
  const pad = Math.min(90, el.clientHeight / 4)
  if (y - pad < top) el.scrollTo({ top: Math.max(0, y - pad), behavior: 'smooth' })
  else if (y + h + pad > top + el.clientHeight) el.scrollTo({ top: y + h + pad - el.clientHeight, behavior: 'smooth' })
}

/** One rectangle per system for a range of measures. */
export function systemRuns(g: Geometry, a: number, b: number) {
  const rows = new Map<number, { x: number; y: number; r: number; bottom: number }>()
  const list = g.staves.filter((s) => s.m >= a && s.m <= b)
  const topOf = (m: number) => list.filter((s) => s.m === m)
  for (let m = a; m <= b; m++) {
    const st = topOf(m)
    if (!st.length) continue
    const y = Math.min(...st.map((s) => s.top))
    const bottom = Math.max(...st.map((s) => s.bottom))
    const key = Math.round(y / 4)
    const e = [...rows.entries()].find(([k]) => Math.abs(k - key) < 3)?.[1]
    if (e) e.r = Math.max(e.r, st[0].x + st[0].w)
    else rows.set(key, { x: st[0].x, y, r: st[0].x + st[0].w, bottom })
  }
  return [...rows.values()].map((r) => ({ x: r.x, y: r.y - 6, w: r.r - r.x, h: r.bottom - r.y + 12 }))
}
