/** Sound from the microphone, from a tab or from a file, as mono samples. */
import type { Recording } from '../transcribe/client'

const WORKLET = `registerProcessor('grab', class extends AudioWorkletProcessor {
  process(inputs) {
    const i = inputs[0]
    const n = i[0] ? i[0].length : 128
    const m = new Float32Array(n)
    for (const c of i) for (let k = 0; k < n; k++) m[k] += c[k] / i.length
    this.port.postMessage({ t: currentTime, m }, [m.buffer])
    return true
  }
})`

/** Records a stream as mono samples with exact positions on the context's clock. */
export class Recorder {
  private chunks: { t: number; m: Float32Array }[] = []
  private node?: AudioWorkletNode
  private source?: MediaStreamAudioSourceNode
  /** Loudness of the last moments, 0..1 */
  level = 0
  /** Loudest sample so far */
  peak = 0

  private constructor(
    readonly ctx: AudioContext,
    readonly stream: MediaStream,
  ) {}
  static async open(stream: MediaStream, ctx = new AudioContext()): Promise<Recorder> {
    const r = new Recorder(ctx, stream)
    await ctx.resume()
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }))
    try {
      await ctx.audioWorklet.addModule(url)
    } finally {
      URL.revokeObjectURL(url)
    }
    r.source = ctx.createMediaStreamSource(stream)
    r.node = new AudioWorkletNode(ctx, 'grab', { numberOfInputs: 1, numberOfOutputs: 1 })
    r.node.port.onmessage = (e: MessageEvent<{ t: number; m: Float32Array }>) => {
      r.chunks.push(e.data)
      let p = 0
      for (const x of e.data.m) p = Math.max(p, Math.abs(x))
      r.level = Math.max(p, r.level * 0.97)
      r.peak = Math.max(p, r.peak)
    }
    // the node outputs silence; the connection keeps it running
    r.source.connect(r.node).connect(ctx.destination)
    return r
  }
  get now() {
    return this.ctx.currentTime
  }
  /** Ends the recording and returns the samples from context time `from` on. */
  stop(from = 0): Recording {
    this.close()
    const list = this.chunks.filter((c) => c.t >= from)
    const audio = new Float32Array(list.reduce((a, c) => a + c.m.length, 0))
    let p = 0
    for (const c of list) {
      audio.set(c.m, p)
      p += c.m.length
    }
    this.chunks = []
    return { audio, rate: this.ctx.sampleRate }
  }
  close() {
    this.source?.disconnect()
    this.node?.disconnect()
    this.stream.getTracks().forEach((t) => t.stop())
    if (this.ctx.state !== 'closed') void this.ctx.close()
  }
}
/** `exact`: the sound of this device's own speaker is wanted, which echo cancellation would remove. */
export async function microphone(exact = false): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser gives no access to the microphone. It needs a secure (https) address.')
  try {
    // speech processing would swallow sustained notes
    return await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } })
  } catch (e) {
    const n = e instanceof Error ? e.name : ''
    // some Android devices only open the microphone with their speech processing
    if (!exact && n === 'NotReadableError') {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true }).catch(() => undefined)
      if (s) return s
    }
    throw new Error(n === 'NotAllowedError' ? 'The microphone is blocked. Allow it in the address bar and try again.' : n === 'NotFoundError' ? 'No microphone was found.' : 'The microphone could not be opened.')
  }
}
/** Tab audio needs desktop Chrome, Edge or another Chromium browser. */
export const canCaptureTab = () => !!navigator.mediaDevices?.getDisplayMedia && 'suppressLocalAudioPlayback' in navigator.mediaDevices.getSupportedConstraints() && !/Android|Mobile/.test(navigator.userAgent)
export async function tabAudio(): Promise<MediaStream> {
  let s: MediaStream
  try {
    s = await navigator.mediaDevices.getDisplayMedia({
      video: { width: 320, height: 180, frameRate: 1 },
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      preferCurrentTab: true,
      selfBrowserSurface: 'include',
      surfaceSwitching: 'exclude',
    } as DisplayMediaStreamOptions)
  } catch (e) {
    throw new Error(e instanceof Error && e.name === 'NotAllowedError' ? 'Recording needs your permission to share this tab.' : 'This tab could not be recorded.')
  }
  if (!s.getAudioTracks().length) {
    s.getTracks().forEach((t) => t.stop())
    throw new Error('The tab was shared without sound. Try again and switch on “Also share tab audio”.')
  }
  return s
}
/** Longest recording accepted, in seconds */
export const LONGEST = 900
export async function decode(file: File, progress: (x: number) => void = () => {}): Promise<Recording> {
  if (/\.(mp4|m4v|mov|webm|mkv)$/i.test(file.name) || file.type.startsWith('video/')) {
    const { soundTrack } = await import('./media')
    const r = await soundTrack(file, LONGEST, progress).catch(() => undefined)
    if (r) return r
  }
  const ctx = new OfflineAudioContext(1, 1, 44100)
  let b: AudioBuffer
  try {
    b = await ctx.decodeAudioData(await file.arrayBuffer())
  } catch {
    throw new Error('This browser cannot decode the audio in this file. Try an MP3, M4A or WAV file.')
  }
  const audio = new Float32Array(b.length)
  for (let c = 0; c < b.numberOfChannels; c++) {
    const d = b.getChannelData(c)
    for (let i = 0; i < d.length; i++) audio[i] += d[i] / b.numberOfChannels
  }
  return { audio, rate: b.sampleRate }
}
