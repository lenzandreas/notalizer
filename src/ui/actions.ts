/** What several places of the interface start: open, attach, export, print. */
import { exportScore, isAudio, openFile, type Format, type Opened } from '../io/files'
import { unlessCancelled } from '../io/cancel'
import { engraveAsync } from '../render/client'
import { fitPages, sizesOf } from '../render/fit'
import { alike } from './places'
import * as S from './store'

const message = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback)

/** Shows the field with all the words, ready to type. */
export function openLyrics() {
  S.set({ panel: 'lyrics' })
  setTimeout(() => document.querySelector<HTMLElement>('.lyrics textarea')?.focus({ preventScroll: true }))
}
export async function openAny(f: File) {
  if (isAudio(f)) return S.set({ dialog: 'song', songFile: f })
  await reading(f, async (r) => {
    const data = r.places && (await f.arrayBuffer())
    await S.openScore(r.score)
    if (data) void S.addOriginal({ name: f.name, type: f.type, data, places: r.places! })
    if (r.note) S.toast(r.note)
  })
}
/** Adds the scan or PDF that the open score was once read from. It is read again to find where the bars stand. */
export async function attach(f: File) {
  const { id } = S.get()
  await reading(f, async (r) => {
    const { score } = S.get()
    if (!r.places || S.get().id !== id) throw new Error('This is not a scan or PDF that can be compared.')
    const [here, there] = [score.measures.length, r.score.measures.length]
    if (here !== there) throw new Error(`This file has ${there} bars and the score ${here}, so they cannot be matched. Add or delete bars first.`)
    if (alike(score, r.score) < 0.4) throw new Error('The notes in this file are too different from the score. Is it another piece?')
    const places = Object.fromEntries(score.measures.map((m, i) => [m.id, r.places![r.score.measures[i].id]]))
    await S.addOriginal({ name: f.name, type: f.type, data: await f.arrayBuffer(), places })
    S.setCompare(true)
  })
}
async function reading(f: File, done: (r: Opened) => Promise<void>) {
  const { dialog } = S.get()
  const stop = new AbortController()
  const { signal } = stop
  const show = (x: number, text: string) => signal.aborted || S.set({ busy: { text, x, cancel: () => stop.abort() } })
  S.set({ dialog: null })
  show(0, `Opening ${f.name}`)
  try {
    await done(await unlessCancelled(signal, () => openFile(f, show, signal)))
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
/** Makes the score smaller, as far as needed, until what is shown fits on so many pages of paper. */
export async function fitOn(pages: number) {
  const { id, score, viewPart } = S.get()
  const parts = viewPart === null ? undefined : [viewPart]
  const text = 'Trying sizes'
  const on = (n: number) => `${n} page${n === 1 ? '' : 's'}`
  S.set({ busy: { text, x: 0 } })
  try {
    const count = async (s: typeof score) => (await engraveAsync(s, { parts })).pages.length
    const r = await fitPages(score, pages, count, (x) => S.set({ busy: { text, x } }))
    if (S.get().id !== id) return
    if (!r.sizes) {
      const forced = score.measures.some((m, i) => i && m.break === 'page')
      const advice = forced ? 'Take out page breaks, or make' : 'Make'
      return S.toast(`This needs ${on(r.pages)} even with small notes, so nothing has changed. ${advice} the sizes smaller by hand.`, true)
    }
    if (JSON.stringify(r.sizes) === JSON.stringify(sizesOf(score.settings))) return S.toast(`This already fits on ${on(r.pages)}.`)
    S.edit((d) => void Object.assign(d.settings, r.sizes))
    S.toast(`Now on ${on(r.pages)}. Undo brings the old sizes back.`)
  } catch (e) {
    console.error(e)
    S.toast(message(e, 'The pages could not be counted. Set the sizes by hand.'), true)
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
    console.error(e)
    S.toast(message(e, 'Printing is not possible here. Export a PDF instead.'), true)
  } finally {
    S.set({ busy: undefined })
  }
}
