/// <reference lib="webworker" />
/** The worker behind export.ts: plays the score into memory and packs it. */
import type { Score } from '../model/types'
import { mp3 } from './mp3'
import { renderAudio } from './offline'

export interface AudioJob {
  score: Score
  format: 'mp3' | 'wav'
  bank: ArrayBuffer
}
const RATE = 44100
self.onmessage = async (e: MessageEvent<AudioJob>) => {
  try {
    const { score, format, bank } = e.data
    const [L, R] = await renderAudio(score, bank, RATE, (x) => self.postMessage({ progress: x * (format === 'mp3' ? 0.5 : 0.95) }))
    const [l, r] = normalise(L, R)
    const result = format === 'wav' ? wav(l, r) : mp3(l, r, RATE, 192, (x) => self.postMessage({ progress: 0.5 + x / 2 }))
    self.postMessage({ result }, { transfer: [result.buffer as ArrayBuffer] })
  } catch (err) {
    self.postMessage({ error: err instanceof Error ? err.message : String(err) })
  }
}
export function normalise(L: Float32Array, R: Float32Array): [Int16Array, Int16Array] {
  let peak = 1e-6
  for (let i = 0; i < L.length; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]))
  const k = (0.89 / peak) * 32767
  return [Int16Array.from(L, (v) => v * k), Int16Array.from(R, (v) => v * k)]
}
function wav(l: Int16Array, r: Int16Array): Uint8Array {
  const n = l.length * 4
  const b = new DataView(new ArrayBuffer(44 + n))
  const str = (o: number, s: string) => [...s].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)))
  str(0, 'RIFF')
  b.setUint32(4, 36 + n, true)
  str(8, 'WAVEfmt ')
  b.setUint32(16, 16, true)
  b.setUint16(20, 1, true)
  b.setUint16(22, 2, true)
  b.setUint32(24, RATE, true)
  b.setUint32(28, RATE * 4, true)
  b.setUint16(32, 4, true)
  b.setUint16(34, 16, true)
  str(36, 'data')
  b.setUint32(40, n, true)
  for (let i = 0; i < l.length; i++) {
    b.setInt16(44 + i * 4, l[i], true)
    b.setInt16(46 + i * 4, r[i], true)
  }
  return new Uint8Array(b.buffer)
}
