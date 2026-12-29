/** Edits as steps that can be undone, and saving them. */
import { produce, setAutoFreeze } from 'immer'
import { player } from '../../audio/player'
import { findChord, findEvent, graceNote, staffList } from '../../model/score'
import { putWords, wordsMoved } from '../../model/song-form'
import type { Ev, Score } from '../../model/types'
import { forgetLeft, leaveBehind, saveEntry } from '../library'
import { rememberOpen, set, state, toast, type Corner, type Sel } from './state'
import { syncLoop } from './transport'

setAutoFreeze(false)

const past: { score: Score; sel: Sel }[] = []
let future: { score: Score; sel: Sel }[] = []
let lastKey = ''
let lastAt = 0
let dirty = false
/** Changes are on their way to the library */
let saving = false
let saveTimer = 0

/** Whether the last attempt to save failed, which is said only once */
let failing = false

export function touch(wait = 600) {
  dirty = true
  clearTimeout(saveTimer)
  saveTimer = window.setTimeout(() => void flush(), wait)
}
/** Writes pending changes to the library. */
export async function flush() {
  if (!dirty) return
  dirty = false
  saving = true
  const { id, score } = state
  try {
    const updated = Date.now()
    await saveEntry({ id, title: score.title, updated, score })
    failing = false
    if (!dirty) forgetLeft(id)
    if (state.id === id) {
      rememberOpen(id)
      set({ stored: { score, updated } })
    }
  } catch {
    if (state.id === id) touch(10000)
    if (!failing) toast('Autosave failed. Save the score as a file to keep your work.', true)
    failing = true
  } finally {
    saving = false
  }
}
/** Keeps pending changes when the page is left, which does not wait for the library. */
export function leave() {
  if (!dirty && !saving) return
  const { id, score } = state
  leaveBehind({ id, title: score.title, updated: Date.now(), score })
  rememberOpen(id)
  void flush()
}
/**
 * Applies an edit as one undo step. Edits with the same non-empty `key` in quick succession are merged.
 */
export function edit(fn: (d: Score) => void, o: { sel?: Sel; key?: string } = {}) {
  let next = produce(state.score, (d) => {
    fn(d as Score)
  })
  if (next === state.score) {
    if (o.sel) set({ sel: o.sel })
    return
  }
  const words = wordsMoved(state.score, next)
  if (words.size) next = produce(next, (d) => putWords(d as Score, words))
  const merge = !!o.key && o.key === lastKey && Date.now() - lastAt < 1200
  if (!merge) past.push({ score: state.score, sel: state.sel })
  if (past.length > 300) past.shift()
  lastKey = o.key ?? ''
  lastAt = Date.now()
  future = []
  apply(next, o.sel ?? state.sel)
  touch()
}
const hasNote = (e: Ev, id: string) => e.notes.some((n) => n.id === id) || !!graceNote(e, id)
export function apply(score: Score, sel: Sel) {
  if (sel.kind === 'ev') {
    const a = findEvent(score, sel.a)
    const b = findEvent(score, sel.b)
    sel = a ? { kind: 'ev', a: a.ev.id, b: (b ?? a).ev.id, ...(sel.note && hasNote(a.ev, sel.note) && { note: sel.note }) } : { kind: 'none' }
  } else if (sel.kind === 'bars') {
    const rows = staffList(score).length - 1
    const last = score.measures.length - 1
    const within = (c: Corner): Corner => ({ m: Math.min(c.m, last), row: Math.min(c.row, rows) })
    sel = { kind: 'bars', a: within(sel.a), b: within(sel.b) }
  } else if (sel.kind === 'chord' && !findChord(score, sel.id)) sel = { kind: 'none' }
  // parts may have been removed or moved
  const partNow = (i: number) => score.parts.findIndex((p) => p.id === state.score.parts[i]?.id)
  const at = state.caret
  const part = at ? partNow(at.part) : -1
  const caret = at && part >= 0 ? { ...at, part, staff: Math.min(at.staff, score.parts[part].clefs.length - 1), ...(at.m >= score.measures.length && { m: score.measures.length - 1, tick: 0 }) } : undefined
  const viewPart = state.viewPart === null ? -1 : partNow(state.viewPart)
  const entry = state.entry?.kind === 'chord' && partNow(state.entry.part) !== state.entry.part ? undefined : state.entry
  const loop = state.loop && state.loop[0] < score.measures.length ? ([state.loop[0], Math.min(state.loop[1], score.measures.length - 1)] as [number, number]) : undefined
  set({ score, sel, caret, entry, loop, canUndo: past.length > 0, canRedo: future.length > 0, viewPart: viewPart < 0 ? null : viewPart })
  player.setScore(score)
  syncLoop()
}
export function undo() {
  const p = past.pop()
  if (!p) return
  future.push({ score: state.score, sel: state.sel })
  lastKey = ''
  apply(p.score, p.sel)
  touch()
}
export function redo() {
  const p = future.pop()
  if (!p) return
  past.push({ score: state.score, sel: state.sel })
  lastKey = ''
  apply(p.score, p.sel)
  touch()
}
/** Forgets the steps and pending changes of the score that was open. */
export function forget() {
  discard()
  past.length = 0
  future = []
  lastKey = ''
}
/** Gives up changes that are not saved yet. */
export function discard() {
  dirty = saving = false
}
