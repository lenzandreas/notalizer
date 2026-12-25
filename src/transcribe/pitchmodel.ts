/** Runs Spotify's Basic Pitch network (Apache-2.0): audio → note, onset and contour activations. */
import * as tf from '@tensorflow/tfjs-core'
import type { GraphModel } from '@tensorflow/tfjs-converter'

export const RATE = 22050
export const HOP = 256
const WINDOW = 43844
const OVERLAP = 30
const STEP = WINDOW - OVERLAP * HOP

export interface Activations {
  /** Number of time frames */
  T: number
  /** Seconds per frame */
  dt: number
  /** T × 88 from MIDI 21 */
  notes: Float32Array
  onsets: Float32Array
  /** T × 264, three bins per semitone from MIDI 21 − 1/3 */
  contours: Float32Array
}

export async function runPitchModel(model: GraphModel, audio: Float32Array, progress: (x: number) => void = () => {}): Promise<Activations> {
  const T = Math.floor(audio.length / HOP)
  const out: Activations = { T, dt: HOP / RATE, notes: new Float32Array(T * 88), onsets: new Float32Array(T * 88), contours: new Float32Array(T * 264) }
  const lead = (OVERLAP / 2) * HOP
  const windows = Math.max(1, Math.ceil((audio.length + lead) / STEP))
  const buf = new Float32Array(WINDOW)
  let t = 0
  for (let w = 0; w < windows && t < T; w++) {
    buf.fill(0)
    const a = w * STEP - lead
    for (let i = 0; i < WINDOW; i++) {
      const k = a + i
      if (k >= 0 && k < audio.length) buf[i] = audio[k]
    }
    const res = tf.tidy(() => model.execute(tf.tensor3d(buf, [1, WINDOW, 1]), ['Identity_1', 'Identity_2', 'Identity']) as tf.Tensor[])
    const [n, o, c] = await Promise.all(res.map((x) => x.data() as Promise<Float32Array>))
    res.forEach((x) => x.dispose())
    // A window advances by 141.3 frames, not a whole number: place every row by its own time
    const s = OVERLAP / 2
    for (let f = w ? s - 1 : s; f < 172 - s; f++) {
      const row = Math.round(a / HOP + f)
      if (row < 0 || row >= T) continue
      out.notes.set(n.subarray(f * 88, (f + 1) * 88), row * 88)
      out.onsets.set(o.subarray(f * 88, (f + 1) * 88), row * 88)
      out.contours.set(c.subarray(f * 264, (f + 1) * 264), row * 264)
      t = row + 1
    }
    progress(Math.min(1, t / T))
  }
  return out
}
