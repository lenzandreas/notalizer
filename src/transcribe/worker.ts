/// <reference lib="webworker" />
import * as tf from '@tensorflow/tfjs-core'
import { loadGraphModel, type GraphModel } from '@tensorflow/tfjs-converter'
import { setWasmPaths } from '@tensorflow/tfjs-backend-wasm'
import '@tensorflow/tfjs-backend-webgl'
import type { RawNote } from '../model/quantize'
import type { Score } from '../model/types'
import { fluxes, resample } from './dsp'
import { HOP, RATE, runPitchModel, type Activations } from './pitchmodel'
import { transcribe, transcribeHum, type HumOptions, type TranscribeOptions } from './transcribe'

/** Without `audio` the previous recording is analysed again with other options. */
export type Job = { audio?: Float32Array; rate: number; base: string } & ({ kind: 'song'; options: TranscribeOptions } | { kind: 'hum'; options: HumOptions })

export type Result = Score | RawNote[]

let last: { act: Activations; flux: ReturnType<typeof fluxes> } | undefined
let model: Promise<GraphModel> | undefined
async function getModel(base: string) {
  setWasmPaths(base + 'models/')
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

self.onmessage = async (e: MessageEvent<Job>) => {
  const job = e.data
  const post = (x: number, text: string) => self.postMessage({ progress: x, text })
  try {
    if (job.audio) {
      last = undefined
      post(0.02, 'Preparing audio')
      const audio = resample(job.audio, job.rate, RATE)
      let peak = 0
      for (let i = 0; i < audio.length; i += 3) peak = Math.max(peak, Math.abs(audio[i]))
      if (peak < 0.003) throw new Error('The recording is silent.')
      if (peak < 0.5) for (let i = 0; i < audio.length; i++) audio[i] *= 0.5 / peak
      post(0.05, 'Loading the pitch model')
      const m = await (model ??= getModel(job.base))
      post(0.1, 'Listening for notes')
      const act = await runPitchModel(m, audio, (x) => post(0.1 + 0.8 * x, 'Listening for notes'))
      post(0.92, 'Finding beats and chords')
      const flux = fluxes(audio, RATE, HOP)
      last = { act, flux }
    }
    if (!last) throw new Error('There is no recording to analyse.')
    const { act, flux } = last
    const result: Result = job.kind === 'song' ? transcribe(act, flux, job.options) : transcribeHum(act, flux, job.options)
    self.postMessage({ result })
  } catch (err) {
    model = undefined
    self.postMessage({ error: err instanceof Error ? err.message : String(err) })
  }
}
