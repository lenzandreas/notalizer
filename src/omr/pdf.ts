/** Opens PDF scores: our own without loss, others by reading their drawing. */
import * as pdfjs from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { Opened } from '../io/files'
import { fromMusicXml } from '../io/musicxml-read'
import { barNumber } from '../model/score'
import glyphs from './glyphs.json'
import type { PageArt } from './page'
import { analysePage, reconstruct, type Recognised } from './reconstruct'
import { Matcher } from './shape'
import { isMusicPdf, readVector } from './vector'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl
const matcher = new Matcher(glyphs)
type Progress = (x: number, text: string) => void

export async function readPdf(data: Uint8Array, progress: Progress): Promise<Opened> {
  const task = pdfjs.getDocument({ data, fontExtraProperties: true, disableFontFace: true, verbosity: 0 })
  let doc: pdfjs.PDFDocumentProxy
  try {
    doc = await task.promise
  } catch (e) {
    throw new Error(e instanceof Error && e.name === 'PasswordException' ? 'This PDF is protected with a password.' : 'This PDF is damaged and cannot be read.')
  }
  try {
    const own = await attachment(doc)
    if (own) return { score: fromMusicXml(own) }
    const arts: PageArt[] = []
    let scanned = 0
    for (let i = 1; i <= doc.numPages; i++) {
      progress((i - 1) / doc.numPages, `Reading page ${i} of ${doc.numPages}`)
      const page = await doc.getPage(i)
      const art = await readVector(pdfjs, page)
      if (isMusicPdf(art)) arts.push(art)
      else {
        const { readBitmap } = await import('./raster')
        const canvas = document.createElement('canvas')
        const scale = 2400 / page.getViewport({ scale: 1 }).width
        const viewport = page.getViewport({ scale })
        canvas.width = Math.round(viewport.width)
        canvas.height = Math.round(viewport.height)
        await page.render({ canvas, viewport, background: '#fff' }).promise
        const r = readBitmap(canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height), matcher)
        if (r) {
          r.words = art.words.map((w) => ({ ...w, x0: w.x0 * scale, x1: w.x1 * scale, y: w.y * scale, size: w.size * scale }))
          arts.push(r)
          scanned++
        }
      }
      page.cleanup()
    }
    return await finish(arts, scanned > 0, progress)
  } finally {
    void task.destroy()
  }
}
export async function readImage(f: File, progress: Progress): Promise<Opened> {
  progress(0.1, 'Reading the picture')
  let img: ImageBitmap
  try {
    img = await createImageBitmap(f)
  } catch {
    throw new Error('This picture could not be opened.')
  }
  const { readBitmap } = await import('./raster')
  const k = Math.min(3, Math.max(0.5, 2400 / img.width))
  const c = document.createElement('canvas')
  c.width = Math.round(img.width * k)
  c.height = Math.round(img.height * k)
  const g = c.getContext('2d')!
  g.fillStyle = '#fff'
  g.fillRect(0, 0, c.width, c.height)
  g.imageSmoothingQuality = 'high'
  g.drawImage(img, 0, 0, c.width, c.height)
  const r = readBitmap(g.getImageData(0, 0, c.width, c.height), matcher)
  return finish(r ? [r] : [], true, progress)
}
async function finish(arts: PageArt[], scanned: boolean, progress: Progress): Promise<Opened> {
  const silent = arts.filter((a) => a.letters && !a.words.length)
  let noText = ''
  if (silent.length) {
    progress(0.5, 'Reading the text')
    try {
      const { readText } = await import('./ocr')
      await readText(silent, matcher, (x) => progress(0.5 + x / 2, 'Reading the text'))
    } catch (e) {
      console.warn('Reading the text of the scan failed', e)
      noText = ' The text could not be read, so chord names and lyrics are missing.'
    }
  }
  const { score, doubtful } = recognise(arts)
  const where = doubtful.length ? ` Check bar${doubtful.length > 1 ? 's' : ''} ${doubtful.slice(0, 6).map((m) => barNumber(score, m)).join(', ')}${doubtful.length > 6 ? ' and others' : ''}, where the note values do not add up.` : ''
  return { score, note: (scanned ? 'Read from a scan. Expect mistakes and compare it with the original.' : 'Read from the PDF. Please compare it with the original.') + noText + where }
}
export function recognise(arts: PageArt[]): Recognised {
  const pages = arts.map((a, i) => analysePage(a, matcher, i)).filter((p) => !!p)
  if (!pages.length) throw new Error('No staves were found in this file.')
  return reconstruct(pages)
}
async function attachment(doc: pdfjs.PDFDocumentProxy): Promise<string | undefined> {
  const list = (await doc.getAttachments().catch(() => null)) as Record<string, { filename: string; content?: Uint8Array }> | Map<string, { filename: string; content?: Uint8Array }> | null
  if (!list) return
  for (const f of list instanceof Map ? list.values() : Object.values(list)) if (/\.musicxml$/i.test(f.filename) && f.content) return new TextDecoder().decode(f.content)
}
