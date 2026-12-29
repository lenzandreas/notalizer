/** The open score, and the scan, PDF or recording it was read from. */
import { pack, unpack } from '../../audio/pack'
import { player, type Sound } from '../../audio/player'
import { DEFAULT_SETTINGS, uid } from '../../model/score'
import { asSung } from '../../model/song-import'
import type { Score } from '../../model/types'
import type { Recording } from '../../transcribe/client'
import { deleteEntry, deleteOriginal, forgetLeft, loadEntry, loadOriginal, loadPicture, recoverLeft, saveEntry, saveOriginal } from '../library'
import type { Entry as Saved, Original, Picture } from '../library'
import { apply, discard, flush, forget, touch } from './history'
import { lastOpen, rememberOpen, set, state, toast, type Dialog } from './state'
import { syncLoop } from './transport'
import { setCompare } from './view'
import { occupy, openElsewhere } from './windows'

export async function openScore(score: Score, id = uid('s') + Date.now().toString(36), store = true, dialog: Dialog = null) {
  await flush()
  forget()
  player.pause()
  set({ id, sel: { kind: 'none' }, caret: undefined, entry: undefined, write: false, repitch: false, dialog, playing: false, loop: undefined, viewPart: null, voice: 0, original: undefined, stored: undefined, sound: 'score' })
  heard = undefined
  player.setSound('score', undefined)
  player.seek(0)
  apply(asSung(score), { kind: 'none' })
  if (store) touch()
  rememberOpen(id)
  occupy(id)
}
export async function openEntry(id: string) {
  const e = await loadEntry(id)
  if (!e) return
  await openScore({ ...e.score, settings: { ...DEFAULT_SETTINGS, ...e.score.settings } }, e.id, false)
  set({ stored: { score: state.score, updated: e.updated } })
  // a scan or recording can be large, and the score does not wait for it
  void loadOriginal(id).then(
    (original) => original && state.id === id && set({ original }),
    () => {},
  )
}
/** How the last score looked, until it has been drawn */
export let picture: Picture | undefined
/** Opens the score again that was open last. Without one, or when another window has it open, the list is shown. */
export async function openLast() {
  await recoverLeft()
  const id = lastOpen()
  if (!id || !state.starting) return
  try {
    if (!(await openElsewhere(id))) [picture] = await Promise.all([loadPicture().catch(() => undefined), openEntry(id)])
  } catch (e) {
    console.error(e)
  }
  set({ starting: false, ...(state.id !== id && { dialog: 'start' }) })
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
  forgetLeft(e.id)
  await deleteEntry(e.id)
  if (original) await deleteOriginal(e.id).catch(() => {})
  return async () => {
    await saveEntry(e)
    if (original) await saveOriginal(original)
  }
}
