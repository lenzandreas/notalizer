/** Recognises music symbols by the shape of their outline, whatever font they come from. */

/** Closed outlines as flat coordinate lists, y pointing down. */
export type Rings = number[][]
export interface Box4 {
  x0: number
  y0: number
  x1: number
  y1: number
}
export const GRID = 16

export function boundsOf(r: Rings): Box4 {
  const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }
  for (const p of r)
    for (let i = 0; i < p.length; i += 2) {
      if (p[i] < b.x0) b.x0 = p[i]
      if (p[i] > b.x1) b.x1 = p[i]
      if (p[i + 1] < b.y0) b.y0 = p[i + 1]
      if (p[i + 1] > b.y1) b.y1 = p[i + 1]
    }
  return b
}
/** Ink coverage of the outline in a grid stretched over its bounding box, 0..1 per cell. */
export function gridOf(r: Rings, b = boundsOf(r)): Float32Array {
  const N = GRID * 4
  const g = new Float32Array(GRID * GRID)
  const w = b.x1 - b.x0 || 1
  const h = b.y1 - b.y0 || 1
  for (let row = 0; row < N; row++) {
    const y = b.y0 + ((row + 0.5) / N) * h
    const cross: [number, number][] = []
    for (const p of r) {
      const n = p.length
      for (let i = 0; i < n; i += 2) {
        const x0 = p[i]
        const y0 = p[i + 1]
        const x1 = p[(i + 2) % n]
        const y1 = p[(i + 3) % n]
        if (y0 <= y !== y1 <= y) cross.push([((x0 + ((y - y0) / (y1 - y0)) * (x1 - x0) - b.x0) / w) * GRID, y1 > y0 ? 1 : -1])
      }
    }
    cross.sort((a, c) => a[0] - c[0])
    let wind = 0
    const gy = (row >> 2) * GRID
    for (let i = 0; i + 1 < cross.length; i++) {
      wind += cross[i][1]
      if (!wind) continue
      const a = Math.max(0, cross[i][0])
      const z = Math.min(GRID, cross[i + 1][0])
      for (let c = Math.floor(a); c < z; c++) g[gy + c] += (Math.min(z, c + 1) - Math.max(a, c)) / 4
    }
  }
  return g
}
/** Appends a cubic or quadratic curve to a ring as line segments. */
export function curveTo(ring: number[], c: number[], steps = 6) {
  const x0 = ring[ring.length - 2]
  const y0 = ring[ring.length - 1]
  for (let k = 1; k <= steps; k++) {
    const t = k / steps
    const u = 1 - t
    if (c.length === 4) ring.push(u * u * x0 + 2 * u * t * c[0] + t * t * c[2], u * u * y0 + 2 * u * t * c[1] + t * t * c[3])
    else ring.push(u ** 3 * x0 + 3 * u * u * t * c[0] + 3 * u * t * t * c[2] + t ** 3 * c[4], u ** 3 * y0 + 3 * u * u * t * c[1] + 3 * u * t * t * c[3] + t ** 3 * c[5])
  }
}

export interface Template {
  /** Symbol class, e.g. "black", "sharp", "rest4" */
  c: string
  /** Size in staff spaces */
  w: number
  h: number
  /** Reference point (the glyph's origin) below the top edge, in staff spaces */
  o: number
  /** Coverage grid, one hex digit per cell */
  g: string
}
export interface Match {
  cls: string
  /** 0 = identical */
  cost: number
  small: boolean
  /** Reference height below the top edge as a fraction of the height */
  ref: number
}
export class Matcher {
  private list: (Template & { v: Float32Array })[]
  constructor(templates: Template[]) {
    this.list = templates.map((t) => ({ ...t, v: Float32Array.from(t.g, (c) => parseInt(c, 16) / 15) }))
  }
  /** @param w,h size in staff spaces */
  match(g: Float32Array, w: number, h: number, only?: (cls: string) => boolean): Match | undefined {
    let best: Match | undefined
    for (const t of this.list) {
      if (only && !only(t.c)) continue
      for (const scale of SMALL.has(t.c) ? [1, 0.68] : [1]) {
        // small differences in size are normal between fonts, large ones are not
        const dw = Math.abs(Math.log(w / (t.w * scale)))
        const dh = Math.abs(Math.log(h / (t.h * scale)))
        if (dw > 0.6 || dh > 0.6) continue
        const size = (Math.max(0, dw - 0.08) + Math.max(0, dh - 0.08)) * 0.22
        if (best && size >= best.cost) continue
        let d = 0
        for (let i = 0; i < g.length; i++) d += Math.abs(g[i] - t.v[i])
        const cost = d / g.length + size
        if (!best || cost < best.cost) best = { cls: t.c, cost, small: scale < 1, ref: t.o / t.h }
      }
    }
    return best
  }
}
/** Symbols that also appear in a small size, for grace notes. */
const SMALL = new Set(['black', 'half', 'flag8u', 'flag8d', 'flag16u', 'flag16d', 'sharp', 'flat', 'natural'])
