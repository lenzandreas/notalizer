/// <reference lib="webworker" />
/** The worker with Verovio in it. */
import { draw, engrave, redraw, toolkit, type EngraveOptions } from './engrave'
import type { Score } from '../model/types'

export type RenderJob =
  | { id: number; score: Score; options: EngraveOptions }
  /** For the screen: the whole score, or only its changed lines if that is possible */
  | { id: number; score: Score; options: EngraveOptions; screen: 'all' | 'changes' }
  | { id: number; abc: string }

// the engine starts while the app is still getting ready; if it cannot, the first job says why
toolkit().catch(() => {})

async function done(j: RenderJob) {
  if ('abc' in j) {
    // Verovio reads ABC, Humdrum and Plaine & Easie; we take its MEI
    const t = await toolkit()
    if (!t.loadData(j.abc)) throw new Error('This text could not be read as music.')
    return t.getMEI()
  }
  if (!('screen' in j)) return engrave(j.score, j.options)
  return (j.screen === 'changes' && (await redraw(j.score, j.options))) || draw(j.score, j.options)
}
self.onmessage = async (e: MessageEvent<RenderJob>) => {
  const { id } = e.data
  try {
    self.postMessage({ id, result: await done(e.data) })
  } catch (err) {
    // after a crash Verovio cannot go on
    self.postMessage({ id, error: err instanceof Error ? err.message : String(err), broken: err instanceof WebAssembly.RuntimeError })
  }
}
