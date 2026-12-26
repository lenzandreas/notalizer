/** Sound track of a video, read piece by piece: screen recordings are too large to load whole on a phone. */
import { AudioBufferSink, BlobSource, Input, MATROSKA, MP4, QTFF, WEBM } from 'mediabunny'
import type { Recording } from '../transcribe/client'

/** Nothing when the file has no readable sound track; the caller then tries the browser's own decoder. */
export async function soundTrack(file: File, limit: number, progress: (x: number) => void): Promise<Recording | undefined> {
  const input = new Input({ source: new BlobSource(file), formats: [MP4, QTFF, MATROSKA, WEBM] })
  try {
    const track = await input.getPrimaryAudioTrack()
    if (!track || !(await track.canDecode())) return
    const end = await track.computeDuration()
    if (end > limit) return { audio: new Float32Array(Math.ceil(end)), rate: 1 }
    let out = new Float32Array(0)
    let rate = 0
    for await (const { buffer, timestamp } of new AudioBufferSink(track).buffers()) {
      if (!rate) {
        rate = buffer.sampleRate
        out = new Float32Array(Math.ceil((end + 0.5) * rate))
      }
      const at = Math.round(timestamp * rate)
      for (let c = 0; c < buffer.numberOfChannels; c++) {
        const d = buffer.getChannelData(c)
        for (let i = Math.max(0, -at); i < d.length && at + i < out.length; i++) out[at + i] += d[i] / buffer.numberOfChannels
      }
      progress(Math.min(1, timestamp / end))
    }
    return rate ? { audio: out, rate } : undefined
  } finally {
    input.dispose()
  }
}
