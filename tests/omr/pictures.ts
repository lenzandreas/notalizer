import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import type { Pixels } from '../../src/omr/raster'

/** Pages as grey pictures, optionally turned, blurred and noisy like a scan */
export function pictures(file: string, dpi: number, tilt: number): Pixels[] {
  const base = `${file}.${dpi}.${tilt}`
  execFileSync('pdftoppm', ['-gray', '-r', String(dpi), file, base])
  const mine = fs.readdirSync(path.dirname(file)).filter((f) => f.startsWith(path.basename(base) + '-') && f.endsWith('.pgm')).sort()
  return mine.map((f) => {
    const raw = fs.readFileSync(path.join(path.dirname(file), f))
    fs.unlinkSync(path.join(path.dirname(file), f))
    const [, w, h] = /^P5\s+(\d+)\s+(\d+)\s+255\s/.exec(raw.subarray(0, 40).toString('latin1'))!.map(Number)
    const px = raw.subarray(raw.length - w * h)
    if (!tilt) return enlarge({ width: w, height: h, data: px })
    const out = new Uint8Array(w * h)
    let seed = 7
    const a = (tilt * Math.PI) / 180
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const sx = Math.cos(a) * (x - w / 2) + Math.sin(a) * (y - h / 2) + w / 2
        const sy = -Math.sin(a) * (x - w / 2) + Math.cos(a) * (y - h / 2) + h / 2 + 3 * Math.sin((x / w) * 5)
        const x0 = Math.floor(sx)
        const y0 = Math.floor(sy)
        const g = (i: number, j: number) => (i < 0 || j < 0 || i >= w || j >= h ? 255 : px[j * w + i])
        const v = (g(x0, y0) * (1 - sx + x0) + g(x0 + 1, y0) * (sx - x0)) * (1 - sy + y0) + (g(x0, y0 + 1) * (1 - sx + x0) + g(x0 + 1, y0 + 1) * (sx - x0)) * (sy - y0)
        seed = (seed * 1103515245 + 12345) & 0x7fffffff
        // paper is never white, and one side is darker
        out[y * w + x] = Math.max(0, Math.min(255, 30 + v * (0.62 + (0.22 * x) / w) + ((seed >> 8) % 41) - 20))
      }
    return enlarge({ width: w, height: h, data: out })
  })
}
/** Small pictures are enlarged as in the app. */
function enlarge({ width, height, data }: Pixels): Pixels {
  const k = 2400 / width
  if (k < 1.05) return { width, height, data }
  const [w, h] = [Math.round(width * k), Math.round(height * k)]
  const out = new Uint8Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [sx, sy] = [Math.max(0, (x + 0.5) / k - 0.5), Math.max(0, (y + 0.5) / k - 0.5)]
      const [x0, y0] = [Math.floor(sx), Math.floor(sy)]
      const [x1, y1] = [Math.min(width - 1, x0 + 1), Math.min(height - 1, y0 + 1)]
      const [fx, fy] = [sx - x0, sy - y0]
      out[y * w + x] = (data[y0 * width + x0] * (1 - fx) + data[y0 * width + x1] * fx) * (1 - fy) + (data[y1 * width + x0] * (1 - fx) + data[y1 * width + x1] * fx) * fy
    }
  return { width: w, height: h, data: out }
}
