import { exportScore, isAudio, openFile, type Format } from '../io/files'
import { unlessCancelled } from '../io/cancel'
import * as S from './store'

const message = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback)

export async function openAny(f: File) {
  if (isAudio(f)) return S.set({ dialog: 'song', songFile: f })
  const { dialog } = S.get()
  const stop = new AbortController()
  const { signal } = stop
  const show = (x: number, text: string) => signal.aborted || S.set({ busy: { text, x, cancel: () => stop.abort() } })
  S.set({ dialog: null })
  show(0, `Opening ${f.name}`)
  try {
    const r = await unlessCancelled(signal, () => openFile(f, show, signal))
    const data = r.places && (await f.arrayBuffer())
    await S.openScore(r.score)
    if (data) void S.addOriginal({ name: f.name, type: f.type, data, places: r.places! })
    if (r.note) S.toast(r.note)
  } catch (e) {
    // back to where the file was chosen; the open score has not been touched
    if (signal.aborted) return S.set({ dialog })
    console.error(e)
    S.toast(message(e, 'This file could not be read.'), true)
  } finally {
    S.set({ busy: undefined })
  }
}
export async function exportAs(format: Format, parts?: number[]) {
  S.set({ busy: { text: 'Creating the file', x: 0 } })
  try {
    await exportScore(S.get().score, format, { parts }, (x) => S.set({ busy: { text: 'Creating the file', x } }))
    S.set({ dialog: null })
  } catch (e) {
    console.error(e)
    S.set({ dialog: null })
    S.toast(message(e, 'The file could not be created.'), true)
  } finally {
    S.set({ busy: undefined })
  }
}
export async function print() {
  S.set({ dialog: null, busy: { text: 'Preparing to print', x: 0 } })
  try {
    const { toPdf } = await import('../io/pdf-write')
    const s = S.get()
    const data = await toPdf(s.score, s.viewPart === null ? undefined : [s.viewPart])
    const url = URL.createObjectURL(new Blob([data as BlobPart], { type: 'application/pdf' }))
    const f = document.createElement('iframe')
    f.style.cssText = 'position:fixed;width:1px;height:1px;right:0;bottom:0;border:0;opacity:0'
    f.src = url
    f.onload = () => {
      try {
        f.contentWindow!.focus()
        f.contentWindow!.print()
      } catch {
        window.open(url)
      }
    }
    document.body.append(f)
    setTimeout(() => {
      f.remove()
      URL.revokeObjectURL(url)
    }, 300_000)
  } catch (e) {
    S.toast(message(e, 'Printing is not possible here. Export a PDF instead.'), true)
  } finally {
    S.set({ busy: undefined })
  }
}
