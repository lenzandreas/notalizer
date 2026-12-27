/** Small copies of recordings, for storing them with their score. */
import type { Recording } from '../transcribe/client'
import { settled, type Mark } from './mark'

export function pack(r: Recording): Promise<{ data: ArrayBuffer; mark: Mark }> {
  const w = new Worker(new URL('./pack.worker.ts', import.meta.url), { type: 'module' })
  return new Promise<{ data: ArrayBuffer; mark: Mark }>((ok, no) => {
    w.onmessage = (e: MessageEvent<{ data?: ArrayBuffer; mark?: Mark; error?: string }>) => (e.data.data && e.data.mark ? ok({ data: e.data.data, mark: e.data.mark }) : no(new Error(e.data.error)))
    w.onerror = (e) => no(new Error(e.message || 'The recording could not be stored.'))
    w.postMessage(r)
  }).finally(() => w.terminate())
}
export async function unpack(data: ArrayBuffer, mark: Mark): Promise<Recording> {
  const b = await new OfflineAudioContext(1, 1, mark.rate).decodeAudioData(data.slice(0))
  return { audio: settled(b.getChannelData(0), mark), rate: mark.rate }
}
