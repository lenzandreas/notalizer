/** MP3 and WAV files of a score, made in a worker. */
import type { Score } from '../model/types'
import type { AudioJob } from './export.worker'
import { soundBank } from './player'

/** Renders the score in a worker and returns an MP3 or WAV file. */
export async function audioFile(s: Score, format: 'mp3' | 'wav', progress: (x: number) => void = () => {}): Promise<Uint8Array> {
  const bank = (await soundBank((x) => progress(x * 0.1))).slice(0)
  const w = new Worker(new URL('./export.worker.ts', import.meta.url), { type: 'module' })
  try {
    return await new Promise<Uint8Array>((ok, no) => {
      w.onmessage = (e: MessageEvent<{ progress?: number; result?: Uint8Array; error?: string }>) => {
        if (e.data.progress !== undefined) progress(0.1 + 0.9 * e.data.progress)
        if (e.data.result) ok(e.data.result)
        if (e.data.error) no(new Error(e.data.error))
      }
      w.onerror = (e) => no(new Error(e.message || 'The audio export failed.'))
      w.postMessage({ score: s, format, bank } satisfies AudioJob, [bank])
    })
  } finally {
    w.terminate()
  }
}
