/// <reference lib="webworker" />
import * as tf from '@tensorflow/tfjs-core'
import { loadGraphModel, type GraphModel } from '@tensorflow/tfjs-converter'
import { setWasmPaths } from '@tensorflow/tfjs-backend-wasm'
import '@tensorflow/tfjs-backend-webgl'
import * as ort from 'onnxruntime-web/wasm'
import ortScript from 'onnxruntime-web/ort-wasm-simd-threaded.mjs?url'
import ortWasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import type { RawNote } from '../model/quantize'
import type { Score } from '../model/types'
import { fluxes, resample } from './dsp'
import { HOP, RATE, runPitchModel, type Activations } from './pitchmodel'
import { findPulse, pitchCurve, separate, type Runtime } from './nets'
import { VOICE_RATE, syllables } from './syllables'
import net from './syllables.json'
import { transcribe, transcribeHum, type Clues, type HumOptions, type TranscribeOptions } from './transcribe'

/** Without `audio` the previous recording is analysed again with other options. */
export type Job = { audio?: Float32Array; rate: number; base: string } & ({ kind: 'song'; options: TranscribeOptions; voice: boolean } | { kind: 'hum'; options: HumOptions })

export type Result = Score | RawNote[]

let last: { act: Activations; flux: ReturnType<typeof fluxes>; clues: Clues; audio: Float32Array; rate: number; heard?: boolean; stems?: { bass: Float32Array; other: Float32Array } } | undefined
let model: Promise<GraphModel> | undefined
async function getModel(base: string) {
  setWasmPaths(base + 'models/')
  // its threads start from the text of a function, which bundling breaks
  tf.env().set('WASM_HAS_MULTITHREAD_SUPPORT', false)
  // the GPU is several times faster; fall back to WebAssembly without one or with a software renderer
  let gpu = false
  try {
    const gl = new OffscreenCanvas(1, 1).getContext('webgl2')
    const info = gl?.getExtension('WEBGL_debug_renderer_info')
    const name = gl && info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : ''
    gpu = !!gl && !/swiftshader|llvmpipe|software|basic render/i.test(name) && (await tf.setBackend('webgl'))
  } catch {
    gpu = false
  }
  if (!gpu && !(await tf.setBackend('wasm'))) throw new Error('This browser cannot run the audio analysis.')
  await tf.ready()
  return loadGraphModel(base + 'models/pitch/model.json')
}

/** The further networks run on the processor, on several threads where the page is allowed to share memory. */
function runtime(base: string): Runtime {
  // a file of its own, because its threads start from it
  ort.env.wasm.wasmPaths = { mjs: new URL(ortScript, self.location.href).href, wasm: new URL(ortWasm, self.location.href).href }
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(8, navigator.hardwareConcurrency || 1) : 1
  ort.env.logLevel = 'error'
  const open = new Map<string, Promise<ort.InferenceSession>>()
  return {
    open: (name) => {
      if (!open.has(name)) open.set(name, ort.InferenceSession.create(`${base}models/${name}.onnx`, { executionProviders: ['wasm'], enableMemPattern: false }))
      return open.get(name)!
    },
    tensor: (d, dims) => new ort.Tensor('float32', d, dims),
  }
}

type Post = (x: number, text: string) => void
let nets: Runtime | undefined
/** A further network is a help, not a need: without it the analysis goes on. */
async function attempt<T>(what: string, f: () => Promise<T>): Promise<T | undefined> {
  try {
    return await f()
  } catch (e) {
    console.warn(`${what} was left out`, e)
    return
  }
}
/** Takes the song apart and listens to the voice: its notes, pitch and syllables; no voice when hardly anybody sings. */
async function listenToVoice(r: Runtime, m: GraphModel, audio: Float32Array, rate: number, post: Post): Promise<{ voice: Clues['voice']; stems: { bass: Float32Array; other: Float32Array } }> {
  post(0, 'Separating the singing voice')
  await r.open('voice')
  const t0 = performance.now()
  const [voice, bass, other] = await separate(r, resample(audio, rate, 44100), ['voice', 'bass', 'other'], (x) => {
    const left = ((performance.now() - t0) / x - (performance.now() - t0)) / 60_000
    post(0.8 * x, `Separating the singing voice, ${left < 1 ? 'less than a minute' : `about ${Math.round(left) === 1 ? 'a minute' : `${Math.round(left)} minutes`}`} left`)
  })
  const stems = { bass: resample(bass, 44100, RATE), other: resample(other, 44100, RATE) }
  const low = resample(voice, 44100, VOICE_RATE)
  const curve = await pitchCurve(r, low)
  const power = (x: Float32Array) => 10 * Math.log10(x.reduce((s, v) => s + v * v, 0) / x.length + 1e-9)
  const sung = curve.sure.reduce((n, v, i) => n + (v > 0.5 && curve.level[i] > -45 ? 1 : 0), 0) / curve.sure.length
  if (sung < 0.2 || power(voice) < power(audio) - 16) return { voice: undefined, stems }
  const half = resample(voice, 44100, RATE)
  const act = await runPitchModel(m, half, (x) => post(0.8 + 0.2 * x, 'Listening to the voice'))
  return { voice: { curve, act, attack: syllables(low, curve, net), flux: fluxes(half, RATE, HOP).all }, stems }
}

self.onmessage = async (e: MessageEvent<Job>) => {
  const job = e.data
  const post: Post = (x, text) => self.postMessage({ progress: x, text })
  try {
    const r = (nets ??= runtime(job.base))
    if (job.kind === 'hum') {
      if (!job.audio) throw new Error('There is no recording to analyse.')
      post(0.1, 'Listening for notes')
      const audio = loud(resample(job.audio, job.rate, VOICE_RATE))
      const curve = await pitchCurve(r, audio)
      return self.postMessage({ result: transcribeHum(curve, syllables(audio, curve, net), job.options) satisfies Result })
    }
    if (job.audio) {
      last = undefined
      post(0.02, 'Preparing audio')
      const audio = loud(resample(job.audio, job.rate, RATE))
      post(0.03, 'Loading the pitch model')
      const m = await (model ??= getModel(job.base))
      // the separation takes far longer than everything else
      const part = job.voice ? 0.2 : 0.8
      const act = await runPitchModel(m, audio, (x) => post(0.05 + part * x, 'Listening for notes'))
      post(0.05 + part, 'Finding beats and chords')
      const flux = fluxes(audio, RATE, HOP)
      const pulse = await attempt('The beat network', () => findPulse(r, audio))
      last = { act, flux, clues: { pulse }, audio: job.audio, rate: job.rate }
    }
    if (!last) throw new Error('There is no recording to analyse.')
    if (job.voice && !last.heard) {
      const { audio, rate } = last
      const from = job.audio ? 0.3 : 0.02
      const heard = await attempt('The separation of the voice', async () => listenToVoice(r, await model!, audio, rate, (x, t) => post(from + (0.98 - from) * x, t)))
      last.clues.voice = heard?.voice
      last.stems = heard?.stems
      last.heard = true
    }
    const { act, flux, clues, stems } = last
    if (job.voice && stems) {
      const wanted = ([['bass', 'bass'], ['instrument', 'other']] as const).filter(([extra, stem]) => job.options.extras?.includes(extra) && !clues[stem])
      for (const [i, [extra, stem]] of wanted.entries())
        clues[stem] = await attempt(extra, async () => {
          const x = stems[stem]
          // a silent source has no notes
          const peak = x.reduce((a, v) => Math.max(a, Math.abs(v)), 0)
          if (peak < 0.01) return
          const loud = x.map((v) => (v * 0.5) / peak)
          return { act: await runPitchModel(await model!, loud, (q) => post((i + q) / wanted.length, `Listening to the ${extra}`)), flux: fluxes(loud, RATE, HOP).all }
        })
    }
    self.postMessage({ result: transcribe(act, flux, job.options, job.voice ? clues : { ...clues, voice: undefined, bass: undefined, other: undefined }) satisfies Result })
  } catch (err) {
    model = undefined
    self.postMessage({ error: err instanceof Error ? err.message : String(err) })
  }
}
/** Brings quiet recordings to a common level. */
function loud(audio: Float32Array): Float32Array {
  let peak = 0
  for (let i = 0; i < audio.length; i += 3) peak = Math.max(peak, Math.abs(audio[i]))
  if (peak < 0.003) throw new Error('The recording is silent.')
  return peak < 0.5 ? audio.map((v) => (v * 0.5) / peak) : audio
}
