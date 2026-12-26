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
export interface PageArt {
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
  /** From a scan, so tolerances must be wider */
  raster?: boolean
  /** The parts of a scan that may be text, one byte per pixel */
  letters?: Uint8Array
  /** Where the letters are */
  marks?: { x0: number; y0: number; x1: number; y1: number }[]
}
