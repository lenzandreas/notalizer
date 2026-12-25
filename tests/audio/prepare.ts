/** Renders the test songs and runs the pitch network once; results are cached for quick experiments. */
import fs from 'node:fs'
import { resolve } from 'node:path'
import * as tf from '@tensorflow/tfjs-core'
import { setWasmPaths } from '@tensorflow/tfjs-backend-wasm'
import { loadGraphModel } from '@tensorflow/tfjs-converter'
import { renderAudio } from '../../src/audio/offline'
import { RATE, runPitchModel } from '../../src/transcribe/pitchmodel'
import { SONGS } from './songs'

const cache = process.argv[2]
const only = process.argv[3]
fs.mkdirSync(cache, { recursive: true })
const sf = fs.readFileSync('public/sounds/notalizer.sf3')
setWasmPaths(resolve('node_modules/@tensorflow/tfjs-backend-wasm/dist') + '/')
await tf.setBackend('wasm')
const json = JSON.parse(fs.readFileSync('public/models/pitch/model.json', 'utf8'))
const bin = fs.readFileSync('public/models/pitch/group1-shard1of1.bin')
const model = await loadGraphModel({ load: async () => ({ modelTopology: json.modelTopology, weightSpecs: json.weightsManifest[0].weights, weightData: bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength), format: json.format }) } as never)
for (const [name, make] of Object.entries(SONGS)) {
  if (only && !name.includes(only)) continue
  const t0 = Date.now()
  const [L, R] = await renderAudio(make(), sf.buffer.slice(sf.byteOffset, sf.byteOffset + sf.byteLength) as ArrayBuffer, RATE)
  const t1 = Date.now()
  const mono = L.map((x, i) => (x + R[i]) / 2)
  const a = await runPitchModel(model, mono)
  console.log(name, (L.length / RATE).toFixed(1) + 's', 'render', t1 - t0, 'model', Date.now() - t1, 'peak', Math.max(...mono.subarray(0, 100000)).toFixed(2))
  for (const [k, v] of Object.entries({ L, R, notes: a.notes, onsets: a.onsets, contours: a.contours })) fs.writeFileSync(`${cache}/${name}.${k}`, Buffer.from(v.buffer, v.byteOffset, v.byteLength))
}
