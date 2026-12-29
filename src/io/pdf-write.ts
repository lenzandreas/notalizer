/** PDF export: the engraved pages with their fonts, and the score itself attached. */
import { jsPDF } from 'jspdf'
import { AFRelationship, PDFDict, PDFDocument, PDFName, PDFString } from 'pdf-lib'
import { svg2pdf } from 'svg2pdf.js'
import type { Score } from '../model/types'
import { engraveAsync } from '../render/client'
import { toMusicXml } from './musicxml-write'
import { once } from './once'

/** Name of the score attached to our PDFs, which makes them editable again. */
export const ATTACHMENT = 'notalizer-score.musicxml'
const STYLES = [
  ['Regular', 'normal', 400],
  ['Bold', 'bold', 700],
  ['Italic', 'italic', 400],
] as const
const loadFonts = once(() =>
  Promise.all(
    STYLES.map(async ([n]) => {
      const r = await fetch(`${import.meta.env.BASE_URL}fonts/NotalizerText-${n}.ttf`)
      if (!r.ok) throw new Error('The score font could not be loaded.')
      const b = new Uint8Array(await r.arrayBuffer())
      let s = ''
      for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192))
      return btoa(s)
    }),
  ),
)

/** Self-contained SVG with the text font inlined and a physical size. */
export async function embedFonts(svg: string, w: number, h: number): Promise<string> {
  const f = await loadFonts()
  const css = STYLES.map(([, style, weight], i) => `@font-face{font-family:"Notalizer Text";src:url(data:font/ttf;base64,${f[i]});font-weight:${weight};font-style:${style === 'italic' ? 'italic' : 'normal'}}`).join('') + 'svg,text{font-family:"Notalizer Text",Times,serif}'
  return svg.replace(/^<\?xml[^>]*>\s*/, '').replace(/<svg /, `<svg width="${w}mm" height="${h}mm" `).replace(/(<svg [^>]*>)/, `$1<style>${css}</style>`)
}

/** svg2pdf supports a subset of SVG; this rewrites what Verovio uses beyond it. */
function simplify(svg: string): SVGSVGElement {
  const el = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement as unknown as SVGSVGElement
  // text: one flat <text> per run of glyphs, positioned explicitly
  const host = document.createElement('div')
  host.style.cssText = 'position:fixed;left:-99999px;top:0;width:1000px'
  document.body.append(host)
  host.append(el)
  const NS = 'http://www.w3.org/2000/svg'
  // the stylesheet becomes attributes
  const black = (c: string) => (c === 'none' || /^rgba.*, 0\)$/.test(c) ? 'none' : c.startsWith('rgb') ? '#000' : c)
  for (const x of el.querySelectorAll<SVGElement>('path, rect, polygon, polyline, ellipse, circle, line, use')) {
    if (x.closest('defs')) continue
    const cs = getComputedStyle(x)
    if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) {
      x.remove()
      continue
    }
    x.setAttribute('fill', cs.fillOpacity === '0' ? 'none' : black(cs.fill))
    x.setAttribute('stroke', cs.strokeOpacity === '0' ? 'none' : black(cs.stroke))
    x.setAttribute('stroke-width', cs.strokeWidth)
  }
  el.querySelectorAll('text').forEach((t) => {
    const flat: SVGTextElement[] = []
    const walker = document.createTreeWalker(t, NodeFilter.SHOW_TEXT)
    // positions come from the browser's own layout
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const p = n.parentElement as unknown as SVGTSpanElement
      const cs = getComputedStyle(p)
      const size = parseFloat(cs.fontSize)
      const s = n.textContent ?? ''
      const shown = cs.whiteSpace === 'pre' ? s : s.replace(/[\n\t\r ]+/g, ' ')
      if (!s.trim() || size < 1) continue
      let pos: DOMPoint
      try {
        pos = p.getStartPositionOfChar(0)
      } catch {
        continue
      }
      const x = document.createElementNS(NS, 'text')
      x.setAttribute('x', String(pos.x))
      x.setAttribute('y', String(pos.y))
      x.setAttribute('font-family', 'NotalizerText')
      x.setAttribute('font-size', String(size))
      if (Number(cs.fontWeight) >= 600) x.setAttribute('font-weight', 'bold')
      if (cs.fontStyle === 'italic') x.setAttribute('font-style', 'italic')
      x.setAttribute('fill', '#000')
      x.textContent = shown.replaceAll('\u00a0', ' ').trimEnd()
      flat.push(x)
    }
    t.replaceWith(...flat)
  })
  host.remove()
  el.querySelectorAll('style').forEach((x) => x.remove())
  // reused shapes get clipped by svg2pdf, so every glyph is written out
  el.querySelectorAll('use').forEach((u) => {
    const ref = (u.getAttribute('href') ?? u.getAttribute('xlink:href') ?? '').slice(1)
    const src = ref && el.querySelector(`[id="${CSS.escape(ref)}"]`)
    if (!src) return u.remove()
    const c = src.cloneNode(true) as SVGElement
    c.removeAttribute('id')
    const at = `translate(${u.getAttribute('x') ?? 0},${u.getAttribute('y') ?? 0})`
    c.setAttribute('transform', [u.getAttribute('transform'), at, src.getAttribute('transform')].filter(Boolean).join(' '))
    c.setAttribute('fill', '#000')
    c.setAttribute('stroke', 'none')
    u.replaceWith(c)
  })
  el.querySelectorAll('defs').forEach((x) => x.remove())
  // the inner coordinate system as a plain transform
  const inner = el.querySelector('svg.definition-scale')
  if (inner) {
    const size = (x: Element) => (x.getAttribute('viewBox') ?? '0 0 1 1').split(/\s+/).map(Number)
    const g = document.createElementNS(NS, 'g')
    g.setAttribute('transform', `scale(${size(el)[2] / size(inner)[2]})`)
    g.append(...inner.childNodes)
    inner.replaceWith(g)
  }
  el.querySelectorAll<SVGElement>('[color]').forEach((x) => x.removeAttribute('color'))
  return el
}

export async function toPdf(s: Score, parts?: number[], progress: (x: number) => void = () => {}): Promise<Uint8Array> {
  const [e, f] = await Promise.all([engraveAsync(s, { parts, forExport: true }), loadFonts()])
  await document.fonts.load('20px "Notalizer Text"')
  const doc = new jsPDF({ unit: 'mm', format: [e.width, e.height], compress: true, putOnlyUsedFonts: true })
  STYLES.forEach(([n, style], i) => {
    doc.addFileToVFS(`${n}.ttf`, f[i])
    doc.addFont(`${n}.ttf`, 'NotalizerText', style)
  })
  for (let i = 0; i < e.pages.length; i++) {
    if (i) doc.addPage([e.width, e.height])
    await svg2pdf(simplify(e.pages[i]), doc, { x: 0, y: 0, width: e.width, height: e.height })
    progress((i + 1) / (e.pages.length + 1))
  }
  const pdf = await PDFDocument.load(doc.output('arraybuffer'))
  // jsPDF writes an unknown character collection, which some readers complain about
  for (const [, o] of pdf.context.enumerateIndirectObjects()) {
    const d = o instanceof PDFDict ? o.lookupMaybe(PDFName.of('CIDSystemInfo'), PDFDict) : undefined
    d?.set(PDFName.of('Ordering'), PDFString.of('Identity'))
  }
  pdf.setTitle(s.title || 'Untitled')
  if (s.composer) pdf.setAuthor(s.composer)
  pdf.setCreator('Notalizer')
  await pdf.attach(new TextEncoder().encode(toMusicXml(s)), ATTACHMENT, { mimeType: 'application/vnd.recordare.musicxml+xml', description: 'Editable score', afRelationship: AFRelationship.Source })
  return pdf.save()
}
