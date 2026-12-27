/** Runs networks on the processor, on several threads where the page is allowed to share memory. For use in workers. */
import * as ort from 'onnxruntime-web/wasm'
import ortScript from 'onnxruntime-web/ort-wasm-simd-threaded.mjs?url'
import ortWasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import { once } from '../io/once'
import type { NetName, Runtime } from './runtime'

export function runtime(base: string): Runtime {
  // a file of its own, because its threads start from it
  ort.env.wasm.wasmPaths = { mjs: new URL(ortScript, self.location.href).href, wasm: new URL(ortWasm, self.location.href).href }
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(8, navigator.hardwareConcurrency || 1) : 1
  ort.env.logLevel = 'error'
  // the runtime gives up for good when its program cannot be loaded, so it only starts once the program is stored
  const program = once(() =>
    Promise.all(
      Object.values(ort.env.wasm.wasmPaths as Record<string, string>).map(async (url) => {
        const r = await fetch(url)
        if (!r.ok) throw new Error('The analysis could not be loaded.')
        await r.arrayBuffer()
      }),
    ),
  )
  const open = new Map<NetName, () => Promise<ort.InferenceSession>>()
  return {
    open: (name) => {
      if (!open.has(name)) open.set(name, once(async () => {
        await program()
        return ort.InferenceSession.create(`${base}models/${name}.onnx`, { executionProviders: ['wasm'], enableMemPattern: false })
      }))
      return open.get(name)!()
    },
    tensor: (d, dims) => new ort.Tensor('float32', d, dims),
  }
}
