/** ONNX Runtime as our networks use it, so that they run in the browser and in Node */
import type { InferenceSession, Tensor } from 'onnxruntime-web'

export type NetName = 'voice' | 'curve' | 'beats' | 'signs'
export interface Runtime {
  open: (name: NetName) => Promise<InferenceSession>
  tensor: (data: Float32Array, dims: number[]) => Tensor
}
