/** Reads PDFs and pictures outside the browser. */
import fs from 'node:fs'
import path from 'node:path'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import { createWorker } from 'tesseract.js'
import glyphs from '../../src/omr/glyphs.json'
import { ocrPage, type OcrPage } from '../../src/omr/ocr'
import type { Pixels } from '../../src/omr/raster'
import { readBitmap } from '../../src/omr/scan'
import { runtime } from '../nets/runtime'
import { analysePage, reconstruct } from '../../src/omr/reconstruct'
import { Matcher } from '../../src/omr/shape'
import { readVector } from '../../src/omr/vector'
import type { PageArt } from '../../src/omr/page'

const matcher = new Matcher(glyphs)
const finish = (arts: PageArt[]) => reconstruct(arts.flatMap((a, i) => analysePage(a, matcher, i) ?? []))

export async function readDrawing(file: string) {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(file)), fontExtraProperties: true, disableFontFace: true, verbosity: 0 }).promise
  const arts: PageArt[] = []
  for (let i = 1; i <= doc.numPages; i++) arts.push(await readVector(pdfjs as never, (await doc.getPage(i)) as never))
  return finish(arts)
}
export async function textReader() {
  const worker = await createWorker(['eng', 'deu'], 1, { langPath: path.join(import.meta.dirname, '../../public/ocr'), cacheMethod: 'none' })
  return {
    close: () => worker.terminate(),
    read: async (img: Uint8Array, mode: string) => {
      await worker.setParameters({ tessedit_pageseg_mode: mode as never })
      return (await worker.recognize(Buffer.from(img), {}, { text: false, blocks: true })).data as never as OcrPage
    },
  }
}
export async function readScan(pages: Pixels[], text?: Awaited<ReturnType<typeof textReader>>) {
  const arts: PageArt[] = []
  for (const p of pages) {
    const a = await readBitmap(p, runtime)
    if (a) arts.push(a)
  }
  if (text) for (const a of arts) a.words = await ocrPage(a, text.read)
  return finish(arts)
}
