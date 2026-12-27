/** What the readers for vector PDFs and for scans hand to the reconstruction. Page units, y pointing down. */
import type { Rings } from './shape'

export interface Segment {
  x0: number
  y0: number
  x1: number
  y1: number
  /** Thickness */
  w: number
}
/** A filled outline that is not a plain line. */
export interface Blob {
  x0: number
  y0: number
  x1: number
  y1: number
  /** Coverage grid, computed on demand; needed only for shapes that are not known yet */
  grid?: () => Float32Array
  rings?: Rings
  /** Outline contains curves */
  curved: boolean
  /** Height of the glyph's origin, when it comes from a font */
  base?: number
  /** What it is, if already known */
  cls?: string
  /** Size of the font it comes from */
  em?: number
}
/** A tie or slur */
export interface Curve {
  x0: number
  y0: number
  x1: number
  y1: number
  up: boolean
}
export interface Word {
  text: string
  x0: number
  x1: number
  /** Baseline */
  y: number
  size: number
  bold: boolean
  italic: boolean
  /** Pieces it was drawn in */
  runs?: { text: string; x0: number; x1: number }[]
}
/** Where a bar stands in the original: the page, and the box as shares of its width and height */
export interface Place {
  page: number
  x0: number
  y0: number
  x1: number
  y1: number
}
/** Points of the page before it was made level, for a grid of points that covers the level one; x and y in turn, as shares of its size */
export interface Origin {
  cols: number
  rows: number
  at: Float32Array
}
export interface PageArt {
  /** Which page of the file it is, from 0 */
  page?: number
  origin?: Origin
  width: number
  height: number
  /** Horizontal and vertical lines */
  h: Segment[]
  v: Segment[]
  /** Slanted or thick lines: beams, hairpins */
  slants: Segment[]
  blobs: Blob[]
  /** Ties and slurs that are already known */
  curves?: Curve[]
  words: Word[]
  /** From a scan, where a beam may look like a line and bars may be read wrongly */
  raster?: boolean
  /** Distance of the staff lines, if already known */
  space?: number
  /** The parts of a scan that may be text, one byte per pixel */
  letters?: Uint8Array
  /** Where the letters are */
  marks?: { x0: number; y0: number; x1: number; y1: number }[]
}
/** The place of a box, in units of the page, on the original page */
export function placeOf(art: PageArt, page: number, b: { x0: number; y0: number; x1: number; y1: number }): Place {
  const share = (v: number) => Math.min(1, Math.max(0, v))
  const back = (x: number, y: number): [number, number] => {
    const o = art.origin
    if (!o) return [x, y]
    const [i, j] = [Math.min(o.cols - 2, Math.floor(x * (o.cols - 1))), Math.min(o.rows - 2, Math.floor(y * (o.rows - 1)))]
    const [fx, fy] = [x * (o.cols - 1) - i, y * (o.rows - 1) - j]
    const q = (k: number) => {
      const v = (c: number, r: number) => o.at[2 * ((j + r) * o.cols + i + c) + k]
      return (v(0, 0) * (1 - fx) + v(1, 0) * fx) * (1 - fy) + (v(0, 1) * (1 - fx) + v(1, 1) * fx) * fy
    }
    return [q(0), q(1)]
  }
  const at = [b.x0, b.x1].flatMap((x) => [b.y0, b.y1].map((y) => back(share(x / art.width), share(y / art.height))))
  const [xs, ys] = [at.map((p) => share(p[0])), at.map((p) => share(p[1]))]
  return { page, x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }
}
/** Brings a scan to the size of a printed page, whose staff lines are five points apart. */
export function printed(art: PageArt): PageArt {
  if (!art.space) return art
  const k = 5 / art.space
  const box = <T extends { x0: number; x1: number }>(b: T): T => {
    const o = { ...b } as Record<string, unknown>
    for (const n of ['x0', 'x1', 'y0', 'y1', 'y', 'w', 'base', 'em', 'size']) if (typeof o[n] === 'number') o[n] = (o[n] as number) * k
    return o as T
  }
  const words = art.words.map((w) => ({ ...box(w), runs: w.runs?.map(box) }))
  return { ...art, space: undefined, width: art.width * k, height: art.height * k, h: art.h.map(box), v: art.v.map(box), slants: art.slants.map(box), blobs: art.blobs.map(box), curves: art.curves?.map(box), marks: art.marks?.map(box), words }
}
