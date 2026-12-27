/** Finds staves, systems and bar lines on a page. */
import type { PageArt, Segment } from './page'

export interface Staff {
  /** Left and right end */
  x0: number
  x1: number
  /** y of the five lines, top to bottom */
  lines: number[]
  /** Staff space */
  s: number
}
export interface Bar {
  x0: number
  x1: number
  /** Thick stroke on the left/right side of the group, dots likewise */
  thick: boolean
  double: boolean
  startRepeat: boolean
  endRepeat: boolean
}
export interface System {
  staves: Staff[]
  bars: Bar[]
  page: number
}
export const near = (a: number, b: number, t: number) => Math.abs(a - b) <= t

export function findStaves(art: PageArt): Staff[] {
  // join pieces of the same line
  const segs = art.h.filter((s) => s.x1 - s.x0 > 8).sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0)
  const rows: { y: number; list: Segment[] }[] = []
  for (const s of segs) {
    const r = rows.findLast((q) => near(q.y, s.y0, 0.35))
    if (r) r.list.push(s)
    else rows.push({ y: s.y0, list: [s] })
  }
  const lines: { y: number; x0: number; x1: number }[] = []
  for (const r of rows) {
    r.list.sort((a, b) => a.x0 - b.x0)
    let cur: { y: number; x0: number; x1: number } | undefined
    for (const s of r.list) {
      if (cur && s.x0 <= cur.x1 + 3) cur.x1 = Math.max(cur.x1, s.x1)
      else lines.push((cur = { y: r.y, x0: s.x0, x1: s.x1 }))
    }
  }
  const long = lines.filter((l) => l.x1 - l.x0 > Math.min(60, art.width * 0.08)).sort((a, b) => a.y - b.y)
  const used = new Set<object>()
  const staves: Staff[] = []
  for (const a of long) {
    if (used.has(a)) continue
    const same = long.filter((l) => l !== a && !used.has(l) && l.y > a.y && near(l.x0, a.x0, 6) && near(l.x1, a.x1, 6))
    for (const b of same) {
      const gap = b.y - a.y
      if (gap < 2 || gap > 25) continue
      const five = [a, ...[1, 2, 3, 4].map((k) => same.find((l) => near(l.y, a.y + k * gap, Math.max(0.25, gap * (0.08 + 0.05 * k)))))]
      if (five.some((l) => !l)) continue
      five.forEach((l) => used.add(l!))
      const y = five.map((l) => l!.y)
      staves.push({ x0: Math.min(...five.map((l) => l!.x0)), x1: Math.max(...five.map((l) => l!.x1)), lines: y, s: (y[4] - y[0]) / 4 })
      break
    }
  }
  return staves.sort((a, b) => a.lines[0] - b.lines[0] || a.x0 - b.x0)
}

/** Groups staves joined by a vertical line at their left end. */
export function findSystems(art: PageArt, staves: Staff[], page: number): System[] {
  const out: System[] = []
  for (const st of staves) {
    const sys = out[out.length - 1]
    const up = sys?.staves[sys.staves.length - 1]
    const joined =
      up &&
      st.lines[0] > up.lines[4] &&
      art.v.some((v) => v.x0 > st.x0 - st.s * 1.5 && v.x0 < st.x1 + st.s && v.y0 <= up.lines[4] + st.s * 0.3 && v.y1 >= st.lines[0] - st.s * 0.3 && v.y1 - v.y0 > st.lines[0] - up.lines[4])
    if (joined) sys.staves.push(st)
    else out.push({ staves: [st], bars: [], page })
  }
  return out
}

export function findBars(art: PageArt, sys: System, heads: { x0: number; x1: number; y: number }[], dots: { x: number; y: number }[]) {
  const s0 = sys.staves[0].s
  const cover = (st: Staff) =>
    art.v.filter((v) => {
      const t = st.s * 0.45
      if (v.x0 < st.x0 - t || v.x0 > st.x1 + st.s * 0.6 || v.y0 > st.lines[0] + t || v.y1 < st.lines[4] - t) return false
      // a stem has a notehead next to it and usually sticks out on one side only
      const own = near(v.y0, st.lines[0], t) && near(v.y1, st.lines[4], t)
      const over = v.y1 - v.y0 > 4 * st.s + 2 * t && sys.staves.length === 1
      // the corner of a repeat ending may touch the bar line below it
      const corner = near(v.y1, st.lines[4], t) && art.h.some((h) => h.x1 - h.x0 > st.s * 3 && near(h.y0, v.y0, t) && (near(h.x0, v.x0, t) || near(h.x1, v.x0, t)))
      if (over && !own && !corner) return false
      return !heads.some((h) => v.x0 > h.x0 - st.s * 0.25 && v.x0 < h.x1 + st.s * 0.25 && h.y > v.y0 - st.s * 0.6 && h.y < v.y1 + st.s * 0.6 && (Math.abs(v.x0 - h.x0) < st.s * 0.3 || Math.abs(v.x0 - h.x1) < st.s * 0.3) && v.w < st.s * 0.35)
    })
  const lists = sys.staves.map(cover)
  // in a large system, one staff in three may hide it
  const enough = lists.length - Math.floor(lists.length / 3)
  const shown = (l: Segment[], v: Segment) => l.some((q) => near(q.x0, v.x0, s0 * 0.4))
  const xs = lists.flatMap((l, i) => l.filter((v) => !lists.slice(0, i).some((q) => shown(q, v)) && lists.filter((q) => shown(q, v)).length >= enough)).sort((a, b) => a.x0 - b.x0)
  const groups: Segment[][] = []
  for (const v of xs) {
    const g = groups[groups.length - 1]
    if (g && v.x0 - g[g.length - 1].x0 < s0 * 1.35) g.push(v)
    else groups.push([v])
  }
  sys.bars = groups
    .map((g) => {
      const x0 = g[0].x0 - g[0].w / 2
      const x1 = g[g.length - 1].x0 + g[g.length - 1].w / 2
      const st = sys.staves[0]
      const mid = st.lines[2]
      const pair = (from: number, to: number) => {
        const d = dots.filter((q) => q.x > from && q.x < to)
        return d.some((q) => near(q.y, mid - st.s / 2, st.s * 0.35)) && d.some((q) => near(q.y, mid + st.s / 2, st.s * 0.35))
      }
      const uniq = g.filter((v, i) => !i || v.x0 - g[i - 1].x0 > s0 * 0.15)
      return { x0, x1, thick: g.some((v) => v.w > s0 * 0.33), double: uniq.length > 1, endRepeat: pair(x0 - st.s * 1.5, x0), startRepeat: pair(x1, x1 + st.s * 1.5) }
    })
    // the line at the very start only joins the staves
    .filter((b) => b.x1 > sys.staves[0].x0 + s0 * 0.8 || b.startRepeat)
}
