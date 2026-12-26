/**
 * Finds the signs of music in a picture with a small neural network of our own (public/models/signs.onnx). It was trained
 * on public-domain scores whose PDFs tell exactly what is drawn where; see tests/omr/train.
 */
import type { Runtime } from '../nets/runtime'

/** Distance of the staff lines, in pixels, that the network expects */
export const SPACE = 10
/** What the network can tell, in the order of its output */
export const SIGNS = 'black half whole x dot tenuto accent marcato fermata fermatad sharp flat natural dsharp dflat gclef fclef cclef perc common cut d0 d1 d2 d3 d4 d5 d6 d7 d8 d9 rest1 rest2 rest4 rest8 rest16 rest32 flag8u flag8d flag16u flag16d flag32u flag32d segno coda p m f s z ottava brace'.split(' ')
export const LAYERS = ['ledger', 'vertical', 'beam', 'curve', 'text'] as const
export type Layer = (typeof LAYERS)[number]

export interface Picture {
  w: number
  h: number
  /** 0 = paper, 1 = ink */
  d: Float32Array
}
export interface Sign {
  cls: string
  sure: number
  x0: number
  y0: number
  x1: number
  y1: number
  /** Height of the staff line or space that the sign refers to */
  base: number
}
export interface Found {
  signs: Sign[]
  /** For every pixel, whether it belongs to a line, beam, curve or letter */
  layers: Record<Layer, Uint8Array>
}

/** From here on a sign counts */
export const SURE = 0.35
/** Weaker answers are told as well, for places where there must be something */
const FAINT = 0.1
/** Reads a page in bands, which share a margin so that nothing is cut in two. */
export async function findSigns(r: Runtime, p: Picture, progress: (x: number) => void = () => {}): Promise<Found> {
  const net = await r.open('signs')
  const [BAND, EDGE] = [768, 96]
  const w = Math.ceil(p.w / 16) * 16
  const signs: Sign[] = []
  const layers = Object.fromEntries(LAYERS.map((l) => [l, new Uint8Array(p.w * p.h)])) as Found['layers']
  for (let top = 0; top < p.h; top += BAND - 2 * EDGE) {
    const h = Math.ceil(Math.min(BAND, p.h - top) / 16) * 16
    const x = new Float32Array(w * h)
    for (let y = 0; y < h && top + y < p.h; y++) x.set(p.d.subarray((top + y) * p.w, (top + y + 1) * p.w), y * w)
    const out = await net.run({ ink: r.tensor(x, [1, 1, h, w]) })
    const last = top + h >= p.h
    // each band answers for its middle
    const mine = (y: number) => (top === 0 || y >= EDGE) && (last || y < h - EDGE)
    const seg = out.layers.data as Float32Array
    LAYERS.forEach((l, k) => {
      for (let y = 0; y < h && top + y < p.h; y++) if (mine(y)) for (let i = 0; i < p.w; i++) if (seg[(k * h + y) * w + i] > 0.5) layers[l][(top + y) * p.w + i] = 1
    })
    const peaks = out.peaks.data as Float32Array
    const box = out.boxes.data as Float32Array
    const [H, W] = [h / 2, w / 2]
    for (let i = 0; i < peaks.length; i++) {
      if (peaks[i] < FAINT) continue
      const at = i % (H * W)
      const v = (k: number) => box[k * H * W + at]
      const [cx, cy] = [((at % W) + 0.5 + v(0)) * 2, (Math.floor(at / W) + 0.5 + v(1)) * 2]
      if (!mine(cy)) continue
      const [bw, bh] = [(Math.exp(v(2)) * SPACE) / 2, (Math.exp(v(3)) * SPACE) / 2]
      signs.push({ cls: SIGNS[Math.floor(i / (H * W))], sure: peaks[i], x0: cx - bw, x1: cx + bw, y0: top + cy - bh, y1: top + cy + bh, base: top + cy + v(4) * SPACE })
    }
    progress(Math.min(1, (top + h) / p.h))
    if (last) break
  }
  return { signs: distinct(signs), layers }
}
/** Of several answers for the same spot, the surest one counts. */
function distinct(list: Sign[]): Sign[] {
  const out: Sign[] = []
  for (const a of list.sort((p, q) => q.sure - p.sure)) {
    const size = (a.x1 - a.x0) * (a.y1 - a.y0)
    const same = out.some((b) => {
      const over = Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0))
      return over > 0.5 * Math.min(size, (b.x1 - b.x0) * (b.y1 - b.y0)) && over > 0.3 * Math.max(size, (b.x1 - b.x0) * (b.y1 - b.y0))
    })
    if (!same) out.push(a)
  }
  return out
}
