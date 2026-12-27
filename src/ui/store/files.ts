/** The open score, and the scan, PDF or recording it was read from. */
import { pack, unpack } from '../../audio/pack'
import { player, type Sound } from '../../audio/player'
import { DEFAULT_SETTINGS, uid } from '../../model/score'
import type { Score } from '../../model/types'
import type { Recording } from '../../transcribe/client'
import { deleteEntry, deleteOriginal, loadEntry, loadOriginal, saveEntry, saveOriginal, type Entry as Saved, type Original } from '../library'
import { apply, discard, flush, forget, hasHistory, touch } from './history'
import { keep, set, state, toast, type Dialog } from './state'
import { syncLoop } from './transport'
import { setCompare } from './view'

export async function openScore(score: Score, id = uid('s') + Date.now().toString(36), store = true, dialog: Dialog = null) {
  await flush()
  forget()
  player.pause()
  set({ id, sel: { kind: 'none' }, caret: undefined, entry: undefined, write: false, repitch: false, dialog, playing: false, loop: undefined, viewPart: null, voice: 0, original: undefined, sound: 'score' })
  heard = undefined
  player.setSound('score', undefined)
  player.seek(0)
  apply(score, { kind: 'none' })
  if (store) touch()
  keep('last', id)
}
export async function openEntry(id: string) {
  const e = await loadEntry(id)
  if (!e) return
  await openScore({ ...e.score, settings: { ...DEFAULT_SETTINGS, ...e.score.settings } }, e.id, false)
  const original = await loadOriginal(id).catch(() => undefined)
  if (original && state.id === id) set({ original })
}
/** Keeps the file the open score was read from. */
export async function addOriginal(o: Omit<Original, 'id'>) {
  const original = { ...o, id: state.id }
  set({ original })
  try {
    await saveOriginal(original)
  } catch {
    toast('There is no room to store the original. You can compare with it until you open another score.', true)
  }
}
/** The recording of the open score, ready to be played */
let heard: Recording | undefined
/** Keeps the recording the open score was written down from, as a small copy. */
export async function addRecording(r: Recording, name: string) {
  const id = state.id
  heard = r
  let o: Original = { id, name, type: 'audio/mpeg', data: new ArrayBuffer(0), storing: true, mark: { rate: r.rate, at: 0, samples: new Float32Array() } }
  set({ original: o })
  try {
    o = { ...o, ...(await pack(r)), storing: false }
    // it may have been removed or its score deleted in the meantime
    if (state.id === id ? !state.original : !(await loadEntry(id))) return
    await saveOriginal(o)
    if (state.id === id) set({ original: o })
  } catch (e) {
    console.error(e)
    if (state.id !== id) return
    set({ original: { ...o, storing: false } })
    toast('The recording could not be stored. You can compare with it until you open another score.', true)
  }
}
/** Chooses between the instruments and the recording, or both. */
export async function setSound(sound: Sound) {
  const { id, original } = state
  if (sound !== 'score' && !heard) {
    if (!original?.mark || !original.data.byteLength) return
    try {
      const r = await unpack(original.data, original.mark)
      if (state.id !== id) return
      heard = r
    } catch {
      return toast('The recording cannot be played here.', true)
    }
  }
  set({ sound })
  player.setSound(sound, heard)
  syncLoop()
}
/** Shows the scan or lets the recording be heard, or goes back. */
export function toggleOriginal() {
  if (state.original?.places) setCompare(!state.compare)
  else if (state.original) void setSound(state.sound === 'score' ? 'recording' : 'score')
}
export async function dropOriginal() {
  const id = state.id
  try {
    await deleteOriginal(id)
  } catch {
    return toast('The original could not be removed.', true)
  }
  if (state.id === id) {
    set({ original: undefined, sound: 'score' })
    heard = undefined
    player.setSound('score', undefined)
    syncLoop()
  }
  toast('The original is removed. The score stays.')
}
/** Deletes a score with its original, and returns how to bring both back. */
export async function removeEntry(e: Saved): Promise<() => Promise<void>> {
  if (e.id === state.id) discard()
  const original = await loadOriginal(e.id).catch(() => undefined)
  await deleteEntry(e.id)
  if (original) await deleteOriginal(e.id).catch(() => {})
  return async () => {
    await saveEntry(e)
    if (original) await saveOriginal(original)
  }
}

/**
 * Several threads are only available once the service worker serves the page (it adds a header this host cannot send).
 * On the first visit it does not yet, so the page is loaded again, unless something would be lost.
 * Only once: browsers that do not know the header would load it again forever. An empty mark means that it has been tried.
 */
export function isolate(reopen: Dialog) {
  if (crossOriginIsolated || !navigator.serviceWorker?.controller || hasHistory() || sessionStorage.getItem('nz-again') !== null) return
  sessionStorage.setItem('nz-again', reopen ?? '')
  void flush().then(() => location.reload())
}
