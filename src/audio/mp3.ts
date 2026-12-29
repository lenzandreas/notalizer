/** Packs samples as MP3. */
import { Mp3Encoder } from '@breezystack/lamejs'

/** MP3 of one or two channels */
export function mp3(l: Int16Array, r: Int16Array | undefined, rate: number, kbps: number, progress: (x: number) => void = () => {}): Uint8Array<ArrayBuffer> {
  const enc = new Mp3Encoder(r ? 2 : 1, rate, kbps)
  const out: Uint8Array[] = []
  for (let i = 0; i < l.length; i += 1152) {
    out.push(new Uint8Array(enc.encodeBuffer(l.subarray(i, i + 1152), r?.subarray(i, i + 1152))))
    if (i % (1152 * 200) === 0) progress(i / l.length)
  }
  out.push(new Uint8Array(enc.flush()))
  const res = new Uint8Array(out.reduce((a, x) => a + x.length, 0))
  let p = 0
  for (const x of out) {
    res.set(x, p)
    p += x.length
  }
  return res
}
