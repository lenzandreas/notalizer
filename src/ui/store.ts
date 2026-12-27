import { produce, setAutoFreeze } from 'immer'
import { useSyncExternalStore } from 'react'
import { pack, unpack } from '../audio/pack'
import { player, type Sound } from '../audio/player'
import { parseChord } from '../model/chords'

import { barVoices, clearBars, copyBars, pasteBars, slashBars, type Bars, type Block } from '../model/blocks'
import * as E from '../model/edit'
export { findEvent } from '../model/score'
import { diaOf, midiOf } from '../model/pitch'
import { DEFAULT_SETTINGS, eventAt, findChord, findEvent, graceNote, iterVoice, measureLen, neighbour, newScore, note, rangeIds, staffList, uid, voiceOf, type Pos } from '../model/score'
import { hiddenIds, slashAt } from '../model/slash'
import { guessKind, placesOf, setString, setPlay, setTab, setTuning, keepShapes, landings, tabKind, tabOf } from '../model/tab'
import { timeOf } from '../model/timeline'
import type { Recording } from '../transcribe/client'
import type { Base, Dynamic, Ev, Fretted, Loc, Pitch, Play, Score, Slash, Step } from '../model/types'
import { deleteEntry, deleteOriginal, loadEntry, loadOriginal, saveEntry, saveOriginal, type Original, type Entry as Saved } from './library'

setAutoFreeze(false)

export interface Corner {
  m: number
  row: number
}
export type Sel =
  | { kind: 'none' }
  /** A run of events in one voice; `note` narrows it to one note of a chord */
  | { kind: 'ev'; a: string; b: string; note?: string }
  /** Whole bars with all voices, from a corner to the opposite one; `row` counts the staves of the score */
  | { kind: 'bars'; a: Corner; b: Corner }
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
  /** Writing changes the pitches of the notes that are there and leaves their rhythm */
  repitch: boolean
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
  /** The scan, PDF or recording the score was read from */
  original?: Original
  sound: Sound
  /** Shows the original, above the score or beside it */
  compare: boolean
  beside: boolean
}

export const saved = (k: string) => {
  try {
    return localStorage.getItem('nz-' + k)
  } catch {
    return null
  }
}
export function keep(k: string, v: string | boolean) {
  try {
    localStorage.setItem('nz-' + k, typeof v === 'string' ? v : v ? '1' : '0')
  } catch {
    /* private mode */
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
  repitch: false,
  voice: 0,
  panel: typeof innerWidth === 'number' && innerWidth < 900 ? null : 'edit',
  dialog: reopened() ?? 'start',
  toasts: [],
  zoom: Number(saved('zoom')) || 1,
  dark: saved('dark') ? saved('dark') === '1' : typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches,
  playing: false,
  speed: 1,
  sound: 'score',
  metronome: false,
  countIn: 0,
  trainer: 0,
  canUndo: false,
  canRedo: false,
  viewPart: null,
  piano: false,
  flow: saved('flow') ? saved('flow') === '1' : typeof innerWidth === 'number' && innerWidth < 700,
  compare: saved('compare') ? saved('compare') === '1' : typeof innerWidth === 'number' && innerWidth >= 900,
  beside: saved('beside') ? saved('beside') === '1' : typeof innerWidth === 'number' && (innerWidth >= 1500 || (innerHeight < 500 && innerWidth > innerHeight)),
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

/** Whether the last attempt to save failed, which is said only once */
let failing = false

function touch(wait = 600) {
  dirty = true
  clearTimeout(saveTimer)
  saveTimer = window.setTimeout(() => void flush(), wait)
}
/** Writes pending changes to the library. */
export async function flush() {
  if (!dirty) return
  dirty = false
  const { id, score } = state
  try {
    await saveEntry({ id, title: score.title, updated: Date.now(), score })
    failing = false
  } catch {
    if (state.id === id) touch(10000)
    if (!failing) toast('Autosave failed. Save the score as a file to keep your work.', true)
    failing = true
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
const hasNote = (e: Ev, id: string) => e.notes.some((n) => n.id === id) || !!graceNote(e, id)
function apply(score: Score, sel: Sel) {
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
export async function openScore(score: Score, id = uid('s') + Date.now().toString(36), store = true, dialog: Dialog = null) {
  await flush()
  dirty = false
  player.pause()
  past.length = 0
  future = []
  lastKey = ''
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
  if (e.id === state.id) dirty = false
  const original = await loadOriginal(e.id).catch(() => undefined)
  await deleteEntry(e.id)
  if (original) await deleteOriginal(e.id).catch(() => {})
  return async () => {
    await saveEntry(e)
    if (original) await saveOriginal(original)
  }
}

// ---------------------------------------------------------------- selection
/** The selected bars and staves, first to last */
export const selBars = (s = state): Bars | undefined =>
  s.sel.kind === 'bars'
    ? { from: Math.min(s.sel.a.m, s.sel.b.m), to: Math.max(s.sel.a.m, s.sel.b.m), top: Math.min(s.sel.a.row, s.sel.b.row), bottom: Math.max(s.sel.a.row, s.sel.b.row) }
    : undefined
/** Ids of the selected events, voice by voice */
export function selVoices(s = state): string[][] {
  if (s.sel.kind === 'ev') return [rangeIds(s.score, s.sel.a, s.sel.b)]
  const b = selBars(s)
  return b ? barVoices(s.score, b).map((v) => v.map((e) => e.id)) : []
}
export const selIds = (s = state): string[] => selVoices(s).flat()
export function selEvent(s = state) {
  if (s.sel.kind === 'ev') return findEvent(s.score, s.sel.a)
  const b = selBars(s)
  const e = b && voiceOf(s.score, { ...staffList(s.score)[b.top], voice: 0 }, b.from)[0]
  return e && findEvent(s.score, e.id)
}
export const hasSel = (s = state) => s.sel.kind === 'ev' || s.sel.kind === 'bars'
/** The staves that can be selected: all, or those of the only part that is shown */
function rowsShown(): [number, number] {
  const rows = staffList(state.score)
  const v = state.viewPart
  return v === null ? [0, rows.length - 1] : [rows.findIndex((r) => r.part === v), rows.findLastIndex((r) => r.part === v)]
}
const rowOf = (l: { part: number; staff: number }) => staffList(state.score).findIndex((r) => r.part === l.part && r.staff === l.staff)
/** Measures touched by the selection, or by the caret. */
export function selMeasures(s = state): [number, number] {
  const bars = selBars(s)
  if (bars) return [bars.from, bars.to]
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
  if (extend && hasSel()) {
    // across staves and voices only whole bars can be selected
    const p = state.sel.kind === 'ev' && selEvent()?.pos
    if (!p || p.part !== f.pos.part || p.staff !== f.pos.staff || p.voice !== f.pos.voice) return selectTo({ m: f.pos.m, row: rowOf(f.pos) })
    set({ sel: { kind: 'ev', a: (state.sel as { a: string }).a, b: evId }, entry: undefined })
    return
  }
  // under slashes there is no single note to be seen
  if (!state.write && slashAt(state.score, f.pos.part, f.pos.staff, f.pos.m) === 'beats') {
    selectMeasure(f.pos.part, f.pos.staff, f.pos.m)
    if (!state.playing) seekTo(f.pos.m, 0)
    return
  }
  set({ sel: { kind: 'ev', a: evId, b: evId, ...(noteId && (f.ev.notes.length > 1 || graceNote(f.ev, noteId)) && { note: noteId }) }, entry: undefined, voice: f.pos.voice, caret: { part: f.pos.part, staff: f.pos.staff, voice: f.pos.voice, m: f.pos.m, tick: f.pos.tick }, ...(!state.write && !f.ev.full && { dur: f.ev.dur.base, dots: f.ev.dur.dots }) })
  if (!state.playing) seekTo(f.pos.m, f.pos.tick)
}
export function seekTo(m: number, tick: number) {
  player.setScore(state.score)
  const t = player.timeline && timeOf(player.timeline, m, tick)
  if (t !== undefined) player.seek(t)
}
/** The whole staff, or everything when it is selected already */
export function selectAll() {
  const last = state.score.measures.length - 1
  const [top, bottom] = rowsShown()
  const now = selBars()
  const row = Math.max(0, rowOf(selEvent()?.pos ?? staffList(state.score)[top]))
  const all = now?.from === 0 && now.to === last && now.top === now.bottom
  set({ sel: { kind: 'bars', a: { m: 0, row: all ? top : row }, b: { m: last, row: all ? bottom : row } }, entry: undefined })
}
export function selectMeasure(part: number, staff: number, m: number, extend = false) {
  const to = { m, row: rowOf({ part, staff }) }
  if (extend && hasSel()) return selectTo(to)
  set({ sel: { kind: 'bars', a: to, b: to }, caret: { part, staff, voice: 0, m, tick: 0 } })
}
/** Extends the selection in whole bars; what was selected stays in it. */
export function selectTo(to: Corner) {
  if (state.sel.kind === 'bars') return set({ sel: { ...state.sel, b: to } })
  const f = selEvent()
  if (!f) return
  const [a, b] = selMeasures()
  const back = to.m < a
  set({ sel: { kind: 'bars', a: { m: back ? b : a, row: rowOf(f.pos) }, b: { m: back ? to.m : Math.max(b, to.m), row: to.row } }, entry: undefined })
}
/** Selects the bars first..last of the same staves, or the same bars of one staff or all */
export function selectBars(o: { from?: number; to?: number; all?: boolean }) {
  const now = selBars()
  const f = selEvent()
  if (!f) return
  const [from, to] = [o.from ?? selMeasures()[0], o.to ?? selMeasures()[1]]
  const [top, bottom] = o.all === undefined ? (now ? [now.top, now.bottom] : [rowOf(f.pos), rowOf(f.pos)]) : o.all ? rowsShown() : [rowOf(f.pos), rowOf(f.pos)]
  set({ sel: { kind: 'bars', a: { m: from, row: top }, b: { m: to, row: bottom } } })
}
export function allStaves(s = state) {
  const [top, bottom] = rowsShown()
  const b = selBars(s)
  return { several: bottom > top, on: !!b && b.top === top && b.bottom === bottom }
}

function preview(score = state.score) {
  const s = state.sel
  if (s.kind !== 'ev') return
  const f = findEvent(score, s.a)
  if (f && !slashAt(score, f.pos.part, f.pos.staff, f.pos.m)) player.preview(score, f.pos.part, sounding(f.ev, s.note))
}
/** The selected notes that can be changed: what is under slashes stays as it is, and slashes with stems have no pitch */
function reach(pitch = false): string[][] {
  const all = selVoices()
  const hidden = hiddenIds(state.score, pitch)
  if (!hidden.size) return all
  const left = all.map((v) => v.filter((i) => !hidden.has(i))).filter((v) => v.length)
  if (all.length && !left.length) toast('There are slashes here. Press H to see the notes before you change them.')
  return left
}
/** Bars and staves for the slashes: the selected ones, or the bar of the selected chord name */
function slashBox(s = state): Bars | undefined {
  if (s.sel.kind === 'bars') return selBars(s)
  const at = s.sel.kind === 'chord' ? findChord(s.score, s.sel.id) : (selEvent(s)?.pos ?? s.caret)
  if (!at) return
  const row = staffList(s.score).findIndex((r) => r.part === at.part && r.staff === ('staff' in at ? at.staff : 0))
  const [from, to] = selMeasures(s)
  return { from, to, top: row, bottom: row }
}
export function slashStyle(s = state): Slash | undefined {
  const b = slashBox(s)
  const r = b && staffList(s.score)[b.top]
  return r && slashAt(s.score, r.part, r.staff, b.from)
}
/** Shows the selected bars with notes, with a slash for each beat, or with slashes in the rhythm of the notes. */
export function setSlashes(style: Slash | undefined) {
  const b = slashBox()
  if (!b) return toast('Select a bar first.')
  edit((d) => slashBars(d, b, style), { sel: { kind: 'bars', a: { m: b.from, row: b.top }, b: { m: b.to, row: b.bottom } } })
}
export function nextSlashes() {
  const now = slashStyle()
  setSlashes(now === undefined ? 'beats' : now === 'beats' ? 'rhythm' : undefined)
}
// ---------------------------------------------------------------- tablature
/** The part of the selection */
const partOfSel = (s = state) => (s.sel.kind === 'chord' ? findChord(s.score, s.sel.id)?.part : (selEvent(s)?.pos ?? s.caret)?.part) ?? s.viewPart ?? 0
export function showTab(part: number, kind: Fretted | undefined, only = false) {
  edit((d) => keepShapes(d, () => setTab(d.parts[part], kind, only)))
}
export function tune(part: number, open: number[] | undefined) {
  edit((d) => keepShapes(d, () => setTuning(d.parts[part], open)), { key: 'tune-' + part })
}
/** Tablature below the notes, then alone, then none */
export function toggleTab() {
  const part = partOfSel()
  const p = state.score.parts[part]
  if (p.percussion || p.clefs.length > 1) return toast(p.percussion ? 'Drums have no tablature.' : 'Tablature is only for instruments with one staff.')
  showTab(part, p.tab && p.tabOnly ? undefined : (p.tab ?? guessKind(state.score, p)), !!p.tab && !p.tabOnly)
}
/** Where a note is played now */
export function fretOf(id: string) {
  const f = findEvent(state.score, id)
  return f && tabOf(state.score, f.pos.part)?.frets.get(id)
}
/** Plays a note on another string, if it can be played there; without a string, on the one that suits best */
export function putString(id: string, string?: number) {
  const f = findEvent(state.score, id)
  const tab = f && tabOf(state.score, f.pos.part)
  const n = f && [...f.ev.notes, ...(f.ev.graces ?? []).flatMap((g) => g.notes)].find((x) => x.id === id)
  if (!tab || !n || (string && !placesOf(state.score, f.pos.part, tab, n).some((p) => p.string === string))) return
  edit((d) => setString(d, f.pos.part, id, string), { key: 'string-' + id })
}
/** Hammer-on, slide or bend; the same sign again takes it away */
export function putPlay(id: string, play: Play | undefined) {
  const f = findEvent(state.score, id)
  if (f) edit((d) => setPlay(d, f.pos.part, id, play), { key: 'play-' + id })
}
/** The one note in tablature that is meant */
function tabNote() {
  const f = state.sel.kind === 'ev' && state.sel.a === state.sel.b ? selEvent() : undefined
  if (!f?.ev.notes.length || slashAt(state.score, f.pos.part, f.pos.staff, f.pos.m)) return toast('Select a note first.')
  const { part } = f.pos
  if (!tabKind(state.score.parts[part])) return toast('Press I to show tablature first.')
  const list = sounding(f.ev, noteId())
  if (list.length > 1) return toast('Click one note of the chord first.')
  return { part, note: list[0] }
}
/** The next sign for playing, and none in the end */
export function nextPlay() {
  const t = tabNote()
  if (!t) return
  const { held } = tabOf(state.score, t.part)!
  if (held.has(t.note.id)) return toast('Select the note where the tie starts.')
  const list: (Play | undefined)[] = [...(landings(state.score, t.part, true).has(t.note.id) ? (['hammer', 'slide'] as const) : []), 1, 2, 3, undefined]
  putPlay(t.note.id, list[(list.indexOf(t.note.play) + 1) % list.length])
}
/** The same note on the next string, round and round */
export function nextString(dir: 1 | -1) {
  const t = tabNote()
  if (!t) return
  const { part, note: n } = t
  const tab = tabOf(state.score, part)!
  const places = placesOf(state.score, part, tab, n)
  if (places.length < 2) return toast(places.length ? 'This note can only be played on this string.' : 'This note is out of reach.')
  const at = places.findIndex((p) => p.string === tab.frets.get(n.id)?.string)
  putString(n.id, places[(at + dir + places.length) % places.length].string)
}
/** The one note that is meant, or all of an event */
export function sounding(e: Ev, id?: string) {
  const one = id && (e.notes.find((n) => n.id === id) ?? graceNote(e, id))
  return one ? [one] : e.notes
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
  if (s.sel.kind === 'bars') {
    const last = s.score.measures.length - 1
    if (extend) return set({ sel: { ...s.sel, b: { ...s.sel.b, m: Math.max(0, Math.min(last, s.sel.b.m + dir)) } } })
    const b = selBars()!
    const l = { ...staffList(s.score)[b.top], voice: 0 }
    // out of the bars on the side of the arrow
    const id = dir > 0 ? voiceOf(s.score, l, Math.min(last, b.to + 1))[0]?.id : voiceOf(s.score, l, Math.max(0, b.from - 1)).at(byMeasure ? 0 : -1)?.id
    if (id) select(id), preview()
    return
  }
  if (s.sel.kind !== 'ev') {
    const v = voiceOf(s.score, { part: 0, staff: 0, voice: 0 }, 0)[0]
    if (v) select(v.id)
    return
  }
  const f = findEvent(s.score, s.sel.b)
  if (!f) return
  if (!extend && !byMeasure && s.sel.a === s.sel.b) {
    // grace notes come before their note
    const graces = f.ev.graces?.flatMap((g) => g.notes) ?? []
    const at = graces.findIndex((n) => n.id === (s.sel as { note?: string }).note)
    const next = at < 0 ? (dir < 0 ? graces.at(-1) : undefined) : graces[at + dir]
    if (next || (at >= 0 && dir > 0)) {
      select(f.ev.id, next?.id)
      return preview()
    }
  }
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
/** Jumps to the staff above or below, or extends the selected bars to it. */
export function stepStaff(dir: 1 | -1, extend = false) {
  if (extend && hasSel()) {
    const [top, bottom] = rowsShown()
    const s = state.sel
    const m = selMeasures()
    const from = s.kind === 'bars' ? s : { a: { m: m[0], row: rowOf(selEvent()!.pos) }, b: { m: m[1], row: rowOf(selEvent()!.pos) } }
    return set({ sel: { kind: 'bars', a: from.a, b: { m: from.b.m, row: Math.max(top, Math.min(bottom, from.b.row + dir)) } }, entry: undefined })
  }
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
  } else set({ write: false, repitch: false, alter: undefined, rest: false })
}
/** Writing that keeps the rhythm and only changes pitches */
export function setRepitch(on: boolean) {
  if (on && !state.write) setWrite(true)
  set({ repitch: on, rest: false })
  if (!on || !state.caret) return
  const c = state.caret
  const n = E.noteFrom(state.score, c, c.m, c.tick)
  if (n) setCaret({ ...c, m: n.pos.m, tick: n.pos.tick })
}
/** Gives the note at or after a position new pitches and goes on to the next one. */
function repitchFrom(at: NonNullable<State['caret']>, pitches: Pitch[]) {
  const n = E.noteFrom(state.score, at, at.m, at.tick)
  if (!n) return toast('There is no further note to change. Press Esc to finish.')
  let r: ReturnType<typeof E.repitch>
  edit((d) => void (r = E.repitch(d, n.ev.id, pitches)))
  if (!r) return
  const next = E.noteFrom(state.score, at, r.m, r.tick)
  const f = findEvent(state.score, r.id)
  set({ caret: { ...at, m: next?.pos.m ?? r.m, tick: next?.pos.tick ?? r.tick }, alter: undefined, sel: f ? { kind: 'ev', a: f.ev.id, b: f.ev.id } : { kind: 'none' } })
  if (f) player.preview(state.score, at.part, f.ev.notes)
}
/** Writes a note, chord or rest at a position and advances the caret. */
export function writeNotes(at: NonNullable<State['caret']>, pitches: Pitch[]) {
  if (state.repitch) return repitchFrom(at, pitches)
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
/** Adds a note to a chord and to everything tied to it. */
export function addNote(evId: string, p: Pitch) {
  edit((d) => {
    const old = findEvent(d, evId)?.ev
    if (!state.repitch || !old?.notes.some((n) => n.tie)) return void E.addNote(d, evId, p)
    E.repitch(d, evId, [...old.notes.filter((n) => diaOf(n) !== diaOf(p)), p])
  })
}
export function typeLetter(step: Step, addToChord: boolean) {
  const s = state
  const grace = !addToChord && s.sel.kind === 'ev' && s.sel.a === s.sel.b ? s.sel.note : undefined
  const host = grace && selEvent()
  if (host && graceNote(host.ev, grace)) {
    // the letter names the grace note, as near to its note as it can be
    const main = host.ev.notes[host.ev.notes.length - 1]
    const p = E.pitchForLetter(s.score, host.pos, host.pos.m, host.pos.tick, step)
    if (s.alter !== undefined) p.alter = s.alter
    while (diaOf(p) - diaOf(main) > 3) p.octave--
    while (diaOf(main) - diaOf(p) > 3) p.octave++
    edit((d) => E.setPitch(d, grace, p))
    preview()
    // while writing, the next letter is the next note again
    if (s.write) set({ alter: undefined, sel: { kind: 'ev', a: host.ev.id, b: host.ev.id } })
    return
  }
  if (addToChord) {
    const f = selEvent()
    if (!f || !f.ev.notes.length) return
    const top = f.ev.notes[f.ev.notes.length - 1]
    const p = E.pitchForLetter(s.score, f.pos, f.pos.m, f.pos.tick, step)
    if (s.alter !== undefined) p.alter = s.alter
    while (diaOf(p) <= diaOf(top)) p.octave++
    while (diaOf(p) - 7 > diaOf(top)) p.octave--
    addNote(f.ev.id, p)
    set({ alter: undefined })
    return preview()
  }
  if (!s.write) setWrite(true)
  const c = state.caret!
  const p = E.pitchForLetter(s.score, c, c.m, c.tick, step)
  if (s.alter !== undefined) p.alter = s.alter
  writeNotes(c, [p])
}
/** Puts a grace note before the selected note, ready to be moved or named. */
export function grace() {
  const f = selEvent()
  if (!f || state.sel.kind !== 'ev') return toast('Select a note first.')
  if (!f.ev.notes.length) return toast('A grace note needs a note to lead to.')
  if (!reach(true).length) return
  let id: string | undefined
  edit((d) => void (id = E.addGrace(d, f.ev.id)))
  set({ sel: { kind: 'ev', a: f.ev.id, b: f.ev.id, note: id } })
  preview()
}
export function typeRest() {
  if (!state.write && hasSel()) return remove()
  if (!state.write) setWrite(true)
  writeNotes(state.caret!, [])
}
export function backspace() {
  const s = state
  if (!s.write || !s.caret) return remove()
  // step back over the last note and clear it
  const c = s.caret
  if (s.sel.kind === 'ev' && s.sel.note) {
    const f = selEvent()
    if (f && graceNote(f.ev, s.sel.note)) return remove()
  }
  if (s.repitch) {
    // only goes back; the rhythm stays, and the pitch is simply written again
    let last: { m: number; tick: number } | undefined
    for (const x of iterVoice(s.score, c, 0)) {
      if (x.pos.m > c.m || (x.pos.m === c.m && x.pos.tick >= c.tick)) break
      if (x.ev.notes.length && !isContinuation(s.score, x.pos)) last = x.pos
    }
    return last && setCaret({ ...c, m: last.m, tick: last.tick })
  }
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
  if (s.repitch) return
  if (s.write || !hasSel()) return set({ dur: base, dots: 0 })
  const ids = reach().flat()
  edit((d) => {
    // from the back, so that lengthening one note does not swallow the next change
    for (const id of ids.length > 1 ? [...ids].reverse() : ids) if (findEvent(d, id)) E.setDuration(d, id, { base, dots: 0 })
  })
  set({ dur: base, dots: 0 })
}
export function toggleDots(n: number) {
  const s = state
  if (s.repitch) return
  const dots = s.dots === n ? 0 : n
  if (!s.write && hasSel()) {
    const ids = reach().flat()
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
  let ids = reach(true).flat()
  const bars = selBars()
  if (bars) {
    // the staff positions of drums are instruments, not pitches
    const drums = new Set(state.score.parts.filter((p) => p.percussion).flatMap((p) => p.measures.slice(bars.from, bars.to + 1).flatMap((m) => m.staves.flat(2).map((e) => e.id))))
    if (ids.some((i) => !drums.has(i))) ids = ids.filter((i) => !drums.has(i))
  }
  if (!ids.length) return
  if (how === 'semi' && state.score.parts[findEvent(state.score, ids[0])!.pos.part].percussion) how = 'dia'
  edit((d) => E.movePitch(d, ids, noteId(), dir, how), { key: `move-${ids[0]}` })
  if (ids.length === 1) preview()
}
export function alter(a: number) {
  if (state.write) {
    const last = selEvent()
    const g = last && state.sel.kind === 'ev' && state.sel.note ? graceNote(last.ev, state.sel.note) : undefined
    if (g) {
      edit((d) => E.setAlter(d, [last!.ev.id], g.id, g.alter === a && a ? 0 : a))
      return preview()
    }
    // right after entering a note the accidental corrects it, as most people expect
    if (last?.ev.notes.length && state.caret && (state.caret.m !== last.pos.m || state.caret.tick !== last.pos.tick)) {
      const now = last.ev.notes[last.ev.notes.length - 1].alter
      edit((d) => E.setAlter(d, [last.ev.id], undefined, now === a && a ? 0 : a))
      return preview()
    }
    return set({ alter: state.alter === a ? undefined : a })
  }
  const ids = reach(true).flat()
  if (!ids.length) return
  const f = findEvent(state.score, ids[0])
  const same = f && sounding(f.ev, noteId()).every((n) => n.alter === a)
  edit((d) => E.setAlter(d, ids, noteId(), same && a ? 0 : a))
  preview()
}
export function remove() {
  const s = state
  if (s.sel.kind === 'chord') {
    const id = s.sel.id
    return edit((d) => E.removeChord(d, id), { sel: { kind: 'none' } })
  }
  const bars = selBars()
  if (bars) {
    const under = hiddenIds(s.score)
    const lost = barVoices(s.score, bars).flat().some((e) => e.notes.length && under.has(e.id))
    edit((d) => clearBars(d, bars))
    if (lost) toast('The notes under the slashes are cleared too. Undo brings them back.')
    return
  }
  const n = noteId()
  const ids = reach().flat()
  if (!ids.length) return
  edit((d) => (n ? E.removeNote(d, n) : E.clearEvents(d, ids)))
}
export const command = (fn: (d: Score, ids: string[], note?: string) => void) => {
  if (!hasSel()) return toast('Select a note first.')
  const ids = reach().flat()
  if (!ids.length) return
  const n = noteId()
  edit((d) => fn(d, ids, n))
}
/** The notes from first to last in each selected voice; signs for a whole staff need its first voice only */
function runs(first: boolean): string[][] {
  const list = reach()
  if (!selBars()) return list
  const at = (id: string) => findEvent(state.score, id)!
  return list.map((v) => v.filter((id) => at(id).ev.notes.length)).filter((v) => v.length && (!first || !at(v[0]).pos.voice))
}
export function span(kind: 'slur' | 'cresc' | 'dim') {
  if (!hasSel()) return toast('Select a note first.')
  const list = runs(kind !== 'slur').filter((v) => v.length > 1 || !selBars())
  edit((d) => list.forEach((v) => E.toggleSpan(d, v, kind)))
}
export function dynamic(v: Dynamic) {
  if (!hasSel()) return toast('Select a note first.')
  const list = runs(true).map((r) => r[0])
  const on = list.some((id) => findEvent(state.score, id)?.ev.dyn !== v)
  edit((d) => list.forEach((id) => (findEvent(d, id)!.ev.dyn = on ? v : undefined)))
}
export function tuplet(num: number) {
  const s = state
  if (s.repitch) return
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
  if (!reach().length) return
  edit((d) => {
    if (!E.makeTuplet(d, f.ev.id, num)) toast('This note value cannot be divided like that.')
  })
}

// ---------------------------------------------------------------- clipboard
let clip: { notes: E.Clip } | { bars: Block } | undefined
export function copy(cut = false) {
  if (state.sel.kind === 'chord') return
  const bars = selBars()
  if (bars) {
    clip = { bars: copyBars(state.score, bars) }
    const staves = bars.bottom - bars.top + 1
    toast(`${cut ? 'Cut' : 'Copied'} ${bars.to > bars.from ? `${bars.to - bars.from + 1} bars` : 'one bar'}${staves > 1 ? ` of ${staves} staves` : ''}`)
    if (cut) edit((d) => clearBars(d, bars, true))
    return
  }
  const ids = selIds()
  const notes = E.copyEvents(state.score, ids)
  if (!notes) return toast('Select a note or a bar first.')
  clip = { notes }
  toast(`${cut ? 'Cut' : 'Copied'} ${ids.length === 1 ? 'one item' : ids.length + ' items'}`)
  if (cut) edit((d) => E.clearEvents(d, ids))
}
function putBars(m: number, row: number, block: Block) {
  let r: ReturnType<typeof pasteBars> | undefined
  edit((d) => void (r = pasteBars(d, m, row, block)))
  if (!r) return
  const { from, to, top, bottom } = r.bars
  set({ sel: { kind: 'bars', a: { m: from, row: top }, b: { m: to, row: bottom } } })
  if (r.left) toast(`${r.left === 1 ? 'One staff was' : `${r.left} staves were`} left out, because there are no more staves below.`)
}
export function paste() {
  if (!clip) return toast('Nothing to paste yet. Copy some notes first.')
  const f = selEvent()
  if (!f) return toast('Select where to paste.')
  // bars go where bars are, but a single voice can also begin within one
  const line = 'notes' in clip ? clip.notes : f.pos.tick ? clip.bars.line : undefined
  if (!line) return 'bars' in clip && putBars(f.pos.m, rowOf(f.pos), clip.bars)
  let r: [string, string] | undefined
  edit((d) => {
    r = E.pasteClip(d, f.ev.id, line)
  })
  if (r) set({ sel: { kind: 'ev', a: r[0], b: r[1] } })
}
/** Repeats the selection right after itself. */
export function duplicate() {
  const bars = selBars()
  if (bars) return putBars(bars.to + 1, bars.top, copyBars(state.score, bars))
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

// ---------------------------------------------------------------- bars to look at again
export const marked = (s: Score) => s.measures.flatMap((m, i) => (m.check ? [i] : []))
export function goTo(m: number) {
  const f = selEvent()
  const { part, staff } = f?.pos ?? staffList(state.score)[rowsShown()[0]]
  selectMeasure(part, staff, m)
  if (!state.playing) seekTo(m, 0)
}
/** Selects the next marked bar, beginning again at the first one. */
export function nextMarked(dir: 1 | -1 = 1) {
  const list = marked(state.score)
  if (!list.length) return toast('No bar is marked. Mark one in the Edit panel.')
  const now = hasSel() ? selMeasures()[0] : dir > 0 ? -1 : Infinity
  goTo(dir > 0 ? (list.find((m) => m > now) ?? list[0]) : (list.findLast((m) => m < now) ?? list[list.length - 1]))
}
/** Takes the mark off the bar and goes on to the next one. */
export function settle(m = selMeasures()[0]) {
  if (!state.score.measures[m].check) return nextMarked()
  edit((d) => void delete d.measures[m].check)
  if (marked(state.score).length) nextMarked()
  else toast('All marked bars are done.')
}

// ---------------------------------------------------------------- lyrics and chords
export function startLyrics(verse = 0) {
  const f = selEvent()
  const hidden = hiddenIds(state.score)
  const start = f?.ev.notes.length && !hidden.has(f.ev.id) ? f.ev : state.score.parts[f?.pos.part ?? 0].measures.slice(f && hidden.has(f.ev.id) ? f.pos.m : 0).flatMap((m) => m.staves[0][0]).find((e) => e.notes.length && !hidden.has(e.id))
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
  const hidden = hiddenIds(state.score)
  while (n && (!n.ev.notes.length || hidden.has(n.ev.id) || isContinuation(state.score, n.pos))) n = neighbour(state.score, n.pos, dir)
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
  keep('zoom', String(zoom))
}
export function setFlow(flow: boolean) {
  set({ flow })
  keep('flow', flow)
}
export function setDark(dark: boolean) {
  set({ dark })
  keep('dark', dark)
}
export function setCompare(compare: boolean) {
  set({ compare })
  keep('compare', compare)
}
export function setBeside(beside: boolean) {
  set({ beside })
  keep('beside', beside)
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
