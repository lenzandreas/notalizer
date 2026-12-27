/// <reference lib="webworker" />
import { engrave, toolkit, type EngraveOptions } from './engrave'
import type { Score } from '../model/types'

export type RenderJob = { id: number; score: Score; options: EngraveOptions } | { id: number; abc: string }
self.onmessage = async (e: MessageEvent<RenderJob>) => {
  const j = e.data
  try {
    if ('abc' in j) {
      // Verovio reads ABC, Humdrum and Plaine & Easie; we take its MEI
      const t = await toolkit()
      if (!t.loadData(j.abc)) throw new Error('This text could not be read as music.')
      self.postMessage({ id: j.id, result: t.getMEI() })
    } else self.postMessage({ id: j.id, result: await engrave(j.score, j.options) })
  } catch (err) {
    // after a crash Verovio cannot go on
    self.postMessage({ id: j.id, error: err instanceof Error ? err.message : String(err), broken: err instanceof WebAssembly.RuntimeError })
  }
}
