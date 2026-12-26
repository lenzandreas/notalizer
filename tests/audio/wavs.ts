/** Runs the pitch network on real recordings and keeps the results for evaluation. Usage: tsx wavs.ts <cache> <suffix> file.wav… */
import fs from 'node:fs'
import { basename, resolve } from 'node:path'
import * as tf from '@tensorflow/tfjs-core'
import { setWasmPaths } from '@tensorflow/tfjs-backend-wasm'
import { loadGraphModel } from '@tensorflow/tfjs-converter'
import { resample } from '../../src/transcribe/dsp'
import { RATE, runPitchModel } from '../../src/transcribe/pitchmodel'

export function readWav(path: string): { x: Float32Array; rate: number } {
  const b = fs.readFileSync(path)
  let [ch, rate, bits] = [1, 0, 16]
  for (let o = 12; ; ) {
    const id = b.toString('latin1', o, o + 4)
    const n = b.readUInt32LE(o + 4)
    if (id === 'fmt ') [ch, rate, bits] = [b.readUInt16LE(o + 10), b.readUInt32LE(o + 12), b.readUInt16LE(o + 22)]
    if (id === 'data') {
      const w = bits / 8
      const x = new Float32Array(Math.floor(n / w / ch))
      for (let i = 0; i < x.length; i++)
        for (let c = 0; c < ch; c++) {
          const q = o + 8 + (i * ch + c) * w
          x[i] += (bits === 16 ? b.readInt16LE(q) / 32768 : bits === 24 ? b.readIntLE(q, 3) / 8388608 : b.readFloatLE(q)) / ch
        }
      return { x, rate }
    }
    o += 8 + n + (n & 1)
  }
}
const [cache, suffix, ...files] = process.argv.slice(2)
setWasmPaths(resolve('node_modules/@tensorflow/tfjs-backend-wasm/dist') + '/')
await tf.setBackend('wasm')
const json = JSON.parse(fs.readFileSync('public/models/pitch/model.json', 'utf8'))
const bin = fs.readFileSync('public/models/pitch/group1-shard1of1.bin')
const model = await loadGraphModel({ load: async () => ({ modelTopology: json.modelTopology, weightSpecs: json.weightsManifest[0].weights, weightData: bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength), format: json.format }) } as never)
for (const f of files) {
  const { x, rate } = readWav(f)
  const a = resample(x, rate, RATE)
  const peak = a.reduce((m, v) => Math.max(m, Math.abs(v)), 0)
  if (peak < 0.5) for (let i = 0; i < a.length; i++) a[i] *= 0.5 / (peak || 1)
  const r = await runPitchModel(model, a)
  for (const [k, v] of Object.entries({ audio: a, notes: r.notes, onsets: r.onsets, contours: r.contours })) fs.writeFileSync(`${cache}/${basename(f, '.wav')}${suffix === '-' ? '' : suffix}.${k}`, Buffer.from(v.buffer, v.byteOffset, v.byteLength))
}
