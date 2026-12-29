/** Sends recordings to the worker that turns them into notes. */
import type { RawNote } from '../model/quantize'
import type { Score } from '../model/types'
import type { HumOptions, TranscribeOptions } from './transcribe'
import type { Job } from './transcribe.worker'

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never
export interface Recording {
  audio: Float32Array
  rate: number
}
/** Runs the audio analysis in a worker and remembers the last recording, so that changed options are quick. */
export class Listener {
  private worker?: Worker
  private no?: (e: Error) => void
  /** For a new worker, when the old one broke */
  private last?: Recording

  private run(job: DistributiveOmit<Job, 'base'>, progress: (x: number, text: string) => void) {
    if (job.audio) this.last = { audio: job.audio, rate: job.rate }
    else if (!this.worker) job = { ...job, ...this.last }
    this.worker ??= new Worker(new URL('./transcribe.worker.ts', import.meta.url), { type: 'module' })
    const w = this.worker
    return new Promise((ok, no) => {
      this.no = no
      w.onmessage = (e: MessageEvent<{ progress?: number; text?: string; result?: unknown; error?: string }>) => {
        if (e.data.progress !== undefined) progress(e.data.progress, e.data.text ?? '')
        else if (e.data.error) no(new Error(e.data.error))
        else ok(e.data.result)
      }
      w.onerror = (e) => {
        w.terminate()
        if (this.worker === w) this.worker = undefined
        no(new Error(e.message || 'The audio analysis could not be started.'))
      }
      w.postMessage({ ...job, base: new URL(import.meta.env.BASE_URL, location.href).href })
    })
  }
  /** `voice`: separate the singing voice first, which is slow but far more accurate for songs with singing */
  song(rec: Recording | undefined, options: TranscribeOptions, voice: boolean, progress: (x: number, text: string) => void) {
    return this.run({ kind: 'song', voice, audio: rec?.audio, rate: rec?.rate ?? 0, options }, progress) as Promise<Score>
  }
  hum(rec: Recording, options: HumOptions, progress: (x: number, text: string) => void) {
    return this.run({ kind: 'hum', audio: rec.audio, rate: rec.rate, options }, progress) as Promise<RawNote[]>
  }
  close() {
    this.worker?.terminate()
    this.worker = undefined
    this.no?.(new Error('Cancelled'))
  }
}
