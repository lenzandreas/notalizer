/** ONNX Runtime outside the browser */
import fs from 'node:fs'
import path from 'node:path'
import * as ort from 'onnxruntime-web'
import type { Runtime } from '../../src/nets/runtime'

ort.env.wasm.numThreads = Number(process.env.THREADS ?? 1)
ort.env.logLevel = 'error'
const open = new Map<string, Promise<ort.InferenceSession>>()
export const runtime: Runtime = {
  open: (name) => {
    if (!open.has(name)) open.set(name, ort.InferenceSession.create(new Uint8Array(fs.readFileSync(path.join(import.meta.dirname, `../../public/models/${name}.onnx`))), { executionProviders: ['wasm'] }))
    return open.get(name)!
  },
  tensor: (d, dims) => new ort.Tensor('float32', d, dims),
}
