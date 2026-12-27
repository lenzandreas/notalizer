import { produce, setAutoFreeze } from 'immer'
import { useSyncExternalStore } from 'react'
import { player } from '../audio/player'
import { parseChord } from '../model/chords'

import * as E from '../model/edit'
export { findEvent } from '../model/score'
import { diaOf, midiOf } from '../model/pitch'
import { DEFAULT_SETTINGS, eventAt, findChord, findEvent, measureLen, neighbour, newScore, note, rangeIds, uid, voiceOf, type Pos } from '../model/score'
import { timeOf } from '../model/timeline'
import type { Base, Loc, Pitch, Score, Step } from '../model/types'
import { deleteEntry, loadEntry, saveEntry } from './library'

setAutoFreeze(false)

export type Sel =
  | { kind: 'none' }
  /** A run of events in one voice; `note` narrows it to one note of a chord */
  | { kind: 'ev'; a: string; b: string; note?: string }
  | { kind: 'chord'; id: string }
export type Entry = { kind: 'lyric'; ev: string; verse: number } | { kind: 'chord'; part: number; m: number; tick: number }
export type Panel = 'edit' | 'score' | 'parts' | 'chords' | 'practice'
export type Dialog = null | 'start' | 'export' | 'song' | 'hum' | 'help' | 'new' | 'lyrics' | 'transpose'
export interface Toast {
  id: number
  text: string
  bad?: boolean
}
export interface State {
  id: string
  score: Score
  sel: Sel
  write: boolean
  dur: Base
  dots: number
  /** Accidental for the next note entered; undefined follows the key */
  alter?: number
  rest: boolean
  voice: number
  caret?: Loc & { m: number; tick: number }
  entry?: Entry
  panel: Panel | null
  dialog: Dialog
  toasts: Toast[]
  zoom: number
  dark: boolean
  playing: boolean
  loading?: number
  speed: number
  metronome: boolean
  countIn: number
  loop?: [number, number]
  trainer: number
  canUndo: boolean
  canRedo: boolean
  viewPart: number | null
  /** Long-running file work, shown over the score */
  busy?: { text: string; x: number; cancel?: () => void }
  /** Audio file handed to the song dialog */
  songFile?: File
  /** YouTube link handed to the song dialog */
  songLink?: string
  /** Shows the browser's own question whether to install the app, where it offers that */
  install?: () => void
  piano: boolean
  /** Lines fitted to the window instead of paper pages */
  flow: boolean
}

const saved = (k: string) => {
  try {
    return localStorage.getItem('nz-' + k)
  } catch {
    return null
  }
}
let state: State = {
  id: uid('s'),
  score: newScore({ title: '' }),
  sel: { kind: 'none' },
  write: false,
  dur: 4,
  dots: 0,
  rest: false,
  voice: 0,
  panel: typeof innerWidth === 'number' && innerWidth < 900 ? null : 'edit',
  dialog: reopened() ?? 'start',
  toasts: [],
  zoom: Number(saved('zoom')) || 1,
  dark: saved('dark') ? saved('dark') === '1' : typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches,
  playing: false,
  speed: 1,
  metronome: false,
  countIn: 0,
  trainer: 0,
  canUndo: false,
  canRedo: false,
  viewPart: null,
  piano: false,
  flow: saved('flow') ? saved('flow') === '1' : typeof innerWidth === 'number' && innerWidth < 700,
}
const subs = new Set<() => void>()
export const get = () => state
export function set(p: Partial<State>) {
  state = { ...state, ...p }
  subs.forEach((f) => f())
}
export const useStore = <T>(pick: (s: State) => T): T => useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), () => pick(state))

let toastId = 0
export function toast(text: string, bad = false) {
  const id = ++toastId
  set({ toasts: [...state.toasts.slice(-2), { id, text, bad }] })
  setTimeout(() => set({ toasts: state.toasts.filter((t) => t.id !== id) }), bad ? 8000 : 3500)
}

// ---------------------------------------------------------------- history
const past: { score: Score; sel: Sel }[] = []
let future: { score: Score; sel: Sel }[] = []
let lastKey = ''
let lastAt = 0
let dirty = false
let saveTimer = 0

function touch() {
  dirty = true
  clearTimeout(saveTimer)
  saveTimer = window.setTimeout(() => void flush(), 600)
}
/** Writes pending changes to the library. */
export async function flush() {
  if (!dirty) return
  dirty = false
  try {
    await saveEntry({ id: state.id, title: state.score.title, updated: Date.now(), score: state.score })
  } catch {
    toast('Autosave failed. Save the score as a file to keep your work.', true)
  }
}
/**
 * Applies an edit as one undo step. Edits with the same non-empty `key` in quick succession are merged.
 */
export function edit(fn: (d: Score) => void, o: { sel?: Sel; key?: string } = {}) {
  const next = produce(state.score, (d) => {
    fn(d as Score)
  })
  if (next === state.score) {
    if (o.sel) set({ sel: o.sel })
    return
  }
  const merge = !!o.key && o.key === lastKey && Date.now() - lastAt < 1200
  if (!merge) past.push({ score: state.score, sel: state.sel })
  if (past.length > 300) past.shift()
  lastKey = o.key ?? ''
  lastAt = Date.now()
  future = []
  apply(next, o.sel ?? state.sel)
  touch()
}
function apply(score: Score, sel: Sel) {
  if (sel.kind === 'ev') {
    const a = findEvent(score, sel.a)
    const b = findEvent(score, sel.b)
    sel = a ? { kind: 'ev', a: a.ev.id, b: (b ?? a).ev.id, ...(sel.note && a.ev.notes.some((n) => n.id === (sel as { note?: string }).note) && { note: sel.note }) } : { kind: 'none' }
  } else if (sel.kind === 'chord' && !findChord(score, sel.id)) sel = { kind: 'none' }
  let caret = state.caret
  if (caret && caret.m >= score.measures.length) caret = { ...caret, m: score.measures.length - 1, tick: 0 }
  const loop = state.loop && state.loop[0] < score.measures.length ? ([state.loop[0], Math.min(state.loop[1], score.measures.length - 1)] as [number, number]) : undefined
  set({ score, sel, caret, loop, canUndo: past.length > 0, canRedo: future.length > 0, viewPart: state.viewPart !== null && state.viewPart >= score.parts.length ? null : state.viewPart })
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
export async function openScore(score: Score, id = uid('s') + Date.now().toString(36), store = true) {
  await flush()
  player.pause()
  past.length = 0
  future = []
  lastKey = ''
  set({ id, sel: { kind: 'none' }, caret: undefined, entry: undefined, write: false, dialog: null, playing: false, loop: undefined, viewPart: null, voice: 0 })
  player.seek(0)
  apply(score, { kind: 'none' })
  if (store) touch()
  try {
    localStorage.setItem('nz-last', id)
  } catch {
    /* private mode */
  }
}
export async function openEntry(id: string) {
  const e = await loadEntry(id)
  if (e) await openScore({ ...e.score, settings: { ...DEFAULT_SETTINGS, ...e.score.settings } }, e.id, false)
}
export async function removeEntry(id: string) {
  if (id === state.id) dirty = false
  await deleteEntry(id)
}

// ---------------------------------------------------------------- selection
export const selIds = (s = state): string[] => (s.sel.kind === 'ev' ? rangeIds(s.score, s.sel.a, s.sel.b) : [])
export const selEvent = (s = state) => (s.sel.kind === 'ev' ? findEvent(s.score, s.sel.a) : undefined)
/** Measures touched by the selection, or by the caret. */
export function selMeasures(s = state): [number, number] {
  if (s.sel.kind === 'ev') {
    const a = findEvent(s.score, s.sel.a)?.pos.m ?? 0
    const b = findEvent(s.score, s.sel.b)?.pos.m ?? a
    return [Math.min(a, b), Math.max(a, b)]
  }
  if (s.sel.kind === 'chord') {
    const m = findChord(s.score, s.sel.id)?.m ?? 0
    return [m, m]
  }
  const m = s.caret?.m ?? 0
  return [m, m]
}
export function select(evId: string, noteId?: string, extend = false) {
  const f = findEvent(state.score, evId)
  if (!f) return
  if (extend && state.sel.kind === 'ev') {
    set({ sel: { kind: 'ev', a: state.sel.a, b: evId }, entry: undefined })
    return
  }
  set({ sel: { kind: 'ev', a: evId, b: evId, ...(noteId && f.ev.notes.length > 1 && { note: noteId }) }, entry: undefined, voice: f.pos.voice, caret: { part: f.pos.part, staff: f.pos.staff, voice: f.pos.voice, m: f.pos.m, tick: f.pos.tick }, ...(!state.write && !f.ev.full && { dur: f.ev.dur.base, dots: f.ev.dur.dots }) })
  if (!state.playing) seekTo(f.pos.m, f.pos.tick)
}
export function seekTo(m: number, tick: number) {
  player.setScore(state.score)
  const t = player.timeline && timeOf(player.timeline, m, tick)
  if (t !== undefined) player.seek(t)
}
export function selectAll() {
  const f = selEvent()
  const l: Loc = f?.pos ?? { part: 0, staff: 0, voice: 0 }
  const first = voiceOf(state.score, l, 0)[0]
  const last = voiceOf(state.score, l, state.score.measures.length - 1).at(-1)
  if (first && last) set({ sel: { kind: 'ev', a: first.id, b: last.id } })
}
export function selectMeasure(part: number, staff: number, m: number, extend = false) {
  const l = { part, staff, voice: 0 }
  const v = voiceOf(state.score, l, m)
  if (!v.length) return
  if (extend && state.sel.kind === 'ev') {
    const [a, b] = selMeasures()
    const lo = voiceOf(state.score, l, Math.min(a, m))[0]
    const hi = voiceOf(state.score, l, Math.max(b, m)).at(-1)!
    set({ sel: { kind: 'ev', a: lo.id, b: hi.id } })
  } else set({ sel: { kind: 'ev', a: v[0].id, b: v[v.length - 1].id }, caret: { ...l, m, tick: 0 } })
}

function preview(score = state.score) {
  const s = state.sel
  if (s.kind !== 'ev') return
  const f = findEvent(score, s.a)
  if (f) player.preview(score, f.pos.part, s.note ? f.ev.notes.filter((n) => n.id === s.note) : f.ev.notes)
}

/** Moves the selection (or caret) by one event or measure. */
export function step(dir: 1 | -1, extend = false, byMeasure = false) {
  const s = state
  if (s.sel.kind === 'chord') {
    const f = findChord(s.score, s.sel.id)
    if (!f) return
    const all = s.score.parts[f.part].measures.flatMap((m) => m.chords)
    const n = all[all.findIndex((c) => c.id === f.chord.id) + dir]
    if (n) set({ sel: { kind: 'chord', id: n.id } })
    return
  }
  if (s.write && !extend) {
    const c = s.caret ?? { part: 0, staff: 0, voice: s.voice, m: 0, tick: 0 }
    if (byMeasure) return setCaret({ ...c, m: Math.max(0, Math.min(s.score.measures.length - 1, c.m + dir)), tick: 0 })
    const cur = eventAt(s.score, c, c.m, c.tick)
    if (!cur) return setCaret({ ...c, m: Math.max(0, Math.min(s.score.measures.length - 1, dir > 0 ? c.m + 1 : c.m - (c.tick ? 0 : 1))), tick: 0 })
    if (dir < 0 && c.tick > cur.pos.tick) return setCaret({ ...c, tick: cur.pos.tick })
    const n = neighbour(s.score, cur.pos, dir)
    if (n) setCaret({ ...c, m: n.pos.m, tick: n.pos.tick })
    return
  }
  if (s.sel.kind !== 'ev') {
    const v = voiceOf(s.score, { part: 0, staff: 0, voice: 0 }, 0)[0]
    if (v) select(v.id)
    return
  }
  const f = findEvent(s.score, s.sel.b)
  if (!f) return
  let id: string | undefined
  if (byMeasure) {
    const v = voiceOf(s.score, f.pos, f.pos.m + (dir < 0 && f.pos.i > 0 ? 0 : dir))
    id = v[0]?.id
  } else id = neighbour(s.score, f.pos, dir)?.ev.id
  if (!id) return
  if (extend) set({ sel: { kind: 'ev', a: s.sel.a, b: id } })
  else {
    select(id)
    preview()
  }
}
/** Jumps to the staff above or below. */
export function stepStaff(dir: 1 | -1) {
  const f = selEvent()
  const c = f?.pos ?? state.caret
  if (!c) return
  const list = state.score.parts.flatMap((p, part) => p.clefs.map((_, staff) => ({ part, staff })))
  const n = list[list.findIndex((x) => x.part === c.part && x.staff === c.staff) + dir]
  if (!n) return
  if (state.write) return setCaret({ ...n, voice: 0, m: c.m, tick: 0 })
  const e = eventAt(state.score, { ...n, voice: 0 }, c.m, c.tick)
  if (e) select(e.ev.id)
}

// ---------------------------------------------------------------- note entry
export function setCaret(c: NonNullable<State['caret']>) {
  const e = eventAt(state.score, c, c.m, c.tick)
  set({ caret: c, voice: c.voice, sel: e ? { kind: 'ev', a: e.ev.id, b: e.ev.id } : { kind: 'none' } })
  if (!state.playing) seekTo(c.m, c.tick)
}
export function setWrite(on: boolean) {
  if (on) {
    const f = selEvent()
    const c = f?.pos ?? state.caret ?? { part: 0, staff: 0, voice: 0, m: 0, tick: 0 }
    set({ write: true, entry: undefined, caret: { part: c.part, staff: c.staff, voice: state.voice, m: c.m, tick: c.tick }, alter: undefined, rest: false })
  } else set({ write: false, alter: undefined, rest: false })
}
/** Writes a note, chord or rest at a position and advances the caret. */
export function writeNotes(at: NonNullable<State['caret']>, pitches: Pitch[]) {

  const { dur, dots } = state
  let res = { id: '', m: at.m, tick: at.tick }
  edit((d) => {
    const cur = eventAt(d, at, at.m, at.tick)
    const tup = cur?.ev.tuplet
    const keep = cur && cur.pos.tick === at.tick && cur.ev.notes.length ? cur.ev : undefined
    res = E.writeAt(d, at, at.m, at.tick, { base: dur, dots }, { notes: pitches.map((p) => note(p)), ...(keep?.lyrics && pitches.length && { lyrics: keep.lyrics }) }, tup)
    if (res.m >= d.measures.length) E.appendMeasures(d, 1)
  })
  const f = findEvent(state.score, res.id)
  set({ caret: { ...at, m: res.m, tick: res.tick }, alter: undefined, sel: f ? { kind: 'ev', a: f.ev.id, b: f.ev.id } : { kind: 'none' } })
  if (f) player.preview(state.score, at.part, f.ev.notes)
}
export function typeLetter(step: Step, addToChord: boolean) {
  const s = state
  if (addToChord) {
    const f = selEvent()
    if (!f || !f.ev.notes.length) return
    const top = f.ev.notes[f.ev.notes.length - 1]
    const p = E.pitchForLetter(s.score, f.pos, f.pos.m, f.pos.tick, step)
    if (s.alter !== undefined) p.alter = s.alter
    while (diaOf(p) <= diaOf(top)) p.octave++
    while (diaOf(p) - 7 > diaOf(top)) p.octave--
    edit((d) => void E.addNote(d, f.ev.id, p))
    set({ alter: undefined })
    return preview()
  }
  if (!s.write) setWrite(true)
  const c = state.caret!
  const p = E.pitchForLetter(s.score, c, c.m, c.tick, step)
  if (s.alter !== undefined) p.alter = s.alter
  writeNotes(c, [p])
}
export function typeRest() {
  if (!state.write && state.sel.kind === 'ev') return remove()
  if (!state.write) setWrite(true)
  writeNotes(state.caret!, [])
}
export function backspace() {
  const s = state
  if (!s.write || !s.caret) return remove()
  // step back over the last note and clear it
  const c = s.caret
  const cur = eventAt(s.score, c, c.m, Math.max(0, c.tick - 1))
  const prev = c.tick > 0 && cur ? cur : (() => {
    if (!c.m) return
    const v = voiceOf(s.score, c, c.m - 1)
    const l = v.at(-1)
    return l && findEvent(s.score, l.id)
  })()
  if (!prev) return
  edit((d) => E.clearEvents(d, [prev.ev.id]))
  setCaret({ ...c, m: prev.pos.m, tick: prev.ev.full ? 0 : prev.pos.tick })
}

// ---------------------------------------------------------------- commands on the selection
export function setDur(base: Base) {
  const s = state
  if (s.write || s.sel.kind !== 'ev') return set({ dur: base, dots: 0 })
  const ids = selIds()
  edit((d) => {
    // from the back, so that lengthening one note does not swallow the next change
    for (const id of ids.length > 1 ? [...ids].reverse() : ids) if (findEvent(d, id)) E.setDuration(d, id, { base, dots: 0 })
  })
  set({ dur: base, dots: 0 })
}
export function toggleDots(n: number) {
  const s = state
  const dots = s.dots === n ? 0 : n
  if (!s.write && s.sel.kind === 'ev') {
    const ids = selIds()
    edit((d) => {
      for (const id of [...ids].reverse()) {
        const f = findEvent(d, id)
        if (f && !f.ev.full) E.setDuration(d, id, { base: f.ev.dur.base, dots })
      }
    })
  }
  set({ dots })
}
const noteId = () => (state.sel.kind === 'ev' && state.sel.a === state.sel.b ? state.sel.note : undefined)
export function move(dir: number, how: E.Move) {
  const ids = selIds()
  if (!ids.length) return
  edit((d) => E.movePitch(d, ids, noteId(), dir, how), { key: `move-${ids[0]}` })
  if (ids.length === 1) preview()
}
export function alter(a: number) {
  if (state.write) {
    const last = selEvent()
    // right after entering a note the accidental corrects it, as most people expect
    if (last?.ev.notes.length && state.caret && (state.caret.m !== last.pos.m || state.caret.tick !== last.pos.tick)) {
      const now = last.ev.notes[last.ev.notes.length - 1].alter
      edit((d) => E.setAlter(d, [last.ev.id], undefined, now === a && a ? 0 : a))
      return preview()
    }
    return set({ alter: state.alter === a ? undefined : a })
  }
  const ids = selIds()
  if (!ids.length) return
  const f = findEvent(state.score, ids[0])
  const same = f?.ev.notes.every((n) => n.alter === a)
  edit((d) => E.setAlter(d, ids, noteId(), same && a ? 0 : a))
  preview()
}
export function remove() {
  const s = state
  if (s.sel.kind === 'chord') {
    const id = s.sel.id
    return edit((d) => E.removeChord(d, id), { sel: { kind: 'none' } })
  }
  const n = noteId()
  const ids = selIds()
  if (!ids.length) return
  edit((d) => (n ? E.removeNote(d, n) : E.clearEvents(d, ids)))
}
export const command = (fn: (d: Score, ids: string[], note?: string) => void) => {
  const ids = selIds()
  if (!ids.length) return toast('Select a note first.')
  const n = noteId()
  edit((d) => fn(d, ids, n))
}
export function tuplet(num: number) {
  const s = state
  if (s.write && s.caret) {
    const c = s.caret
    let first = ''
    edit((d) => {
      const r = E.writeAt(d, c, c.m, c.tick, { base: s.dur, dots: s.dots }, { notes: [note({ step: 'C', alter: 0, octave: 4 })] })
      first = E.makeTuplet(d, r.id, num) ?? r.id
      E.clearInTuplet(d, first)
    })
    const f = findEvent(state.score, first)
    if (f) {
      setCaret({ ...c, m: f.pos.m, tick: f.pos.tick })
      set({ dur: f.ev.dur.base, dots: f.ev.dur.dots })
    }
    return
  }
  const f = selEvent()
  if (!f) return toast('Select a note first.')
  edit((d) => {
    if (!E.makeTuplet(d, f.ev.id, num)) toast('This note value cannot be divided like that.')
  })
}

// ---------------------------------------------------------------- clipboard
let clip: E.Clip | undefined
export function copy(cut = false) {
  if (state.sel.kind === 'chord') return
  const ids = selIds()
  clip = E.copyEvents(state.score, ids)
  if (clip) toast(`${cut ? 'Cut' : 'Copied'} ${ids.length === 1 ? 'one item' : ids.length + ' items'}`)
  if (cut) edit((d) => E.clearEvents(d, ids))
}
export function paste() {
  if (!clip) return toast('Nothing to paste yet. Copy some notes first.')
  const f = selEvent()
  if (!f) return toast('Select where to paste.')
  let r: [string, string] | undefined
  edit((d) => {
    r = E.pasteClip(d, f.ev.id, clip!)
  })
  if (r) set({ sel: { kind: 'ev', a: r[0], b: r[1] } })
}
/** Repeats the selection right after itself. */
export function duplicate() {
  const ids = selIds()
  if (!ids.length) return
  const c = E.copyEvents(state.score, ids)
  const last = findEvent(state.score, ids[ids.length - 1])
  if (!c || !last) return
  let r: [string, string] | undefined
  edit((d) => {
    let n = neighbour(d, last.pos, 1)
    if (!n) {
      E.appendMeasures(d, 1)
      n = neighbour(d, last.pos, 1)
    }
    if (n) r = E.pasteClip(d, n.ev.id, c)
  })
  if (r) set({ sel: { kind: 'ev', a: r[0], b: r[1] } })
}

// ---------------------------------------------------------------- lyrics and chords
export function startLyrics(verse = 0) {
  const f = selEvent()
  const start = f?.ev.notes.length ? f.ev : state.score.parts[f?.pos.part ?? 0].measures.flatMap((m) => m.staves[0][0]).find((e) => e.notes.length)
  if (!start) return toast('Lyrics need notes to attach to.')
  set({ entry: { kind: 'lyric', ev: start.id, verse }, write: false, sel: { kind: 'ev', a: start.id, b: start.id } })
}
export function startChord() {
  const s = state
  if (s.sel.kind === 'chord') {
    const f = findChord(s.score, s.sel.id)
    if (f) return set({ entry: { kind: 'chord', part: f.part, m: f.m, tick: f.chord.tick } })
  }
  const f = selEvent()
  const c = f ? { part: f.pos.part, m: f.pos.m, tick: f.pos.tick } : { part: s.caret?.part ?? 0, m: s.caret?.m ?? 0, tick: s.caret?.tick ?? 0 }
  set({ entry: { kind: 'chord', ...c }, write: false })
}
/** Commits the text of the open chord or lyric field. Returns false when it is not a chord. */
export function commitEntry(text: string): boolean {
  const e = state.entry
  if (!e) return true
  if (e.kind === 'chord') {
    const t = text.trim()
    const old = state.score.parts[e.part]?.measures[e.m]?.chords.find((c) => c.tick === e.tick)
    if (!t) {
      if (old) edit((d) => void E.putChord(d, e.part, e.m, e.tick, null))
      return true
    }
    const c = parseChord(t)
    if (!c) return false
    if (old && JSON.stringify([old.root, old.kind, old.bass]) === JSON.stringify([c.root, c.kind, c.bass])) return true
    edit((d) => void E.putChord(d, e.part, e.m, e.tick, c))
    player.previewChord(state.score, e.part, c)
    return true
  }
  const cur = findEvent(state.score, e.ev)?.ev.lyrics?.[e.verse]
  const m = /^(.*?)([-_]?)$/.exec(text.trim())!
  if ((cur?.text ?? '') === m[1] && !m[2] && (m[1] || !cur)) return true
  edit((d) => {
    const prev = cur?.syl ?? 'single'
    const was = prev === 'middle' || prev === 'end'
    E.setLyric(d, e.ev, e.verse, m[1] ? { text: m[1], syl: m[2] === '-' ? (was ? 'middle' : 'begin') : was ? 'end' : 'single' } : null)
  })
  return true
}
/** Moves the lyric field to the next/previous note. */
export function lyricStep(dir: 1 | -1, hyphen: boolean) {
  const e = state.entry
  if (e?.kind !== 'lyric') return
  let f = findEvent(state.score, e.ev)
  let n = f && neighbour(state.score, f.pos, dir)
  // skip rests and tied continuations
  while (n && (!n.ev.notes.length || isContinuation(state.score, n.pos))) n = neighbour(state.score, n.pos, dir)
  if (!n) return set({ entry: undefined })
  f = findEvent(state.score, n.ev.id)
  if (hyphen && f && !f.ev.lyrics?.[e.verse]) edit((d) => E.setLyric(d, f!.ev.id, e.verse, { text: '', syl: 'end' }), { key: 'lyric' })
  set({ entry: { ...e, ev: n.ev.id }, sel: { kind: 'ev', a: n.ev.id, b: n.ev.id } })
}
function isContinuation(s: Score, p: Pos) {
  const prev = neighbour(s, p, -1)
  const cur = voiceOf(s, p, p.m)[p.i]
  return !!prev && cur.notes.length > 0 && cur.notes.every((n) => prev.ev.notes.some((x) => x.tie && midiOf(x) === midiOf(n)))
}
export function chordStep(dir: 1 | -1, unit: 'beat' | 'measure') {
  const e = state.entry
  if (e?.kind !== 'chord') return
  const s = state.score
  const len = measureLen(s, e.m)
  const beat = 10080
  if (unit === 'measure') {
    const m = e.m + dir
    if (m < 0 || m >= s.measures.length) return set({ entry: undefined })
    return set({ entry: { ...e, m, tick: 0 } })
  }
  let tick = dir > 0 ? (Math.floor(e.tick / beat) + 1) * beat : Math.ceil(e.tick / beat - 1) * beat
  let m = e.m
  if (tick >= len) {
    m++
    tick = 0
  } else if (tick < 0) {
    m--
    if (m >= 0) tick = Math.max(0, Math.ceil(measureLen(s, m) / beat - 1) * beat)
  }
  if (m < 0 || m >= s.measures.length) return set({ entry: undefined })
  set({ entry: { ...e, m, tick } })
}

// ---------------------------------------------------------------- transport
function syncLoop() {
  const tl = player.timeline
  const l = state.loop
  if (!l || !tl) return player.setOptions({ loop: undefined })
  const a = tl.slots.find((s) => s.m === l[0])
  const b = tl.slots.find((s) => s.m === l[1] && s.t >= (a?.t ?? 0))
  player.setOptions({ loop: a && b ? [a.t, b.t + b.dur] : undefined })
}
export async function togglePlay() {
  if (state.playing) {
    player.pause()
    return set({ playing: false })
  }
  if (state.loading !== undefined) return
  try {
    if (!player.ctx) set({ loading: 0 })
    player.setScore(state.score)
    await player.ready((x) => set({ loading: x }))
    set({ loading: undefined })
    player.setOptions({ speed: state.speed, metronome: state.metronome, countIn: state.countIn, trainer: state.trainer })
    syncLoop()
    player.onEnd = () => set({ playing: false })
    player.onSpeed = (speed) => set({ speed })
    await player.play(player.position())
    set({ playing: true, entry: undefined })
  } catch (e) {
    set({ loading: undefined, playing: false })
    toast(e instanceof Error ? e.message : 'Playback could not be started.', true)
  }
}
export function stop() {
  player.pause()
  player.seek(0)
  set({ playing: false })
}
export function practice(o: Partial<Pick<State, 'speed' | 'metronome' | 'countIn' | 'trainer' | 'loop'>>) {
  set(o)
  const { loop: _loop, ...rest } = o

  if (Object.keys(rest).length) player.setOptions(rest)
  if ('loop' in o) syncLoop()
}
export function setZoom(z: number) {
  const zoom = Math.min(3, Math.max(0.4, z))
  set({ zoom })
  try {
    localStorage.setItem('nz-zoom', String(zoom))
  } catch {
    /* private mode */
  }
}
export function setFlow(flow: boolean) {
  set({ flow })
  try {
    localStorage.setItem('nz-flow', flow ? '1' : '0')
  } catch {
    /* private mode */
  }
}
export function setDark(dark: boolean) {
  set({ dark })
  try {
    localStorage.setItem('nz-dark', dark ? '1' : '0')
  } catch {
    /* private mode */
  }
}


/**
 * Several threads are only available once the service worker serves the page (it adds a header this host cannot send).
 * On the first visit it does not yet, so the page is loaded again, unless something would be lost.
 */
export function isolate(reopen: Dialog) {
  if (crossOriginIsolated || !navigator.serviceWorker?.controller || past.length || future.length || sessionStorage.getItem('nz-again')) return
  sessionStorage.setItem('nz-again', reopen ?? '')
  void flush().then(() => location.reload())
}
export function reopened(): Dialog | undefined {
  const d = sessionStorage.getItem('nz-again')
  if (d) sessionStorage.setItem('nz-again', '')
  return (d || undefined) as Dialog | undefined
}
