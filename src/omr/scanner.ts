/** Hands pictures of pages to the worker that reads them. */
import type { PageArt } from './page'

export class Scanner {
  private worker?: Worker
  read(img: ImageData, progress: (x: number) => void): Promise<PageArt | undefined> {
    const w = (this.worker ??= new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }))
    return new Promise((ok, no) => {
      w.onmessage = (e: MessageEvent<{ progress?: number; art?: PageArt; error?: string }>) => {
        if (e.data.progress !== undefined) progress(e.data.progress)
        else if (e.data.error) no(new Error(e.data.error))
        else ok(e.data.art)
      }
      w.onerror = (e) => no(new Error(e.message || 'The scan reader could not be started.'))
      w.postMessage({ img: { width: img.width, height: img.height, data: img.data }, base: new URL(import.meta.env.BASE_URL, location.href).href }, [img.data.buffer])
    })
  }
  close() {
    this.worker?.terminate()
    this.worker = undefined
  }
}
