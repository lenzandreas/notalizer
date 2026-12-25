import { barreOf } from '../model/chords'
import type { Voicing } from '../model/types'

/**
 * Draws a chord box as SVG markup. (x, y) is the top-left corner of the grid, `s` the string spacing.
 * Only presentation attributes are used so that the PDF exporter understands it.
 */
export function fretDiagram(v: Voicing, x: number, y: number, s: number, color = 'currentColor'): string {
  const n = v.frets.length
  const pressed = v.frets.filter((f) => f > 0)
  const hi = Math.max(0, ...pressed)
  const lo = pressed.length ? Math.min(...pressed) : 1
  const base = hi <= 4 ? 1 : lo
  const rows = Math.max(4, hi - base + 1)
  const fh = s * 1.15
  const w = s * (n - 1)
  const h = fh * rows
  const lw = s * 0.09
  const r = (k: number) => k.toFixed(1)
  const line = (x1: number, y1: number, x2: number, y2: number, sw: number) => `<path d="M${r(x1)} ${r(y1)} L${r(x2)} ${r(y2)}" stroke="${color}" stroke-width="${r(sw)}" fill="none"/>`
  const out: string[] = []
  for (let i = 0; i < n; i++) out.push(line(x + i * s, y, x + i * s, y + h, lw))
  for (let i = 0; i <= rows; i++) out.push(line(x - lw / 2, y + i * fh, x + w + lw / 2, y + i * fh, i === 0 && base === 1 ? lw * 3.4 : lw))
  const barre = barreOf(v)
  if (barre) {
    const [f, a, b] = barre
    const cy = y + (f - base + 0.5) * fh
    const rr = s * 0.34
    out.push(`<path d="M${r(x + a * s)} ${r(cy)} L${r(x + b * s)} ${r(cy)}" stroke="${color}" stroke-width="${r(rr * 2)}" stroke-linecap="round" fill="none"/>`)
  }
  v.frets.forEach((f, i) => {
    const cx = x + i * s
    const ty = y - s * 0.62
    const q = s * 0.26
    if (f < 0) out.push(line(cx - q, ty - q, cx + q, ty + q, lw * 1.2), line(cx + q, ty - q, cx - q, ty + q, lw * 1.2))
    else if (f === 0) out.push(`<circle cx="${r(cx)}" cy="${r(ty)}" r="${r(q * 1.05)}" fill="none" stroke="${color}" stroke-width="${r(lw * 1.2)}"/>`)
    else if (!barre || f !== barre[0]) out.push(`<circle cx="${r(cx)}" cy="${r(y + (f - base + 0.5) * fh)}" r="${r(s * 0.36)}" fill="${color}" stroke="none"/>`)
  })
  if (base > 1) out.push(`<text x="${r(x + w + s * 0.55)}" y="${r(y + fh * 0.75)}" font-family="Notalizer Text" font-size="${r(s * 1.35)}px" fill="${color}">${base}fr</text>`)
  return out.join('')
}
export const diagramSize = (strings: number, s: number) => ({ w: s * (strings - 1), h: s * 1.15 * 4, top: s * 1.1 })
