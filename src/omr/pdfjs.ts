/** The PDF library with its worker, and the pages of a PDF as pictures. */
import * as pdfjs from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl
export { pdfjs }

export interface Pictures {
  sizes: { width: number; height: number }[]
  /** Draws a page this many pixels wide */
  draw(page: number, width: number, signal: AbortSignal): Promise<HTMLCanvasElement>
  close(): void
}
export async function picturesOf(data: ArrayBuffer): Promise<Pictures> {
  // the library takes over what it is given
  const task = pdfjs.getDocument({ data: new Uint8Array(data.slice(0)), verbosity: 0 })
  const doc = await task.promise
  const pages = await Promise.all(Array.from({ length: doc.numPages }, (_, i) => doc.getPage(i + 1)))
  return {
    sizes: pages.map((p) => p.getViewport({ scale: 1 })).map(({ width, height }) => ({ width, height })),
    async draw(i, width, signal) {
      const viewport = pages[i].getViewport({ scale: width / pages[i].getViewport({ scale: 1 }).width })
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(viewport.width)
      canvas.height = Math.round(viewport.height)
      const job = pages[i].render({ canvas, viewport, background: '#fff' })
      signal.addEventListener('abort', () => job.cancel(), { once: true })
      await job.promise
      return canvas
    },
    close: () => void task.destroy(),
  }
}
