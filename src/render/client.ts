import type { Score } from '../model/types'
import type { EngraveOptions, Engraving } from './engrave'

let worker: Worker | undefined
let next = 1
const waiting = new Map<number, { ok: (x: never) => void; no: (e: Error) => void }>()
/** Gives up a worker that does not work any more; the next job starts another one. */
function drop(reason: string) {
  worker?.terminate()
  worker = undefined
  for (const w of waiting.values()) w.no(new Error(reason))
  waiting.clear()
}
function send<T>(msg: object): Promise<T> {
  if (!worker) {
    worker = new Worker(new URL('./engrave.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e: MessageEvent<{ id: number; result?: never; error?: string; broken?: boolean }>) => {
      if (e.data.broken) return drop(e.data.error!)
      const w = waiting.get(e.data.id)
      waiting.delete(e.data.id)
      if (e.data.error) w?.no(new Error(e.data.error))
      else w?.ok(e.data.result!)
    }
    worker.onerror = (e) => drop(e.message || 'The engraving engine failed to start.')
  }
  const id = next++
  return new Promise<T>((ok, no) => {
    waiting.set(id, { ok: ok as never, no })
    worker!.postMessage({ id, ...msg })
  })
}
export const engraveAsync = (score: Score, options: EngraveOptions = {}) => send<Engraving>({ score, options })
export const textToMei = (abc: string) => send<string>({ abc })
