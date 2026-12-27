/// <reference lib="webworker" />
/** Reads pictures of pages without blocking the page. */
import { runtime } from '../nets/browser'
import type { Runtime } from '../nets/runtime'
import type { Pixels } from './raster'
import { readBitmap } from './scan'

let nets: Runtime | undefined
self.onmessage = async (e: MessageEvent<{ img: Pixels; base: string }>) => {
  try {
    nets ??= runtime(e.data.base)
    postMessage({ art: await readBitmap(e.data.img, nets, (progress) => postMessage({ progress })) })
  } catch (err) {
    postMessage({ error: err instanceof Error ? err.message : String(err) })
  }
}
