/// <reference lib="webworker" />
/** The worker behind pack.ts. */
import type { Recording } from '../transcribe/client'
import { resample } from '../transcribe/dsp'
import { mp3 } from './mp3'
import { markOf } from './mark'

self.onmessage = (e: MessageEvent<Recording>) => {
  try {
    let { audio, rate } = e.data
    // MP3 knows only some rates
    if (![32000, 44100, 48000].includes(rate)) [audio, rate] = [resample(audio, rate, 44100), 44100]
    const peak = audio.reduce((a, v) => Math.max(a, Math.abs(v)), 1e-6)
    const data = mp3(Int16Array.from(audio, (v) => (v / Math.max(1, peak)) * 32767), undefined, rate, 96).buffer
    self.postMessage({ data, mark: markOf({ audio, rate }) }, [data])
  } catch (err) {
    self.postMessage({ error: err instanceof Error ? err.message : String(err) })
  }
}
