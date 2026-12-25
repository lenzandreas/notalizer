import type { Opened } from '../io/files'
export async function readPdf(_data: Uint8Array, _progress: (x: number, text: string) => void): Promise<Opened> {
  throw new Error('todo')
}
export async function readImage(_f: File, _progress: (x: number, text: string) => void): Promise<Opened> {
  throw new Error('todo')
}
